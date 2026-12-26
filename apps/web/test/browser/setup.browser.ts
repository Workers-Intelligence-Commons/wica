// Setup in a real browser, on a phone and on a wide screen: the house crab welcomes the person with
// the providers under its card and no composer; connecting one opens the provider's page in
// another tab, and once the connection is done the crab asks about the person's days in the same
// conversation, without the person doing anything; the person's own model then answers there,
// and finishing setup leads home. The provider is a pretend OpenRouter (test/e2e/wica.ts): its
// sign-in page is answered here, and its model always says the same words, so no provider is
// reached.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { PRETEND_OPENROUTER_CODE, PRETEND_REPLY, startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press, ready } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
const dist = fileURLToPath(new URL('../../dist/index.html', import.meta.url))

let browser: Browser
let home = ''

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('No web build: run `bun run build` in apps/web first.')
  home = await mkdtemp(join(tmpdir(), 'wica-setup-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home) await rm(home, { recursive: true, force: true })
})

describe.each([360, 1440])('at %ipx', (width) => {
  let wica: Awaited<ReturnType<typeof startDemoWica>>
  let context: BrowserContext
  let page: Page

  beforeAll(async () => {
    wica = await startDemoWica('single-person')
    const phone = width < 768
    context = await browser.newContext({
      viewport: { width, height: 700 },
      colorScheme: 'light',
      reducedMotion: 'reduce',
      ...(phone ? { hasTouch: true, isMobile: true } : {}),
    })
    context.setDefaultTimeout(STEP_MS)
    await context.addInitScript(installRules)
    // OpenRouter's page, where the person agrees: it sends the browser straight back to Wica.
    await context.route('https://openrouter.ai/auth*', (route) => {
      const asked = new URL(route.request().url())
      const back = new URL(asked.searchParams.get('callback_url') ?? '')
      back.searchParams.set('code', PRETEND_OPENROUTER_CODE)
      back.searchParams.set('state', asked.searchParams.get('state') ?? '')
      return route.fulfill({ status: 302, headers: { location: back.href } })
    })
    page = await context.newPage()
    await page.goto(wica.launch)
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  })
  afterAll(async () => {
    await context?.close()
    await wica?.stop()
  })

  const card = (words: string) => page.locator('.wica-house-turn').filter({ hasText: words })

  test('the house crab welcomes the person, then asks their language once a model of theirs is connected', async () => {
    await card('Welcome to Wica').waitFor()
    // Its words lead: the providers under them, taller than the screen, do not push them out of it.
    expect((await card('Welcome to Wica').boundingBox())!.y).toBeGreaterThanOrEqual(0)
    // Nobody can answer yet: the providers stand where the composer would.
    expect(await page.getByRole('textbox').count()).toBe(0)
    await page
      .getByRole('group', { name: 'OpenRouter' })
      .getByRole('button', { name: 'Sign in with OpenRouter' })
      .click()
    const opened = context.waitForEvent('page')
    await page.getByRole('link', { name: "Open OpenRouter's page" }).click()
    const provider = await opened
    // The person did nothing more: the tab they first used goes on in the same conversation.
    const languages = page.getByRole('group', { name: 'Languages' })
    await languages.waitFor()
    await card('Which language').waitFor()
    expect(await page.getByRole('dialog').count()).toBe(0)
    await provider.getByText('OpenRouter is connected').waitFor()
    await provider.close()
    expect(await page.getByRole('group', { name: 'OpenRouter' }).count()).toBe(0)
    // One click answers, as a message of the person's, and the choice leaves with it.
    await languages.getByRole('button', { name: 'Français' }).click()
    await card(PRETEND_REPLY.slice(0, 40)).waitFor()
    await page.locator('.wic-message-user').filter({ hasText: 'Français' }).waitFor()
    expect(await languages.count()).toBe(0)
    // The welcome is still there, above what the model said.
    await card('Welcome to Wica').waitFor()
  })

  test("the person's own model answers in the conversation, which keeps the composer at the bottom", async () => {
    const field = page.getByRole('textbox')
    await field.fill('I work in a bakery, and on Sundays I do my paperwork.')
    await field.press('Enter')
    await card(PRETEND_REPLY.slice(0, 40)).nth(1).waitFor()
    const height = await page.evaluate(() => innerHeight)
    const box = (await field.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(height)
    expect(box.y).toBeGreaterThan(height / 2)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  })

  test('finishing setup leads home, and setup does not come back', async () => {
    await page.getByRole('button', { name: 'Finish setup' }).click()
    await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
    await page.reload()
    await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
    expect(await page.locator('.wica-setup').count()).toBe(0)
  })

  test('the conversation opens again from Settings, goes on there, and setup still does not come back', async () => {
    await page.goto(`${wica.url}/settings/wicamarades`)
    await page.getByRole('link', { name: 'Talk to the crab' }).click()
    await page.getByRole('heading', { level: 1, name: 'The house crab' }).waitFor()
    // At every width, the way back is whole on the screen.
    const back = (await page.getByRole('button', { name: 'Go back' }).boundingBox())!
    expect(back.x + back.width).toBeLessThanOrEqual(width)
    // What was said is still there, and the model answers more.
    await card('Welcome to Wica').waitFor()
    await page.getByText('on Sundays I do my paperwork').waitFor()
    const field = page.getByRole('textbox')
    await field.fill('I would like one more Wicamarade.')
    await field.press('Enter')
    await card(PRETEND_REPLY.slice(0, 40)).nth(2).waitFor()
    // The address holds it, and the way back leads where the person came from.
    await page.reload()
    await page.getByText('I would like one more Wicamarade.').waitFor()
    await page.getByRole('button', { name: 'Go back' }).click()
    await page.getByRole('link', { name: 'Talk to the crab' }).waitFor()
    // It is in no list and no search.
    await page.goto(wica.url)
    await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
    expect(await page.locator('.wica-setup').count()).toBe(0)
    expect(await page.getByText('Setting up Wica').count()).toBe(0)
    const found = await page.evaluate(async () => {
      const answer = await fetch('/api/conversations?q=paperwork')
      return answer.text()
    })
    expect(found).not.toContain('house-')
  })
})

describe('someone whose setup was skipped, or never due', () => {
  for (const first of ['skipped it', 'had a Wicamarade already'] as const)
    test(`opens the conversation from Settings, and setup does not take their next visit: ${first}`, async () => {
      const wica = await startDemoWica('single-person')
      const context = await browser.newContext({ viewport: { width: 1440, height: 700 } })
      context.setDefaultTimeout(STEP_MS)
      try {
        const page = await context.newPage()
        // A Wicamarade made before the first page keeps setup from showing at all.
        if (first === 'had a Wicamarade already') {
          await context.request.get(wica.launch)
          await context.request.post(`${wica.url}/api/agents`, {
            data: { name: 'Papers' },
            headers: { origin: wica.url },
          })
        }
        await page.goto(first === 'skipped it' ? wica.launch : wica.url)
        if (first === 'skipped it') await page.getByRole('button', { name: 'Skip setup' }).click()
        await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
        await page.goto(`${wica.url}/settings/wicamarades`)
        await page.getByRole('link', { name: 'Talk to the crab' }).click()
        await page.locator('.wica-house-turn').filter({ hasText: 'Welcome to Wica' }).waitFor()
        // Nobody can answer yet: the providers stand where the composer would.
        await page.getByRole('group', { name: 'OpenRouter' }).waitFor()
        await page.goto(wica.url)
        await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
        expect(await page.locator('.wica-setup').count()).toBe(0)
      } finally {
        await context.close()
        await wica.stop()
      }
    })
})

test('setup shows to a person who has no Wicamarade here, whatever this browser kept of another Wica', async () => {
  const wica = await startDemoWica('single-person')
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  context.setDefaultTimeout(STEP_MS)
  try {
    const before = await context.newPage()
    // As in a Wica set up before the house crab: a Wicamarade, and no conversation of setup.
    await before.route('**/api/setup/conversation', (route) => route.abort())
    await before.goto(wica.launch)
    await before.waitForURL((url) => !url.pathname.startsWith('/auth'))
    await before.getByText('Setting up Wica').waitFor()
    await before.evaluate(() =>
      fetch('/api/agents', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ name: 'Old one' }),
      }).then((made) => made.status),
    )
    await before.reload()
    await before.getByText('Old one').first().waitFor()
    await before.close()

    // The Wica now at this address answers that it has none, before its socket says so.
    const page = await context.newPage()
    await page.routeWebSocket(/./u, () => {})
    let refused = false
    await page.route('**/api/agents', async (route) => {
      if (refused) return route.fulfill({ json: { agents: [] } })
      refused = true
      return route.fulfill({ status: 503, json: { error: 'StorageUnavailable' } })
    })
    await page.goto(new URL('/', wica.launch).href)
    // A request that failed is asked again, rather than taken for an answer.
    await page.getByRole('button', { name: 'Try again' }).click()
    await page.getByText('Setting up Wica').waitFor()
  } finally {
    await context.close()
    await wica.stop()
  }
})

