// Channels and the person's list in a real browser (ADR 0057): the person makes a channel of two
// Wicamarades, where only the one an `@` calls answers; when
// the Wicamarades answer each other too many times, a sheet asks the person to let them go on;
// and the person keeps a room among the favorites, or hides it, from the room's menu. Each at 360
// and 1440 pixels, in both themes, with the demonstration model.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { makesNew, press, ready, tidies } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(120_000)
const STEP_MS = 20_000

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''

beforeAll(async () => {
  wica = await startDemoWica('single-person', 0, { delayMs: 1 })
  // The browser's home is a temporary folder, so it writes nothing in the person's.
  home = await mkdtemp(join(tmpdir(), 'wica-channels-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
})

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

const SIZES = [
  { width: 360, dark: false },
  { width: 1440, dark: true },
  { width: 360, dark: true },
  { width: 1440, dark: false },
] as const

/** How many pages the tests opened, so that each Wicamarade has a name of its own. */
let opened = 0

/** A signed-in page with two new Wicamarades, named after `base`. */
async function twoWicamarades(width: number, dark: boolean, on = wica) {
  const n = ++opened
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    colorScheme: dark ? 'dark' : 'light',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  const page = await context.newPage()
  await page.goto(on.launch)
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  const names = [`Gardener ${n}`, `Cook ${n}`] as const
  const ids: string[] = []
  for (const name of names) ids.push((await api(page, 'POST', '/api/agents', { name })).id)
  return { context, page, names, ids, phone }
}

const api = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, p, b]) => {
      const answer = await fetch(p as string, {
        method: m as string,
        headers: { 'content-type': 'application/json' },
        ...(b === undefined ? {} : { body: JSON.stringify(b) }),
      })
      return (await answer.json()) as { id: string }
    },
    [method, path, body] as const,
  )

const say = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.keyboard.press('Enter')
}

/** The message of a Wicamarade in the channel, under its name. */
const said = (page: Page, name: string, text: string) =>
  page.locator('.wic-message-assistant', { hasText: text }).filter({ hasText: `${name} says` })

/** The accessible name of a Wicamarade's row: its name, then what it does, if anything. */
const own = (name: string) => new RegExp(`^${name}(,|$)`)

const problems = (page: Page) =>
  page.evaluate(() => [
    ...globalThis.wicMeasures.sideways(),
    ...globalThis.wicMeasures.targets(),
    ...globalThis.wicMeasures.contrast(),
    ...globalThis.wicaRules.cut(),
  ])

describe('a channel', () => {
  for (const { width, dark } of SIZES)
    test(`is made from the list, and only the one an @ calls answers in it, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names } = await twoWicamarades(width, dark)
      const [gardener, cook] = names
      await page.goto(wica.url)
      await makesNew(page, 'New channel')
      const dialog = page.getByRole('dialog', { name: 'New channel' })
      await dialog.getByRole('textbox', { name: 'Name' }).fill(`Kitchen garden ${gardener}`)
      await dialog.getByText(gardener, { exact: true }).click()
      await dialog.getByText(cook, { exact: true }).click()
      await dialog.getByRole('button', { name: 'Make the channel' }).click()
      await page.getByRole('heading', { level: 1, name: `Kitchen garden ${gardener}` }).waitFor()
      const wall = page.locator('.wica-wall')
      await wall.getByRole('img', { name: new RegExp(`^${gardener}`) }).waitFor()
      await wall.getByRole('img', { name: new RegExp(`^${cook}`) }).waitFor()
      await say(page, `${gardener}, what do we plant`)
      await page.getByText('Sent to everyone. No Wicamarade wakes without its @.').waitFor()
      await say(page, `@${cook}, what do you need`)
      await said(page, cook, `You said: @${cook}, what do you need`).waitFor()
      // Nobody else answered, and nobody the first message.
      expect(await page.locator('.wic-message-assistant').count()).toBe(1)
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  for (const { width, dark } of SIZES.slice(0, 2))
    test(`asks the person to let the Wicamarades go on after they answered each other too often, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark)
      const channel = await api(page, 'POST', '/api/channels', { name: 'Chatter', agents: ids })
      await page.goto(`${wica.url}/c/${channel.id}`)
      await page.getByRole('heading', { level: 1, name: 'Chatter' }).waitFor()
      // Each names the other in its reply, so they answer each other until the limit.
      await say(page, `@${names[0]} and @${names[1]}, talk`)
      const sheet = page.locator('.wica-held')
      await sheet.getByText('They wait', { exact: true }).waitFor()
      const before = await page.locator('.wic-message-assistant').count()
      expect(await problems(page)).toEqual([])
      await sheet.getByRole('button', { name: 'Let them go on' }).click()
      await page.waitForFunction(
        (count) => document.querySelectorAll('.wic-message-assistant').length > count,
        before,
      )
      await context.close()
    })
})

