// Several people in a real browser (ADR 0085, 0086, 0087), each in a window of their own, through the
// screens alone: a contact asked, accepted and used to share in one press; the three levels; blocking;
// a link opened by a stranger who reads, talks and makes an account; the same link closed under two
// guests; a channel of two people whose Wicamarades wake each other, and one of which asks for an
// approval. The demonstration model answers; nothing leaves the computer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { PASSWORD, type Someone, startSeveral } from '../e2e/several.ts'
import { findChromium } from './check.ts'
import { atField, makesNew, press, ready } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(180_000)
const STEP_MS = 30_000

type Bare = Awaited<ReturnType<typeof startSeveral>>
let wica: Bare
let browser: Browser
let home = ''
const contexts: BrowserContext[] = []

beforeAll(async () => {
  wica = await startSeveral({ bare: true, delayMs: 4 })
  // The browser's home is a temporary folder, so it writes nothing in the person's.
  home = await mkdtemp(join(tmpdir(), 'wica-people-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
})

afterAll(async () => {
  for (const context of contexts) await context.close()
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

/** A window of its own, where nobody is signed in. */
async function anyone(width = 1280): Promise<Page> {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  contexts.push(context)
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  return context.newPage()
}

/** The window of someone signed in, at `path`. */
async function as(who: string, path = '/', width?: number): Promise<Page> {
  const page = await anyone(width)
  const { id } = (wica.people as Readonly<Record<string, { id: string }>>)[who]!
  const [pair = ''] = (await wica.session(id)).split(';')
  const at = pair.indexOf('=')
  await page
    .context()
    .addCookies([{ name: pair.slice(0, at), value: pair.slice(at + 1), url: wica.url }])
  await page.goto(`${wica.url}${path}`)
  return page
}

const room = (id: string) => `/a/${id}`
const channel = (id: string) => `/c/${id}`
const field = (page: Page) => page.getByRole('textbox', { name: 'Message' })
const say = async (page: Page, text: string) => {
  await field(page).fill(text)
  await page.keyboard.press('Enter')
}
const button = (page: Page, name: string | RegExp) => page.getByRole('button', { name })
const message = (page: Page, text: string | RegExp) =>
  page.locator('.wic-message', { hasText: text }).last()

/** What the rules of the interface find wrong on the page. */
async function problems(page: Page) {
  // A window that closes stays drawn while it leaves.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        (one) => one.playState !== 'running' || one.effect?.getTiming().iterations === Infinity,
      ),
  )
  return page.evaluate(() => [
    ...globalThis.wicMeasures.sideways(),
    ...globalThis.wicMeasures.targets(),
    ...globalThis.wicMeasures.contrast(),
    ...globalThis.wicaRules.cut(),
  ])
}

/** Two people who are contacts, set beside the screens. */
const known = (one: Someone, other: Someone) => wica.befriend(one, other)

test('someone asks for a contact by an exact username; once accepted, sharing takes one press', async () => {
  const boats = await wica.agent('nour', 'Bateaux')
  const nour = await as('nour', '/contacts')
  await nour.getByRole('textbox', { name: 'Ask someone to be your contact' }).fill('@nobody-here')
  await press(button(nour, 'Ask'))
  await nour.getByText('Nobody you can reach is called @nobody-here').waitFor()
  await nour.getByRole('textbox', { name: 'Ask someone to be your contact' }).fill('@joel')
  await press(button(nour, 'Ask'))
  await nour.getByText('no answer yet').waitFor()
  expect(await problems(nour)).toEqual([])

  // It waits on Joël's Home, as a story.
  const joel = await as('joel')
  await press(button(joel, /^Open/u))
  await joel.getByText('Nour Benali, @nour, would like to be in your contacts.').waitFor()
  await press(button(joel, 'Accept'))

  await nour.goto(`${wica.url}/@joel`)
  await press(button(nour, 'Share a Wicamarade'))
  await press(button(nour, 'Share Bateaux'))
  const share = nour.getByRole('dialog', { name: 'Share Bateaux' })
  await share.getByText(/Joël can read every conversation/u).waitFor()
  expect(await problems(nour)).toEqual([])
  await press(share.getByRole('button', { name: 'Share with Joël' }))
  await nour.getByText('Joël is now in Bateaux.').waitFor()

  await joel.goto(`${wica.url}${room(boats)}`)
  await joel.getByText('Of @nour').waitFor()
  await say(joel, 'Bonjour')
  await message(joel, 'J’ai bien lu ton message').waitFor()
})

test('a link gives a copy with its look but no image, to someone who signs in from it', async () => {
  const { nour, joel } = wica.people
  const from = await wica.agent('nour', 'Potager')
  const page = await as('nour', room(from), 360)
  await field(page).waitFor()
  // The image is a file of the room, which does not leave it.
  await page.evaluate(async (agent) => {
    const canvas = new OffscreenCanvas(4, 4)
    canvas.getContext('2d')!.fillRect(0, 0, 4, 4)
    const { id } = await (
      await fetch(`/api/conversations/${agent}/files?name=sea.png`, {
        method: 'POST',
        headers: { 'content-type': 'image/png' },
        body: await canvas.convertToBlob(),
      })
    ).json()
    await fetch(`/api/agents/${agent}/look/picture`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ file: id, words: 'The sea' }),
    })
  }, from)
  await nour.call('PATCH', `/api/agents/${from}/look/crab`, { hat: 'tophat' })
  await page.locator('.wica-hung').first().waitFor({ state: 'attached' })
  const { token } = await nour.call<{ token: string }>('POST', `/api/agents/${from}/copies`, {
    name: 'Potager',
    instructions: 'Water on Monday.',
  })

  const copied = async () => {
    const { agents } = await joel.call<{
      agents: { id: string; name: string; look: { wears: object; room: { picture: unknown } } }[]
    }>('GET', '/api/agents')
    return agents.find(({ name }) => name === 'Potager')!
  }

  await page.goto(`${wica.url}/copy#${token}`)
  await page.getByText(/^This is your own link/u).waitFor()

  const guest = await anyone(360)
  await guest.goto(`${wica.url}/copy#${token}`)
  await guest.getByText('Water on Monday.').waitFor()
  expect(await problems(guest)).toEqual([])
  await press(button(guest, 'Sign in first'))
  await guest.getByRole('textbox', { name: 'Email' }).fill(joel.email)
  await guest.getByLabel('Password', { exact: true }).fill(PASSWORD)
  await press(guest.getByRole('button', { name: 'Sign in', exact: true }))
  await press(button(guest, 'Make my own'))
  // A password was typed, so the way in without one is offered once, before the room.
  await press(button(guest, 'Not now'))
  await field(guest).waitFor()
  expect(new URL(guest.url()).pathname).toBe(`/${joel.id}/${(await copied()).id}`)
  const made = await copied()
  expect(made.look.wears).toEqual({ hat: 'tophat' })
  expect(made.look.room.picture).toBeNull()
})

