// What the interface says and where it leads when something is missing: Wica out of reach and back,
// what held the focus gone, a form sent empty, a rule for a tool. Each is a moment where a person
// was once told something false, told nothing, or left on a page with no way on.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000

let wica: Awaited<ReturnType<typeof startDemoWica>>
let accounts: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''
const ids: Record<string, string> = {}

async function open(
  width: number,
  address = wica.launch,
): Promise<{ context: BrowserContext; page: Page }> {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    reducedMotion: 'reduce',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  const page = await context.newPage()
  await page.goto(address)
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  return { context, page }
}

const post = (page: Page, path: string, body: unknown) =>
  page.evaluate(
    async ([p, b]) => {
      const answer = await fetch(p as string, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(b),
      })
      return (await answer.json()) as { id: string }
    },
    [path, body] as const,
  )

/** What holds the focus: its tag, then its name or its words. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const at = document.activeElement
    return `${at?.tagName} ${at?.getAttribute('aria-label') ?? at?.textContent ?? ''}`
  })

/** Waits until something of the page holds the focus, rather than the page itself. */
const held = (page: Page) =>
  page.waitForFunction(() => document.activeElement !== document.body, undefined, {
    timeout: STEP_MS,
  })

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-guidance-browser-'))
  wica = await startDemoWica('single-person')
  accounts = await startDemoWica('accounts')
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
  const { context, page } = await open(1280)
  for (const name of ['Papers', 'Garden'])
    ids[name] = (await post(page, '/api/agents', { name })).id
  for (const name of ['notion', 'calendar', 'bread-orders'])
    await post(page, '/api/connectors', { name, url: `https://${name}.invalid/mcp` })
  await context.close()
})

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  await accounts?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

describe('Wica out of reach', () => {
  for (const width of [360, 1280])
    test(`keeps every room, says so, and catches up by itself, at ${width} pixels`, async () => {
      const { context, page } = await open(width)
      await page
        .getByRole('link', { name: /^Papers/ })
        .first()
        .waitFor()
      await context.setOffline(true)
      const line = page.getByRole('status').filter({ hasText: 'Wica is out of reach' })
      await line.waitFor()
      expect(await page.getByRole('button', { name: /first Wicamarade/ }).count()).toBe(0)
      // A room not opened yet is one the person has, not one that does not exist.
      await page
        .getByRole('link', { name: /^Papers/ })
        .first()
        .click()
      await page.getByRole('heading', { level: 1, name: 'Papers' }).waitFor()
      await line.waitFor()
      expect(await page.getByText('No such conversation').count()).toBe(0)
      const field = page.locator('.wic-composer-field')
      await field.fill('Keep these words.')
      await context.setOffline(false)
      await line.waitFor({ state: 'detached' })
      expect(await field.inputValue()).toBe('Keep these words.')
      await context.close()
    })

  test('opens a room whose messages were never read here, with its field and the reason', async () => {
    const { context, page } = await open(360)
    // The messages never come, as when the network goes before the room was read once.
    await page.route('**/api/streams/conversation%3A**', (route) => route.abort())
    await page.routeWebSocket(/\/api\/streams\/conversation%3A/u, () => {})
    await page.reload()
    await page
      .getByRole('link', { name: /^Papers/ })
      .first()
      .waitFor()
    await context.setOffline(true)
    await page
      .getByRole('link', { name: /^Papers/ })
      .first()
      .click()
    await page.getByText('not on this device yet').waitFor()
    await page.locator('.wic-composer-field').fill('Keep these words.')
    await context.close()
  })

  test('keeps the Settings open on the same page', async () => {
    const { context, page } = await open(1280)
    await page.goto(`${wica.url}/settings/connectors`)
    await page.getByText('bread-orders').first().waitFor()
    await context.setOffline(true)
    await page.getByRole('button', { name: 'Try now' }).waitFor()
    expect(await page.getByText('bread-orders').count()).toBeGreaterThan(0)
    await page.getByRole('link', { name: 'Skills' }).first().click()
    await page.getByRole('button', { name: 'Try again' }).first().waitFor()
    await context.setOffline(false)
    // The section is read again with nothing to press.
    await page.getByRole('button', { name: 'Try again' }).first().waitFor({ state: 'detached' })
    await context.close()
  })
})