test('the person opens a folder and the terminal of the computer Wica runs on, and closes them', async () => {
  const wica = await startDemoWica('single-person')
  const context = await browser.newContext({ reducedMotion: 'reduce' })
  context.setDefaultTimeout(STEP_MS)
  try {
    const page = await context.newPage()
    await page.goto(wica.launch)
    await page.getByRole('button', { name: 'Skip setup' }).click()
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
    await page.goto(new URL('/settings/machines', wica.launch).href)
    await page.getByRole('textbox', { name: 'Folder' }).fill('/home/ada/projects')
    await page.getByRole('button', { name: 'Open this folder' }).click()
    await page.getByText('Read only').waitFor()
    const terminal = page.getByRole('switch', { name: 'Your Wicamarades can use the terminal' })
    // The terminal opens only once the person read what it gives.
    await terminal.click()
    await page.getByRole('button', { name: 'Cancel' }).click()
    expect(await terminal.isChecked()).toBe(false)
    await terminal.click()
    await press(page.getByRole('button', { name: 'Open it' }))
    await ready(page)
    await page.getByText('While the terminal is open').waitFor()
    await page.getByRole('button', { name: 'Close /home/ada/projects' }).click()
    await page.getByText('No folder is open yet.').waitFor()
    await terminal.click()
    await page.getByText('reach only the folders you open here').waitFor()
  } finally {
    await context.close()
    await wica.stop()
  }
})