test('a long word of someone else does not widen a shared room on a phone', async () => {
  await known('nour', 'ines')
  const shared = await wica.agent('nour', 'Outils')
  await wica.share('nour', 'agent', shared, 'ines', 'use')
  await wica.say('nour', shared, 'abcdefghijklmnopqrstuvwxyz'.repeat(3))
  const ines = await as('ines', room(shared), 360)
  await ines.getByText('abcdefghijklmnopqrstuvwxyz').first().waitFor()
  expect(await problems(ines)).toEqual([])
})

test('on a phone, the window that shares opens on the level chosen before', async () => {
  for (const other of ['leo', 'ines', 'joel', 'samira', 'mina', 'nour'] as const)
    await known('ada', other)
  const shop = await wica.agent('ada', 'Courses')
  const ada = await as('ada', room(shop), 360)
  await press(button(ada, /^Actions for/u))
  await press(ada.getByText('Share', { exact: true }))
  const share = ada.getByRole('dialog', { name: 'Share Courses' })
  for (const way of ['A person', 'A link']) {
    if (way === 'A link') await share.getByText(way, { exact: true }).click()
    const chosen = share.getByRole('radio', { checked: true, name: /Use/u })
    await chosen.waitFor()
    expect(await problems(ada)).toEqual([])
    // What a link gives is a sentence kept in sight with its button, over which the level is one
    // short scroll away.
    if (way === 'A link') await chosen.evaluate((it) => it.scrollIntoView({ block: 'center' }))
    // Nothing lies over it, at its top as at its bottom.
    expect(
      await chosen.evaluate((level) => {
        const { left, top, bottom } = level.getBoundingClientRect()
        return [top + 4, bottom - 4].map((y) =>
          level.contains(document.elementFromPoint(left + 20, y)),
        )
      }),
    ).toEqual([true, true])
    const act = share.getByRole('button', { name: way === 'A link' ? 'Make the link' : 'Share' })
    expect(await act.evaluate((it) => it.getBoundingClientRect().bottom <= innerHeight)).toBe(true)
  }
})

