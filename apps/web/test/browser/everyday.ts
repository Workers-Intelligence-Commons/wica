// What the browser tests of the everyday subjects share: a demonstration Wica, a browser that makes
// no sound and writes nothing in the person's home, and a page at a width and in a theme, whose
// errors and broken rules fail the test.

import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { expect } from 'bun:test'
import { type BrowserContext, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'

const STEP_MS = 15_000
const pictures = process.env['WICA_PICTURES']

export type Size = { readonly width: number; readonly dark: boolean }
export const SIZES: readonly Size[] = [
  { width: 360, dark: false },
  { width: 1280, dark: true },
  { width: 360, dark: true },
  { width: 1280, dark: false },
]
export const sizeWords = ({ width, dark }: Size) => `at ${width} px${dark ? ', dark' : ''}`

export async function everyday(name: string, options: Parameters<typeof startDemoWica>[2] = {}) {
  const wica = await startDemoWica('single-person', 0, { delayMs: 5, ...options })
  const home = await mkdtemp(join(tmpdir(), `wica-${name}-browser-`))
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ['--mute-audio'],
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: home,
      XDG_CACHE_HOME: home,
      DBUS_SESSION_BUS_ADDRESS: 'disabled:',
    },
  })
  const errors: string[] = []

  return {
    wica,
    async open(
      { width, dark }: Size,
      more: Parameters<typeof browser.newContext>[0] = {},
    ): Promise<{ readonly context: BrowserContext; readonly page: Page }> {
      const phone = width < 768
      const context = await browser.newContext({
        viewport: { width, height: phone ? 740 : 900 },
        colorScheme: dark ? 'dark' : 'light',
        ...(phone ? { hasTouch: true, isMobile: true } : {}),
        ...more,
      })
      context.setDefaultTimeout(STEP_MS)
      await context.addInitScript(installRules)
      await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
      const page = await context.newPage()
      page.on('pageerror', (error) => errors.push(error.message))
      await page.goto(wica.launch)
      await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
      await api(page, 'POST', '/api/me/setup', {})
      return { context, page }
    },
    async stop() {
      await browser.close()
      await wica.stop()
      await rm(home, { recursive: true, force: true })
      expect(errors).toEqual([])
    },
    /** The rules of the interface that the page breaks now, and a picture of it when asked. */
    async problems(page: Page, { width, dark }: Size, state: string): Promise<readonly string[]> {
      // A window that still turns as it opens makes every box a little larger than it will be.
      await page.waitForFunction(() =>
        [...document.querySelectorAll('dialog[open]')].every(
          (it) => getComputedStyle(it).transform === 'none',
        ),
      )
      if (pictures)
        await page.screenshot({
          path: join(pictures, `${name}-${state}-${width}${dark ? '-dark' : ''}.png`),
        })
      return page.evaluate(() => [
        ...globalThis.wicMeasures.sideways(),
        ...globalThis.wicMeasures.targets(),
        ...globalThis.wicMeasures.contrast(),
        ...globalThis.wicaRules.cut(),
        ...globalThis.wicaRules.silent(),
      ])
    },
  }
}

/** What a route of Wica answers the page. */
export const api = <A = { readonly id: string }>(
  page: Page,
  method: string,
  path: string,
  body?: unknown,
) =>
  page.evaluate(
    async ([m, p, b]) => {
      const answer = await fetch(p as string, {
        method: m as string,
        headers: { 'content-type': 'application/json' },
        ...(b === undefined ? {} : { body: JSON.stringify(b) }),
      })
      const text = await answer.text()
      if (!answer.ok) throw new Error(`${m} ${p} answered ${answer.status}: ${text}`)
      return text === '' ? null : JSON.parse(text)
    },
    [method, path, body] as const,
  ) as Promise<A>

/** Goes to the field of a quick question: on Home, or behind its button in the list of a phone. */
export async function asksFromHome(page: Page, home: string, { width }: Size) {
  await page.goto(`${home}/`)
  if (width < 768) await page.getByText('Quick question', { exact: true }).click()
  await page.locator('.wic-composer-field').first().waitFor()
}

/** Writes in a room through the API, and waits for its answer. */
export async function tells(page: Page, room: string, text: string) {
  const place = `/api/conversations/${room}`
  await api(page, 'POST', `${place}/messages`, { parts: [{ type: 'text', text }] })
  const until = Date.now() + STEP_MS
  while (Date.now() < until) {
    // Counted in the conversation the message is in, which it may have begun.
    const { items } = await api<{ items: readonly { readonly kind: string }[] }>(
      page,
      'GET',
      `${place}/messages`,
    )
    const at = items.findLastIndex(
      (item) => item.kind === 'message' && JSON.stringify(item).includes(JSON.stringify(text)),
    )
    if (at !== -1) {
      const { status } = await api<{ status: string }>(page, 'GET', `${place}/answer?after=${at}`)
      if (status !== 'working') return
    }
    await Bun.sleep(30)
  }
  throw new Error(`nothing answered "${text}"`)
}
