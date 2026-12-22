// Channels and the person's list in a real browser (ADR 0057): the person makes a channel of two
// Wicamarades, its host answers what names nobody and the one named answers what names it; when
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
async function twoWicamarades(width: number, dark: boolean) {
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
  await page.goto(wica.launch)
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
    test(`is made from the list, its host answers what names nobody and the one named what names it, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names } = await twoWicamarades(width, dark)
      const [gardener, cook] = names
      await page.goto(wica.url)
      await page.getByRole('button', { name: 'New channel' }).click()
      const dialog = page.getByRole('dialog', { name: 'New channel' })
      await dialog.getByRole('textbox', { name: 'Name' }).fill(`Kitchen garden ${gardener}`)
      await dialog.getByText(gardener, { exact: true }).click()
      await dialog.getByText(cook, { exact: true }).click()
      await dialog.getByRole('button', { name: 'Make the channel' }).click()
      await page.getByRole('heading', { level: 1, name: `Kitchen garden ${gardener}` }).waitFor()
      await page.getByText(`With ${gardener} and ${cook}.`).waitFor()
      await say(page, 'What do we plant')
      await said(page, gardener, 'You said: What do we plant').waitFor()
      await say(page, `${cook}, what do you need`)
      await said(page, cook, `You said: ${cook}, what do you need`).waitFor()
      // Nobody else answered: one reply for each message.
      expect(await page.locator('.wic-message-assistant').count()).toBe(2)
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
      await say(page, `${names[0]} and ${names[1]}, talk`)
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

describe("the person's list", () => {
  for (const { width, dark } of SIZES)
    test(`keeps a room among the favorites, or hides it and counts it, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, names, ids, phone } = await twoWicamarades(width, dark)
      const [gardener] = names
      await page.goto(`${wica.url}/a/${ids[0]}`)
      const menu = page.getByRole('button', { name: `Actions for ${gardener}` })
      await menu.click()
      await page.getByRole('button', { name: 'Keep it in your favorites' }).click()
      /** The person's list: the sidebar, or the hall of a phone. */
      const list = async () => {
        if (phone) await page.goto(wica.url)
        return page.getByRole('navigation', { name: /^Rooms of / })
      }
      const favorites = (await list()).getByRole('list', { name: 'Favorites' })
      await favorites.getByRole('link', { name: own(gardener) }).waitFor()
      expect(await problems(page)).toEqual([])
      if (phone) await page.goto(`${wica.url}/a/${ids[0]}`)
      await menu.click()
      await page.getByRole('button', { name: 'Hide it from your list' }).click()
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
})