test('on a phone, what sharing gives is read next to the button that gives it', async () => {
  const recipes = await wica.agent('ada', 'Recettes')
  const ada = await as('ada', room(recipes), 360)
  await ada.setViewportSize({ width: 360, height: 640 })
  await press(button(ada, /^Actions for/u))
  await press(ada.getByText('Share', { exact: true }))
  const share = ada.getByRole('dialog', { name: 'Share Recettes' })
  const act = share.locator('.wica-share-button button')
  const says = share.locator('.wica-says')
  /** Whether the sentence is whole over the button, with nothing between them, both on screen. */
  const together = async () => {
    const [words, pressed] = await Promise.all([says.boundingBox(), act.boundingBox()])
    return (
      words!.y >= 0 &&
      pressed!.y >= words!.y + words!.height &&
      pressed!.y - words!.y - words!.height < 24 &&
      pressed!.y + pressed!.height <= 640
    )
  }
  await press(share.getByRole('button', { name: 'Samira Kaci, @samira' }))
  await share.getByRole('button', { name: 'Share with Samira' }).waitFor()
  expect(await together()).toBe(true)
  expect(await problems(ada)).toEqual([])
  await share.getByText('A link', { exact: true }).click()
  await share.getByRole('button', { name: 'Make the link' }).waitFor()
  expect(await together()).toBe(true)
  // With the largest text both would hide the window: the button comes after the sentence, and
  // whoever scrolls to it has read it.
  await ada.evaluate(() => document.documentElement.style.setProperty('--text-size', '1.5'))
  await ada.waitForTimeout(300)
  await act.scrollIntoViewIfNeeded()
  const [words, pressed] = await Promise.all([says.boundingBox(), act.boundingBox()])
  expect(pressed!.y).toBeGreaterThanOrEqual(words!.y + words!.height)
})

test('each level lets someone do what it says, on the screen too', async () => {
  await known('sam', 'leo')
  const seeds = await wica.agent('sam', 'Semis')
  await wica.say('sam', seeds, 'Les graines sont arrivées.')
  await wica.share('sam', 'agent', seeds, 'leo', 'see')
  const leo = await as('leo', room(seeds))
  await message(leo, 'Les graines sont arrivées.').waitFor()
  await leo.getByText('@sam lets you read it').waitFor()
  expect(await field(leo).count()).toBe(0)
  expect(await button(leo, 'Share').count()).toBe(0)
  expect(await problems(leo)).toEqual([])

  const sam = await as('sam', room(seeds))
  const level = async (name: string) => {
    await press(button(sam, 'Share'))
    const share = sam.getByRole('dialog', { name: 'Share Semis' })
    await share.getByRole('combobox', { name: 'What Léo Marchand can do' }).selectOption(name)
    await sam.waitForTimeout(300)
    await share.getByRole('button', { name: 'Close' }).click()
  }
  await level('Use')
  await field(leo).waitFor()
  await say(leo, 'Merci !')
  await message(leo, 'J’ai bien lu').waitFor()
  await message(sam, 'Merci !').waitFor()
  expect(await button(leo, 'Share').count()).toBe(0)

  await level('Manage')
  await button(leo, 'Share').waitFor()
  await leo.getByText('Of @sam, and you manage it too').waitFor()
})