/** The turn that holds a Wicamarade's crab, its line of work and what it said, by its name. */
const turnOf = (page: Page, name: string) =>
  page.locator('.wic-turn', { has: page.locator('.wic-work-title', { hasText: `${name}:` }) })

describe('the work of a Wicamarade in a channel', () => {
  // A Wica of its own whose steps take time, so that the work can be seen, and stopped, while it
  // goes on.
  let slow: Awaited<ReturnType<typeof startDemoWica>>
  beforeAll(async () => {
    slow = await startDemoWica('single-person', 0, { delayMs: 40 })
  })
  afterAll(async () => {
    await slow?.stop()
  })

  for (const { width, dark } of SIZES.slice(0, 2))
    test(`shows as a turn under its crab, with its name, its steps and its closed line, then its reply, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark, wica)
      const [, cook] = names
      const channel = await api(page, 'POST', '/api/channels', {
        name: `Boxes ${cook}`,
        agents: ids,
      })
      await page.goto(`${wica.url}/c/${channel.id}`)
      await say(page, `@${cook}, sort the dozens of boxes`)
      await said(page, cook, 'All thirty boxes are sorted.').waitFor()
      const turn = turnOf(page, cook)
      // Its crab stands beside it and its closed line says who worked, for how long and what it did.
      expect(await turn.locator('.wic-turn-figure').count()).toBe(1)
      const line = turn.locator('.wic-work-line')
      expect(await line.textContent()).toMatch(new RegExp(`^${cook}: Worked for .*30 searches$`))
      expect(await line.getAttribute('aria-expanded')).toBe('false')
      // The line comes before the reply, as in a room, and opens onto the steps.
      const order = await turn.evaluate((element) => {
        const all = [...element.querySelectorAll('.wic-work, .wic-message-assistant')]
        return all.map((one) => (one.classList.contains('wic-work') ? 'work' : 'reply'))
      })
      expect(order).toEqual(['work', 'reply'])
      await line.click()
      await turn.getByText('Searched Notion for “box 30”').first().waitFor()
      // The reply is the turn's answer: the channel does not say it a second time.
      expect(await page.getByText('All thirty boxes are sorted.').count()).toBe(1)
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  for (const { width, dark } of SIZES.slice(0, 2))
    test(`shows its live line with its name while it works, says it on its row, and keeps what a stop cut, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark, slow)
      const [, cook] = names
      const channel = await api(page, 'POST', '/api/channels', {
        name: `Slow ${cook}`,
        agents: ids,
      })
      await page.goto(`${slow.url}/c/${channel.id}`)
      await say(page, `@${cook}, sort the dozens of boxes`)
      const turn = turnOf(page, cook)
      // While it works: its crab, its name on the live line, and the button that stops it.
      await turn
        .locator('.wic-work-title', { hasText: `${cook}: ` })
        .first()
        .waitFor()
      await page.getByRole('button', { name: `Stop ${cook}` }).waitFor()
      expect(await turn.locator('.wic-turn-figure').count()).toBe(1)
      // Its row says what it does, from anywhere.
      await page.goto(slow.url)
      await page
        .getByRole('link', { name: new RegExp(`^${cook}, (Searching|Thinking|Using)`) })
        .first()
        .waitFor()
      await page.goto(`${slow.url}/c/${channel.id}`)
      await page.getByRole('button', { name: `Stop ${cook}` }).click()
      // What it did stays, with who stopped it, once, and nothing of a reply it never gave.
      const stopped = turnOf(page, cook).locator('.wic-work-line')
      await stopped.getByText(`${cook}: Stopped by you`).waitFor()
      expect(await stopped.textContent()).toMatch(/\d search(es)?$/u)
      // The stop is said once on the closed line, not again as a sentence under it.
      expect(await page.getByText('Stopped by you.', { exact: true }).count()).toBe(0)
      expect(await page.getByText(`${cook}: Stopped by you`).count()).toBe(1)
      expect(await page.locator('.wic-message-assistant').count()).toBe(0)
      await page.reload()
      await page.getByText(`${cook}: Stopped by you`).waitFor()
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  test('shows its reply as it is written, then says it once', async () => {
    const { context, page, names, ids } = await twoWicamarades(1440, false, slow)
    const [, cook] = names
    const channel = await api(page, 'POST', '/api/channels', { name: `Live ${cook}`, agents: ids })
    await page.goto(`${slow.url}/c/${channel.id}`)
    const last = 'and the very last word is marmalade'
    await say(page, `@${cook}, repeat what follows one word after the other, ${last}`)
    const turn = turnOf(page, cook)
    // The beginning of the reply is there while the end is not written yet.
    await turn.getByText('You said:').waitFor()
    expect(await turn.getByText('marmalade').count()).toBe(0)
    await turn.getByText('marmalade').waitFor()
    await page.getByRole('button', { name: `Stop ${cook}` }).waitFor({ state: 'detached' })
    expect(await page.locator('.wic-message-assistant', { hasText: 'marmalade' }).count()).toBe(1)
    await context.close()
  })
})