describe('what floats', () => {
  for (const width of [360, 1280])
    test(`opens against its button in a list of Settings, at ${width} pixels`, async () => {
      const { context, page } = await open(width)
      await page.goto(`${wica.url}/settings/connectors`)
      const menus = page.getByRole('main').locator('.wic-pop-anchor > :first-child')
      await menus.nth(2).waitFor()
      for (let i = 0; i < 3; i++) {
        const button = menus.nth(i)
        await button.scrollIntoViewIfNeeded()
        await button.click()
        const sheet = page.locator('.wic-pop')
        await sheet.waitFor()
        await page.waitForTimeout(250)
        const at = (await button.boundingBox())!
        const box = (await sheet.boundingBox())!
        const apart = Math.max(box.y - (at.y + at.height), at.y - (box.y + box.height))
        expect(apart).toBeGreaterThanOrEqual(0)
        expect(apart).toBeLessThanOrEqual(16)
        expect(box.x + box.width).toBeGreaterThan(at.x)
        expect(box.x).toBeLessThan(at.x + at.width)
        expect(await page.evaluate(() => globalThis.wicaRules.popover())).toEqual([])
        expect(await page.evaluate(() => globalThis.wicaRules.floats())).toEqual([])
        await page.keyboard.press('Escape')
        await sheet.waitFor({ state: 'detached' })
      }
      await context.close()
    })

  test('is told by the rule when a block of the page would hold it', async () => {
    const { context, page } = await open(1280)
    await page.evaluate(() => {
      const block = document.createElement('div')
      block.style.transform = 'translateZ(0)'
      block.innerHTML = '<p style="position: fixed; top: 0">adrift</p>'
      document.body.append(block)
    })
    expect(await page.evaluate(() => globalThis.wicaRules.floats())).toHaveLength(1)
    await context.close()
  })
})

describe('the focus, when what held it leaves', () => {
  test('goes to the message field once a question is answered', async () => {
    const { context, page } = await open(1280)
    await page.goto(`${wica.url}/local/${ids.Papers}`)
    await page.locator('.wic-composer-field').fill('ask me something')
    await page.keyboard.press('Enter')
    const option = page.locator('.wic-messages .wica-option').first()
    await option.focus()
    await page.keyboard.press('Enter')
    await option.waitFor({ state: 'detached' })
    await held(page)
    expect(await focused(page)).toStartWith('TEXTAREA')
    await context.close()
  })

  test('goes to the title of the hall once a room went to the trash', async () => {
    const { context, page } = await open(1280)
    const { id } = await post(page, '/api/agents', { name: 'Leaving' })
    await page.goto(`${wica.url}/local/${id}`)
    await page.getByRole('button', { name: 'Actions for Leaving' }).click()
    await page.getByRole('button', { name: 'Put it in the trash' }).click()
    await page.locator('.wica-toast').waitFor()
    await held(page)
    expect(await focused(page)).toBe('H1 Home')
    await context.close()
  })

  test('goes back to the menu that opened a window, once the window closes', async () => {
    const { context, page } = await open(1280)
    await page.goto(`${wica.url}/settings/connectors`)
    const menu = page.getByRole('main').locator('.wic-pop-anchor > :first-child').first()
    await menu.click()
    const name = await menu.getAttribute('aria-label')
    await page.locator('.wic-pop button').last().click()
    await page.locator('dialog[open]').waitFor()
    await page.keyboard.press('Escape')
    await page.locator('dialog[open]').waitFor({ state: 'detached' })
    await held(page)
    expect(await focused(page)).toBe(`BUTTON ${name}`)
    await context.close()
  })
})

describe('a form sent empty', () => {
  test('says under the field what is missing, and puts the cursor there', async () => {
    const { context, page } = await open(1280, `${accounts.url}/sign-in`)
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    const email = page.getByRole('textbox', { name: 'Email' })
    expect(await email.getAttribute('aria-invalid')).toBe('true')
    expect(await email.evaluate((field) => field === document.activeElement)).toBe(true)
    await context.close()
  })
})

const isFocused = (element: Element) => document.activeElement === element

const answers = (page: Page, line: string) =>
  page.getByRole('radiogroup', { name: line, exact: true })

const chosen = async (page: Page, line: string) =>
  (await answers(page, line).getByRole('radio', { checked: true }).textContent())?.replace('■ ', '')