test('blocking ends both ways what was shared, and tells nobody', async () => {
  await known('sam', 'ines')
  const his = await wica.agent('sam', 'Horaires')
  const hers = await wica.agent('ines', 'Sono')
  await wica.share('sam', 'agent', his, 'ines', 'use')
  await wica.share('ines', 'agent', hers, 'sam', 'use')
  const ines = await as('ines', room(his))
  await field(ines).waitFor()
  const sam = await as('sam', '/@ines')
  await sam.getByRole('link', { name: 'Open Sono' }).waitFor()
  await press(button(sam, 'Actions for Inès'))
  await press(button(sam, 'Block Inès'))
  await sam.getByText(/what was shared is then to share again/u).waitFor()
  expect(await problems(sam)).toEqual([])
  await press(sam.getByRole('dialog').getByRole('button', { name: 'Block Inès' }))
  await sam.getByText('You blocked Inès.').waitFor()
  // What was open closes by itself, and says that it ended without saying why.
  await field(ines).waitFor({ state: 'detached' })
  await ines.getByRole('heading', { name: 'This is no longer shared with you' }).waitFor()
  expect(await ines.getByText(/block/iu).count()).toBe(0)
  await ines.goto(`${wica.url}/@sam`)
  await ines.getByText('Nobody you can reach is called @sam').waitFor()
  await sam.goto(`${wica.url}${room(hers)}`)
  await sam.getByRole('heading', { level: 1 }).waitFor()
  expect(await field(sam).count()).toBe(0)
})

test('a stranger opens a link, reads, talks, makes an account and keeps everything', async () => {
  const trips = await wica.agent('ada', 'Voyages')
  await wica.say('ada', trips, 'On voudrait aller à Lisbonne en mai, sans avion.')
  const ada = await as('ada', room(trips))
  await press(button(ada, 'Share'))
  const share = ada.getByRole('dialog', { name: 'Share Voyages' })
  await share.getByText('A link', { exact: true }).click()
  // What a link gives is said before it is made.
  await share.getByText(/Anyone with the link can read every conversation/u).waitFor()
  await press(share.getByRole('button', { name: 'Make the link' }))
  const address = await share.locator('.wica-address').innerText()
  expect(await problems(ada)).toEqual([])

  const guest = await anyone(360)
  await guest.goto(address)
  await message(guest, 'C’est possible en deux jours de train').waitFor()
  await guest
    .getByText(
      'Everyone in this conversation, and anyone with the link, can read what you write. Ada pays for you.',
    )
    .waitFor()
  // The whole of it is read on a phone: nothing around it cuts it.
  expect(
    await guest.getByText('Everyone in this conversation').evaluate((said) => {
      const text = document.createRange()
      text.selectNodeContents(said)
      const { bottom, right } = text.getBoundingClientRect()
      const cuts: string[] = []
      for (let box = said as Element | null; box !== null; box = box.parentElement) {
        const { overflowX, overflowY } = getComputedStyle(box)
        const edge = box.getBoundingClientRect()
        if (overflowY !== 'visible' && edge.bottom < bottom - 1) cuts.push(box.className)
        if (overflowX !== 'visible' && edge.right < right - 1) cuts.push(box.className)
      }
      return cuts
    }),
  ).toEqual([])
  expect(await guest.getByText('Create an account to keep this conversation').count()).toBe(0)
  expect(await problems(guest)).toEqual([])
  await say(guest, 'Et pour trois, combien ça coûterait ?')
  await message(guest, '640 €').waitFor()
  // What answers is said at the field, and is Ada's to choose.
  await atField(guest)
  await guest.getByRole('note', { name: /Only those who manage it change its model/u }).waitFor()
  expect(await button(guest, /Change the model/u).count()).toBe(0)
  // Accounts are on invitation here, so the guest asks for theirs (ADR 0097).
  const keep = button(guest, 'Keep this conversation')
  await keep.waitFor()
  expect(await problems(guest)).toEqual([])
  // One line, so that the conversation keeps the screen, on a low phone too.
  await guest.setViewportSize({ width: 360, height: 640 })
  const heightOf = async (what: string) => (await guest.locator(what).boundingBox())!.height
  expect(await heightOf('.wica-keep')).toBeLessThanOrEqual(64)
  expect(await heightOf('.wic-messages')).toBeGreaterThan(130)
  await press(keep)
  await guest.getByRole('textbox', { name: 'Your email address' }).fill('lou@example.org')
  await press(button(guest, 'Ask for an account'))
  await guest.getByRole('status').filter({ hasText: 'lou@example.org' }).waitFor()
  await press(button(guest, 'Close'))
  await button(guest, 'See your request').waitFor()
  await ada.goto(wica.url)
  await press(button(ada, 'Open it'))
  await ada.getByText('lou@example.org would like an account on this Wica.').first().waitFor()
  expect(await problems(ada)).toEqual([])
  await press(button(ada, 'Accept'))
  await ada.getByText('lou@example.org would like an account on this Wica.').waitFor({
    state: 'detached',
  })
  await guest.reload()
  await press(button(guest, 'Create my account'))
  await guest.getByRole('textbox', { name: 'Your name' }).fill('Lou Garcia')
  await guest.getByRole('textbox', { name: 'Your email address' }).fill('lou@example.org')
  await guest.getByLabel('Password', { exact: true }).fill('un mot de passe assez long')
  await press(button(guest, 'Create the account'))
  // A passkey is offered to every new account.
  await press(button(guest, 'Not now'))
  await guest.getByText('Welcome @lou. Voyages is in your list.').waitFor()
  await message(guest, 'Et pour trois, combien ça coûterait ?').waitFor()
  await field(guest).waitFor()
  // The same person: Ada sees their name on what they wrote before.
  await ada.goto(`${wica.url}${room(trips)}`)
  await ada.getByText('Lou', { exact: true }).first().waitFor()
  expect(await ada.getByText('Guest', { exact: true }).count()).toBe(0)
})