test('the person makes a folder from the list, fills it at once, renames it and removes it', async () => {
  const wica = await startDemoWica('single-person')
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  })
  context.setDefaultTimeout(STEP_MS)
  try {
    await context.request.get(wica.launch)
    for (const name of ['Ledger', 'Tortue', 'Home life'])
      await context.request.post(`${wica.url}/api/agents`, {
        data: { name },
        headers: { origin: wica.url },
      })
    const page = await context.newPage()
    await page.goto(wica.url)
    const inFolder = (name: string) =>
      page.getByRole('list', { name, exact: true }).getByRole('listitem')
    await page.getByRole('button', { name: 'New folder' }).click()
    const folder = page.getByRole('dialog')
    await folder.getByRole('textbox', { name: 'Name' }).fill('Projects')
    await folder.getByRole('checkbox', { name: 'Ledger' }).check()
    await folder.getByRole('checkbox', { name: 'Tortue' }).check()
    await folder.getByRole('button', { name: 'Make the folder' }).click()
    await inFolder('Projects').nth(1).waitFor()
    expect(await inFolder('Projects').count()).toBe(2)
    // Renamed with one room fewer, the others follow the name.
    await page.getByRole('button', { name: 'Change the folder Projects' }).click()
    await folder.getByRole('textbox', { name: 'Name' }).fill('Code')
    await folder.getByRole('checkbox', { name: 'Tortue' }).uncheck()
    await folder.getByRole('button', { name: 'Save' }).click()
    await inFolder('Code').getByText('Ledger').waitFor()
    await page.getByRole('list', { name: 'Projects', exact: true }).waitFor({ state: 'detached' })
    expect(await inFolder('Code').count()).toBe(1)
    await page.getByRole('button', { name: 'Change the folder Code' }).click()
    await folder.getByRole('button', { name: 'Remove the folder' }).click()
    await page.getByRole('list', { name: 'Code', exact: true }).waitFor({ state: 'detached' })
    expect(await inFolder('Wicamarades').count()).toBe(3)
  } finally {
    await context.close()
    await wica.stop()
  }
})
