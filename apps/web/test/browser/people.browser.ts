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
import { type Someone, startSeveral } from '../e2e/several.ts'
import { findChromium } from './check.ts'
import { press, ready } from './ready.ts'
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
  await press(sam.getByRole('dialog').getByRole('button', { name: 'Block Inès' }))
  await sam.getByText('You blocked Inès.').waitFor()
  // What was open closes by itself.
  await field(ines).waitFor({ state: 'detached' })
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
  await guest.getByText('Ada can read what you write here, and pays for you.').waitFor()
  expect(await guest.getByText('Create an account to keep this conversation').count()).toBe(0)
  expect(await problems(guest)).toEqual([])
  await say(guest, 'Et pour trois, combien ça coûterait ?')
  await message(guest, '640 €').waitFor()
  // What answers is said, and is Ada's to choose.
  await guest.getByRole('note', { name: /Only those who manage it change its model/u }).waitFor()
  expect(await button(guest, /Change the model/u).count()).toBe(0)
  await guest.getByText('Create an account to keep this conversation').waitFor()
  expect(await problems(guest)).toEqual([])
  await wica.auth.signUp.invite({
    email: 'lou@example.org',
    invitedBy: null,
    invitedAt: new Date(),
  })
  await press(button(guest, 'Create an account'))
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
  await ada.reload()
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
    await guest.getByRole('heading', { name: 'This link is closed' }).waitFor()
    expect(await guest.getByText('Inès apporte la sono').count()).toBe(0)
    expect(await problems(guest)).toEqual([])
  }
  const late = await anyone()
  await late.goto(`${wica.url}/open#${token}`)
  await late.getByRole('heading', { name: 'This link is closed' }).waitFor()
})

test('in a channel, two people and a Wicamarade of each: they wake each other, and one asks its own person', async () => {
  await known('mina', 'samira')
  const trips = await wica.agent('mina', 'Voyages')
  const week = await wica.agent('samira', 'Semainier')
  await wica.share('samira', 'agent', week, 'mina', 'use')
  await wica.share('mina', 'agent', trips, 'samira', 'use')
  const mina = await as('mina')
  await press(button(mina, 'New channel'))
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