describe('a Wicamarade that chooses not to answer another one', () => {
  for (const { width, dark } of SIZES.slice(0, 2))
    test(`says nothing in the channel, where its work says its choice, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark)
      const channel = await api(page, 'POST', '/api/channels', {
        name: `Quiet ${names[0]}`,
        agents: ids,
      })
      await page.goto(`${wica.url}/c/${channel.id}`)
      // Both answer the person, and each reply names the other, who reads it and stays silent.
      await say(page, `@${names[0]} and @${names[1]}, give each other a nod`)
      for (const name of names) await said(page, name, 'You said: ').waitFor()
      const lines = page.locator('.wic-work-line')
      await lines.nth(1).waitFor()
      // Its choice is one press away, in the work of the one that made it.
      const count = await lines.count()
      for (let i = 0; i < count; i++) await lines.nth(i).click()
      for (const nth of [0, 1])
        await page.getByText('Chose not to answer another Wicamarade').nth(nth).waitFor()
      // Two replies and no more, nothing of what it wrote beside its choice, and no limit reached.
      await page.reload()
      await said(page, names[1], 'You said: ').waitFor()
      await lines.nth(1).waitFor()
      expect(await page.locator('.wic-message-assistant').count()).toBe(2)
      expect(await page.getByText('Nothing to add.').count()).toBe(0)
      expect(await page.locator('.wica-held').count()).toBe(0)
      expect(await problems(page)).toEqual([])
      await context.close()
    })
})

describe('a message of the person changed in a channel', () => {
  for (const { width, dark } of SIZES.slice(0, 2))
    test(`shows the work it starts, beside the work of before, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark)
      const [, cook] = names
      const channel = await api(page, 'POST', '/api/channels', {
        name: `Changed ${cook}`,
        agents: ids,
      })
      await page.goto(`${wica.url}/c/${channel.id}`)
      await say(page, `@${cook}, find the receipts`)
      await said(page, cook, 'I found 14 receipts').waitFor()
      await say(page, `@${cook}, sort the boxes`)
      const old = page.locator('.wic-message-user', { hasText: 'sort the boxes' })
      await said(page, cook, 'sort the boxes').waitFor()
      await old.hover()
      await old.getByRole('button', { name: 'Edit this message' }).click()
      await page.locator('.wica-edit textarea').fill(`@${cook}, sort the dozens of boxes`)
      await page.getByRole('button', { name: 'Send the edit' }).click()
      const shows = async () => {
        await said(page, cook, 'All thirty boxes are sorted.').waitFor()
        const lines = turnOf(page, cook).locator('.wic-work-line')
        // The work of the message before the change stays; that of the change comes after it.
        await lines.getByText(/30 searches/).waitFor()
        const texts = await lines.allTextContents()
        expect(texts).toHaveLength(2)
        expect(texts[1]).toContain('30 searches')
      }
      await shows()
      await page.reload()
      await shows()
      expect(await problems(page)).toEqual([])
      await context.close()
    })
})