test('closing a link ends it for the guests who are reading', async () => {
  const garden = await wica.agent('ada', 'Voisinage')
  await wica.say('ada', garden, 'Qui apporte quoi pour la fête ?')
  const { token } = await wica.link('ada', 'agent', garden, 'use')
  const guests = [await anyone(), await anyone(360)]
  for (const guest of guests) {
    await guest.goto(`${wica.url}/open#${token}`)
    await message(guest, 'Inès apporte la sono').waitFor()
  }
  const ada = await as('ada', room(garden))
  // On a phone, sharing is a row of the room's menu.
  await ada.setViewportSize({ width: 360, height: 740 })
  await press(button(ada, /^Actions for/u))
  await press(ada.getByText('Share', { exact: true }))
  const share = ada.getByRole('dialog', { name: 'Share Voisinage' })
  await share.getByText('A link', { exact: true }).click()
  await share.getByText('2 people came by it.').waitFor()
  await press(share.getByRole('button', { name: 'Close the link' }))
  await share.getByRole('button', { name: 'Make the link' }).waitFor()
  for (const guest of guests) {
    await guest.getByRole('heading', { name: 'This is no longer shared with you' }).waitFor()
    expect(await guest.getByText('Inès apporte la sono').count()).toBe(0)
    expect(await problems(guest)).toEqual([])
  }
  const late = await anyone()
  await late.goto(`${wica.url}/open#${token}`)
  await late.getByRole('heading', { name: 'This link is closed' }).waitFor()
})

test('the page of someone shows what the person gave them, not what others did', async () => {
  await known('mina', 'nour')
  await known('mina', 'leo')
  await known('nour', 'leo')
  const choir = await wica.agent('mina', 'Chorale')
  const meals = await wica.agent('nour', 'Repas')
  await wica.share('mina', 'agent', choir, 'nour', 'manage')
  await wica.share('mina', 'agent', choir, 'leo', 'use')
  await wica.share('nour', 'agent', meals, 'leo', 'use')
  const nour = await as('nour', '/@leo')
  await nour.getByRole('link', { name: 'Open Repas' }).waitFor()
  expect(await nour.getByRole('link', { name: 'Open Chorale' }).count()).toBe(0)
  // Once Nour gives it too, it is theirs to show.
  await wica.share('nour', 'agent', choir, 'leo', 'use')
  await nour.reload()
  await nour.getByRole('link', { name: 'Open Chorale' }).waitFor()
  expect(await problems(nour)).toEqual([])
})

