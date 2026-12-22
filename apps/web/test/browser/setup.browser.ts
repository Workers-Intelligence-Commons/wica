// Setup in a real browser, on a phone and on a wide screen: connecting a model opens the provider's
// page in another tab, and once the connection is done the person is back in setup, on the next
// step, without doing anything; and setup's bottom bar stays at the bottom of the screen whatever
// the page's length. The provider is a pretend OpenRouter (test/e2e/wica.ts): its sign-in page is
// answered here, so no provider is reached.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { PRETEND_OPENROUTER_CODE, startDemoWica } from '../e2e/wica.ts'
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

  const step = (n: number) => page.locator('.wica-setup-tape').filter({ hasText: `Step ${n} of 3` })

  test('a model connected on its provider page brings the person back to setup, on the next step', async () => {
    await step(1).waitFor()
    // OpenRouter is not among the cards: it is in the list of every provider.
    await page.getByRole('button', { name: 'See them all' }).click()
    await page
      .locator('[data-named="openrouter"]')
      .getByRole('button', { name: 'Sign in with OpenRouter' })
      .click()
    const opened = context.waitForEvent('page')
    await page.getByRole('link', { name: "Open OpenRouter's page" }).click()
    const provider = await opened
    // The person did nothing more: the tab they first used goes on to the tools,
    await step(2).waitFor()
    expect(await page.getByRole('dialog').count()).toBe(0)
    // and the tab of the provider's answer offers one button, which closes it, not one that opens
    // Wica again on its first step.
    await provider.getByText('OpenRouter is connected').waitFor()
    expect(await provider.getByRole('link', { name: 'Go to Wica' }).count()).toBe(0)
    expect(await provider.getByRole('button').allTextContents()).toEqual(['Close this tab'])
    await Promise.all([
      provider.waitForEvent('close'),
      provider.getByRole('button', { name: 'Close this tab' }).click(),
    ])
    // Setup stayed where it was.
    await step(2).waitFor()
  })

  test('keeps its bottom bar at the bottom of the screen, and clear of the last paper, as the person scrolls', async () => {
    const fresh = await context.newPage()
    await fresh.goto(wica.interface)
    await fresh.locator('.wica-setup-tape').waitFor()
    const height = await fresh.evaluate(() => innerHeight)
    const foot = fresh.locator('.wica-setup-foot')
    const bottom = async () => {
      const box = await foot.boundingBox()
      return (box?.y ?? 0) + (box?.height ?? 0)
    }
    expect(await bottom()).toBeCloseTo(height, 0)
    // The papers are more than the screen shows, so that scrolling means something.
    await fresh.mouse.move(width / 2, height / 3)
    for (const wheel of [150, 250, 5000]) {
      await fresh.mouse.wheel(0, wheel)
      await fresh.waitForTimeout(150)
      expect(await bottom()).toBeCloseTo(height, 0)
    }
    // At the end of the page, the last paper ends above the bar, not under it.
    const last = fresh.locator('.wica-setup-choices > *').last()
    const [end, top] = [(await last.boundingBox())!, (await foot.boundingBox())!]
    expect(end.y + end.height).toBeLessThanOrEqual(top.y)
    expect(await fresh.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    )
    await fresh.close()
  })
})