describe('a Wicamarade of a channel that asks the person', () => {
  // Its own Wica, so that what the other tests leave waiting does not count here.
  let quiet: Awaited<ReturnType<typeof startDemoWica>>
  beforeAll(async () => {
    quiet = await startDemoWica('single-person', 0, { delayMs: 1 })
  })
  afterAll(async () => {
    await quiet?.stop()
  })

  for (const { width, dark } of SIZES.slice(0, 2))
    test(`is answered in the channel, and shows in the hall, the count and its rows, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark, quiet)
      const [, cook] = names
      const title = `Soup ${cook}`
      const channel = await api(page, 'POST', '/api/channels', { name: title, agents: ids })
      await page.goto(`${quiet.url}/c/${channel.id}`)
      await page.getByRole('heading', { level: 1, name: title }).waitFor()
      await say(page, `@${cook}, write this down with the tool: soup on Friday`)
      // The request is in the channel, under the Wicamarade's name, and the channel does not
      // say it thinks.
      const ask = page.getByText(`${cook} asks you`, { exact: true })
      await ask.waitFor()
      await page.getByText('May it use the tool “Write note”?').waitFor()
      expect(await page.getByRole('button', { name: 'Stop' }).count()).toBe(0)
      expect(await page.getByText('Thinking', { exact: true }).count()).toBe(0)
      // Its rows say it waits, and so does the count of Home, from another room.
      await page.goto(quiet.url)
      await press(page.getByRole('button', { name: 'Later', exact: true }))
      await ready(page)
      const row = (name: string, line: string) =>
        page.getByRole('link', { name: new RegExp(`^${name}, (With .*, )?${line}`) })
      // Cook's row says where it asks, since its own room holds no request.
      await row(cook, `Asks you in ${title}`).first().waitFor()
      await row(title, 'Waits for you').first().waitFor()
      await page.locator('[aria-label="Home: one thing waits for you"]').first().waitFor()
      // The hall holds the same request, and says where it is asked.
      await page.getByText(`${cook} asks you in ${title}`, { exact: true }).first().waitFor()
      // Pressing Cook's row leads to where the request waits, not to its empty room.
      await row(cook, `Asks you in ${title}`).first().click()
      await page.waitForURL(`**/c/${channel.id}`)
      await page.getByText('May it use the tool “Write note”?').waitFor()
      // It is answered in its story, which says where it is asked too.
      await page.goto(quiet.url)
      await press(page.getByRole('button', { name: 'Open it' }))
      await ready(page)
      await page.getByText(`${cook} asks you in ${title}`, { exact: true }).waitFor()
      await page
        .getByRole('button', { name: /^Allow/ })
        .first()
        .click()
      await page.getByRole('button', { name: /^Allow/ }).waitFor({ state: 'detached' })
      await page.goto(`${quiet.url}/c/${channel.id}`)
      await page.getByText('Soup on Friday', { exact: false }).first().waitFor()
      expect(await page.getByRole('button', { name: /^Allow/ }).count()).toBe(0)
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  for (const { width, dark } of SIZES.slice(0, 2))
    test(`shows a channel that waits to go on in the hall and the count, where it is let go, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark, quiet)
      const title = `Chatter ${names[0]}`
      const channel = await api(page, 'POST', '/api/channels', { name: title, agents: ids })
      await page.goto(`${quiet.url}/c/${channel.id}`)
      await say(page, `@${names[0]} and @${names[1]}, talk`)
      await page.locator('.wica-held').getByText('They wait', { exact: true }).waitFor()
      // From the hall, the channel waits as a Wicamarade's request does.
      await page.goto(quiet.url)
      await press(page.getByRole('button', { name: 'Later', exact: true }))
      await ready(page)
      await page.getByText('They wait', { exact: true }).waitFor()
      expect(await page.getByText('Nothing waits for you.').count()).toBe(0)
      await page.locator('[aria-label^="Home: "]').first().waitFor()
      await page
        .getByRole('link', { name: new RegExp(`^${title}, (With .*, )?Waits for you`) })
        .first()
        .waitFor()
      const before = await page.locator('.wic-message-assistant').count()
      await page.goto(quiet.url)
      await press(page.getByRole('button', { name: /^Open/ }))
      await press(page.getByRole('button', { name: 'Let them go on' }))
      await page.getByText('They go on.').waitFor()
      await page.goto(`${quiet.url}/c/${channel.id}`)
      await page.waitForFunction(
        (count) => document.querySelectorAll('.wic-message-assistant').length > count,
        before,
      )
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  for (const { width, dark } of SIZES.slice(0, 2))
    test(`is answered by a sentence that names nobody, which it alone reads, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids } = await twoWicamarades(width, dark, quiet)
      const [gardener, cook] = names
      const channel = await api(page, 'POST', '/api/channels', {
        name: `Stew ${cook}`,
        agents: ids,
      })
      await page.goto(`${quiet.url}/c/${channel.id}`)
      await say(page, `@${cook}, write this down with the tool: stew on Sunday`)
      await page.getByText('May it use the tool “Write note”?').waitFor()
      // The field does not say that a sentence answers it: only a button allows it.
      await page.getByPlaceholder('Or write something else').waitFor()
      await say(page, 'Yes, go ahead')
      await page.getByText('May it use the tool “Write note”?').waitFor({ state: 'detached' })
      // The one that asked read the sentence, and the other, whom it was not for, did not.
      await said(page, cook, 'You said: Yes, go ahead').waitFor()
      expect(await said(page, gardener, 'Yes, go ahead').count()).toBe(0)
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  test('is answered in the channel itself', async () => {
    const { context, page, names, ids } = await twoWicamarades(1440, false, quiet)
    const [, cook] = names
    const channel = await api(page, 'POST', '/api/channels', {
      name: `Pantry ${cook}`,
      agents: ids,
    })
    await page.goto(`${quiet.url}/c/${channel.id}`)
    await say(page, `@${cook}, write this down with the tool: bread on Monday`)
    await page
      .getByRole('button', { name: /^Allow/ })
      .first()
      .click()
    await page.getByText(`${cook} asks you`, { exact: true }).waitFor({ state: 'detached' })
    await said(page, cook, 'bread on Monday').waitFor()
    await context.close()
  })
})

describe("the person's list", () => {
  // Its own Wica: on a phone the list is in the hall, which shows only what waits while the other
  // tests leave something waiting.
  let empty: Awaited<ReturnType<typeof startDemoWica>>
  beforeAll(async () => {
    empty = await startDemoWica('single-person', 0, { delayMs: 1 })
  })
  afterAll(async () => {
    await empty?.stop()
  })

  for (const { width, dark } of SIZES)
    test(`keeps a room among the favorites, or hides it and counts it, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids, phone } = await twoWicamarades(width, dark, empty)
      const [gardener] = names
      await page.goto(`${empty.url}/a/${ids[0]}`)
      const menu = page.getByRole('button', { name: `Actions for ${gardener}` })
      await menu.click()
      await tidies(page)
      await press(page.getByRole('button', { name: 'Keep it in your favorites' }))
      /** The person's list: the sidebar, or the hall of a phone. */
      const list = async () => {
        if (phone) await page.goto(empty.url)
        return page.getByRole('navigation', { name: /^Rooms of / })
      }
      const favorites = (await list()).getByRole('list', { name: 'Favorites' })
      await favorites.getByRole('link', { name: own(gardener) }).waitFor()
      expect(await problems(page)).toEqual([])
      if (phone) await page.goto(`${empty.url}/a/${ids[0]}`)
      await menu.click()
      await tidies(page)
      await press(page.getByRole('button', { name: 'Hide it from your list' }))
      const side = await list()
      // Wicamarades of the earlier tests may be hidden too: the count holds them all.
      const count = side.getByRole('button', { name: /^\d+ hidden$/ })
      await side.getByRole('link', { name: own(gardener) }).waitFor({ state: 'detached' })
      await count.waitFor()
      await count.click()
      await side
        .getByRole('list', { name: 'Hidden' })
        .getByRole('link', { name: own(gardener) })
        .waitFor()
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  for (const { width, dark } of SIZES.slice(0, 2))
    test(`offers the folders that exist, so that a second room goes in without typing its name, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids, phone } = await twoWicamarades(width, dark, empty)
      const folder = `Kitchen ${names[0]}`
      // The first room makes the folder.
      await page.goto(`${empty.url}/a/${ids[0]}`)
      await page.getByRole('button', { name: `Actions for ${names[0]}` }).click()
      await tidies(page)
      await press(page.getByRole('button', { name: 'Put it in a new folder' }))
      await page.getByRole('textbox', { name: 'Folder' }).fill(folder)
      await page.getByRole('button', { name: 'Save' }).click()
      // The second one finds it among the rows of its menu.
      await page.goto(`${empty.url}/a/${ids[1]}`)
      await page.getByRole('button', { name: `Actions for ${names[1]}` }).click()
      await tidies(page)
      expect(await page.getByRole('textbox', { name: 'Folder' }).count()).toBe(0)
      await press(page.getByRole('button', { name: `Put it in ${folder}` }))
      if (phone) await page.goto(empty.url)
      const inFolder = page
        .getByRole('navigation', { name: /^Rooms of / })
        .getByRole('list', { name: folder })
      await inFolder.getByRole('link', { name: own(names[0]) }).waitFor()
      await inFolder.getByRole('link', { name: own(names[1]) }).waitFor()
      expect(await problems(page)).toEqual([])
      await context.close()
    })
})