test('someone who came by a link is listed, and one press takes them out for good', async () => {
  const diary = await wica.agent('mina', 'Agenda')
  await wica.say('mina', diary, 'Qui vient jeudi ?')
  const { token } = await wica.link('mina', 'agent', diary, 'use')
  const guest = await anyone(360)
  await guest.goto(`${wica.url}/open#${token}`)
  await message(guest, 'Qui vient jeudi ?').waitFor()
  for (const width of [360, 1280]) {
    const mina = await as('mina', room(diary), width)
    if (width === 360) {
      await press(button(mina, /^Actions for/u))
      await press(mina.getByText('Share', { exact: true }))
    } else await press(button(mina, 'Share'))
    const share = mina.getByRole('dialog', { name: 'Share Agenda' })
    await share.getByRole('heading', { name: 'Came by a link' }).waitFor()
    await share.getByText(/Closing the link is the only sure way/u).waitFor()
    expect(await problems(mina)).toEqual([])
    if (width === 360) continue
    await press(share.getByRole('button', { name: 'Remove' }))
    await mina.getByText(/can no longer open Agenda/u).waitFor()
    await share.getByRole('heading', { name: 'Came by a link' }).waitFor({ state: 'detached' })
  }
  await guest.getByRole('heading', { name: 'This is no longer shared with you' }).waitFor()
  expect(await guest.getByText('Qui vient jeudi ?').count()).toBe(0)
  expect(await problems(guest)).toEqual([])
  // The same browser does not come back by the same link.
  await guest.goto(`${wica.url}/open#${token}`)
  await guest.getByRole('heading', { name: 'This link is closed' }).waitFor()
})

test('when an access ends, whoever had it is told so and led Home; a stranger learns nothing', async () => {
  await known('sam', 'samira')
  const shed = await wica.agent('sam', 'Cabane')
  await wica.share('sam', 'agent', shed, 'samira', 'use')
  const samira = await as('samira', room(shed))
  await field(samira).waitFor()
  await wica.people.sam.call('DELETE', `/api/access/agent/${shed}`, {
    with: { kind: 'person', id: wica.people.samira.id },
  })
  await samira.getByRole('heading', { name: 'This is no longer shared with you' }).waitFor()
  expect(await problems(samira)).toEqual([])
  await press(samira.getByRole('link', { name: 'Back to Home' }))
  await samira.waitForURL(`${wica.url}/`)

  const joel = await as('joel', room(shed))
  await joel.getByRole('heading', { name: 'No such conversation' }).waitFor()
  expect(await joel.getByText(/shared with you/u).count()).toBe(0)
})

test('a page whose live connection is refused stops asking, and says what to do', async () => {
  const notes = await wica.agent('joel', 'Carnet')
  let refuses = true
  let asked = 0
  const served = Promise.withResolvers<void>()
  // In front of Wica, what refuses its WebSockets, as a proxy set wrongly does.
  const front = Bun.serve({
    port: 0,
    hostname: 'localhost',
    fetch(request) {
      const url = new URL(request.url)
      if (request.headers.get('upgrade') === 'websocket') {
        asked += 1
        if (refuses) return new Response('Forbidden', { status: 403 })
        served.resolve()
      }
      const headers = new Headers(request.headers)
      headers.delete('host')
      if (headers.has('origin')) headers.set('origin', wica.url)
      return fetch(`${wica.url}${url.pathname}${url.search}`, {
        method: request.method,
        headers,
        body: request.body,
        redirect: 'manual',
        decompress: false,
      })
    },
  })
  try {
    const joel = await as('joel')
    await joel.setViewportSize({ width: 360, height: 740 })
    await joel.goto(`http://localhost:${front.port}${room(notes)}`)
    await joel.getByText(/Wica refuses the live connection of this page/u).waitFor()
    expect(await problems(joel)).toEqual([])
    // Each stream of the page finds out for itself, at its next try.
    await joel.waitForTimeout(5000)
    const before = asked
    await joel.waitForTimeout(12_000)
    expect(asked).toBe(before)
    refuses = false
    await press(button(joel, 'Try now'))
    // A browser itself makes a page wait a few seconds after several refusals.
    await served.promise
    await joel.getByText(/Wica refuses the live connection of this page/u).waitFor({
      state: 'detached',
    })
  } finally {
    await front.stop(true)
  }
})

