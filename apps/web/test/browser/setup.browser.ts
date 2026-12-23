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

  test("the house crab welcomes the person, and the person's own model opens the conversation once it is connected", async () => {
    await card('Welcome to Wica').waitFor()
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
    await card(PRETEND_REPLY.slice(0, 40)).waitFor()
    expect(await page.getByRole('dialog').count()).toBe(0)
    await provider.getByText('OpenRouter is connected').waitFor()
    await provider.close()
    expect(await page.getByRole('group', { name: 'OpenRouter' }).count()).toBe(0)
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
})