describe('the permissions', () => {
  test('take one press each, say what above gives, and warn of YOLO once', async () => {
    const { context, page } = await open(1280)
    await page.goto(`${wica.url}/settings/permissions`)
    const everything = answers(page, 'Everything')
    await everything.waitFor()
    expect(await chosen(page, 'Notion')).toBe('As above: Ask, by default')
    await answers(page, 'Notion').getByRole('radio', { name: 'No', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null)
    expect(await chosen(page, 'Notion')).toBe('No')

    // The first YOLO asks once, and nothing changes until the person says yes.
    await everything.getByRole('radio', { name: 'YOLO', exact: true }).click()
    const warning = page.getByRole('dialog')
    await warning.getByText('nobody asks you first', { exact: false }).waitFor()
    await warning.getByRole('button', { name: 'Cancel' }).click()
    expect(await chosen(page, 'Everything')).toStartWith('As above')
    await everything.getByRole('radio', { name: 'YOLO', exact: true }).click()
    await warning.getByRole('button', { name: 'Turn YOLO on' }).click()
    await warning.waitFor({ state: 'detached' })
    expect(await chosen(page, 'Everything')).toBe('YOLO')
    // The precise answer keeps holding until the person removes it, in one press.
    await page.getByText('One answer below is stricter than YOLO', { exact: false }).waitFor()
    expect(await chosen(page, 'Notion')).toBe('No')
    await page.getByRole('button', { name: 'Remove that answer' }).click()
    await page
      .getByText('One answer below is stricter than YOLO', { exact: false })
      .waitFor({ state: 'detached' })
    expect(await chosen(page, 'Notion')).toBe('As above: YOLO, from “Everything”')
    await answers(page, 'Notion').getByRole('radio', { name: 'No', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null)
    // What it would follow is said.
    await answers(page, 'Notion')
      .getByRole('radio', { name: 'As above: YOLO, from “Everything”' })
      .click()
    await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null)
    expect(await chosen(page, 'Notion')).toBe('As above: YOLO, from “Everything”')

    // By keyboard, one Tab for each line: the arrows go through its answers and Space gives one.
    const notion = answers(page, 'Notion')
    await notion.getByRole('radio', { checked: true }).focus()
    await page.keyboard.press('Tab')
    expect(await notion.evaluate((line) => line.contains(document.activeElement))).toBe(false)
    await page.keyboard.press('Shift+Tab')
    expect(await notion.getByRole('radio', { checked: true }).evaluate(isFocused)).toBe(true)
    await page.keyboard.press('ArrowRight')
    expect(await notion.getByRole('radio', { name: 'No', exact: true }).evaluate(isFocused)).toBe(
      true,
    )
    expect(await chosen(page, 'Notion')).toStartWith('As above')
    await page.keyboard.press('Space')
    await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null)
    expect(await chosen(page, 'Notion')).toBe('No')

    // What erases for ever is not offered to YOLO.
    await page.getByRole('button', { name: 'What they do in Wica, one by one' }).click()
    await page.getByRole('textbox', { name: 'Find an action' }).fill('erasing a conversation')
    await page.getByText('It erases for ever, so it always asks you.').first().waitFor()

    // The second YOLO asks nothing.
    await everything.getByRole('radio', { name: 'Ask', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null)
    await everything.getByRole('radio', { name: 'YOLO', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('[aria-busy="true"]') === null)
    expect(await chosen(page, 'Everything')).toBe('YOLO')
    await everything.getByRole('radio', { name: /^As above/u }).click()
    await context.close()
  })
})

describe('a tablet', () => {
  test('folds the rooms into a narrow column, and each still opens in one click', async () => {
    const { context, page } = await open(768)
    // Another page shows until Wica knows who is there: the column is measured beside the rooms.
    await page
      .locator('.wica-side')
      .getByRole('link', { name: /^Garden/ })
      .waitFor()
    const main = (await page.getByRole('main').boundingBox())!
    expect(main.width).toBeGreaterThanOrEqual(580)
    await page
      .locator('.wica-side')
      .getByRole('link', { name: /^Garden/ })
      .click()
    await page.getByRole('heading', { level: 1, name: 'Garden' }).waitFor()
    await context.close()
  })
})