test('in a channel, two people and a Wicamarade of each: they wake each other, and one asks its own person', async () => {
  await known('mina', 'samira')
  const trips = await wica.agent('mina', 'Voyages')
  const week = await wica.agent('samira', 'Semainier')
  await wica.share('samira', 'agent', week, 'mina', 'use')
  await wica.share('mina', 'agent', trips, 'samira', 'use')
  const mina = await as('mina')
  await makesNew(mina, 'New channel')
  const made = mina.getByRole('dialog', { name: 'New channel' })
  await made.getByRole('textbox', { name: 'Name' }).fill('Lisbonne')
  await made.getByText('Voyages', { exact: true }).click()
  await made.getByText('Semainier', { exact: true }).click()
  await press(made.getByRole('button', { name: 'Make the channel' }))
  await mina.getByRole('heading', { level: 1, name: 'Lisbonne' }).waitFor()
  await press(button(mina, 'Invite'))
  const who = mina.getByRole('dialog', { name: 'Who is in Lisbonne' })
  await who.getByText('The person you add reads everything said here').waitFor()
  await press(who.getByRole('button', { name: 'Samira Kaci, @samira' }))
  await mina.getByText('Samira is now in Lisbonne.').waitFor()
  expect(await problems(mina)).toEqual([])
  await who.getByRole('button', { name: 'Close' }).click()
  const id = new URL(mina.url()).pathname.split('/').at(-1)!

  const samira = await as('samira', channel(id), 360)
  await field(samira).waitFor()
  const before = wica.asked()
  // Nobody is called: the words reach everyone, and no model starts.
  await say(samira, 'Bonjour Voyages, bonjour Semainier')
  await samira.getByText('Sent to everyone. No Wicamarade wakes without its @.').waitFor()
  await message(mina, 'bonjour Semainier').waitFor()
  await mina.waitForTimeout(1500)
  expect(wica.asked()).toBe(before)

  // The name under the field puts the @.
  await press(button(mina, 'Call Voyages'))
  expect(await field(mina).inputValue()).toBe('@Voyages ')
  await field(mina).pressSequentially('demande à Semainier')
  await mina.keyboard.press('Enter')
  for (const page of [mina, samira]) {
    await message(page, '@Semainier, quels jours sont libres en mai ?').waitFor()
    await message(page, 'du jeudi 14 au lundi 18 mai').waitFor()
    await message(page, 'Alors je retiens du 14 au 18 mai.').waitFor()
  }
  // Voyages, then Semainier, then Voyages: each answered the one that called it, and nobody else.
  expect(wica.asked()).toBe(before + 3)
  expect(await problems(samira)).toEqual([])
  expect(await problems(mina)).toEqual([])

  // An @ in a quote wakes nobody.
  const answered = message(mina, '@Semainier, quels jours sont libres en mai ?')
  await answered.hover()
  await press(answered.getByRole('button', { name: /^Reply/u }))
  expect(await field(mina).inputValue()).toContain('> @Semainier, quels jours')
  await field(mina).fill('> @Semainier, quels jours sont libres en mai ?\n\nMerci à vous deux')
  await mina.keyboard.press('Enter')
  await message(samira, 'Merci à vous deux').waitFor()
  await mina.waitForTimeout(1500)
  expect(wica.asked()).toBe(before + 3)

  // Mina has Samira's Wicamarade ask for something: it waits for Samira, and Mina sees that.
  await say(mina, '@Semainier, note que nous partons le 14 mai')
  await mina.getByText(/waits for Samira/u).waitFor()
  expect(await button(mina, /^Allow( once)?$/u).count()).toBe(0)
  await button(samira, /^Allow( once)?$/u).waitFor()
  const hall = await as('samira')
  await press(button(hall, /^Open/u))
  await hall
    .getByText(/note que nous partons le 14 mai/u)
    .first()
    .waitFor()
  await ready(hall)
  await press(button(hall, /^Allow( once)?$|^Yes/u))
  await message(mina, 'C’est noté.').waitFor()
})
