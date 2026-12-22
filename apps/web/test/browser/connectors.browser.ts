// The catalog of Connectors in a real browser, on a phone and on a wide screen (ADR 0062, 0064): the
// Google Workspace suite and the services added to the catalog show where the server's settings
// hold the clients they need, a service whose client is missing does not show at all, and nothing
// says "Coming soon". The demonstration Wica (test/e2e/wica.ts) holds pretend clients and reaches
// no vendor.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
const dist = fileURLToPath(new URL('../../dist/index.html', import.meta.url))
/** Where to keep a picture of each step, to look at them; none when absent. */
const pictures = process.env['WICA_PICTURES']

const CLIENTS = {
  WICA_CONNECTOR_GOOGLE_CLIENT_ID: 'pretend-google-id',
  WICA_CONNECTOR_GOOGLE_CLIENT_SECRET: 'pretend-google-secret',
  WICA_CONNECTOR_ASANA_CLIENT_ID: 'pretend-asana-id',
  WICA_CONNECTOR_ASANA_CLIENT_SECRET: 'pretend-asana-secret',
}
/** The services added to the catalog that need no client of this server. */
const ADDED = [
  'Context7',
  'Sentry',
  'Atlassian',
  'Supabase',
  'GitLab',
  'Cloudflare',
  'Stripe',
  'Hugging Face',
  'Postman',
]
const GOOGLE = [
  'Gmail',
  'Google Calendar',
  'Google Drive',
  'Google Docs',
  'Google Sheets',
  'Google Slides',
  'Google Chat',
  'Google Tasks',
  'Google People',
]

let browser: Browser
let home = ''

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('No web build: run `bun run build` in apps/web first.')
  home = await mkdtemp(join(tmpdir(), 'wica-connectors-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home) await rm(home, { recursive: true, force: true })
})

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

describe.each([360, 1440])('at %ipx', (width) => {
  const open = async (settings: Record<string, string>) => {
    const wica = await startDemoWica('single-person', 0, { connectorSettings: settings })
    const phone = width < 768
    const context: BrowserContext = await browser.newContext({
      viewport: { width, height: 860 },
      colorScheme: 'light',
      reducedMotion: 'reduce',
      ...(phone ? { hasTouch: true, isMobile: true } : {}),
    })
    context.setDefaultTimeout(STEP_MS)
    await context.addInitScript(installRules)
    const page = await context.newPage()
    await page.goto(wica.launch)
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
    await page.evaluate(() =>
      fetch('/api/me/setup', {
        method: 'POST',
        body: '{}',
        headers: { 'content-type': 'application/json' },
      }),
    )
    await page.goto(`${wica.interface}/settings/connectors`)
    await page.getByRole('heading', { name: 'Add a service' }).waitFor()
    return { wica, context, page }
  }
  const picture = async (page: Page, name: string) => {
    if (pictures)
      await page.screenshot({
        path: join(pictures, `connectors-${width}-${name}.png`),
        fullPage: true,
      })
  }

  test('shows the suite and the added services where the settings hold the clients', async () => {
    const { wica, context, page } = await open(CLIENTS)
    try {
      const services = page.locator('.wica-service')
      await services.first().waitFor()
      const names = await services.locator('.wica-service-words > :first-child').allTextContents()
      // The suite comes first, then the catalog in its order.
      expect(names[0]).toBe('Google Workspace')
      for (const name of [...GOOGLE, ...ADDED, 'Asana']) expect(names).toContain(name)
      // Slack and Figma wait for a vendor that opens its server to a registered client.
      for (const name of ['Slack', 'Figma']) expect(names).not.toContain(name)
      const suite = services.filter({ hasText: 'Google Workspace' })
      await suite.getByRole('button', { name: 'Connect all', exact: true }).scrollIntoViewIfNeeded()
      expect(
        await suite.getByRole('button', { name: 'Connect all', exact: true }).isVisible(),
      ).toBe(true)
      expect(await page.getByText('Coming soon', { exact: false }).count()).toBe(0)
      await picture(page, 'with-clients')
      expect(await sideways(page)).toBeLessThanOrEqual(0)
      expect(await page.evaluate(() => globalThis.wicaRules.cut())).toEqual([])
      expect(await page.evaluate(() => globalThis.wicaRules.reachable())).toEqual([])
      // Every button of the list can be pressed where it stands, and is big enough to press.
      const boxes = await services.getByRole('button').evaluateAll((buttons) =>
        buttons.map((b) => {
          const box = b.getBoundingClientRect()
          return [b.textContent, box.width, box.height] as const
        }),
      )
      for (const [name, w, h] of boxes) {
        expect(w, `${name} is wide enough`).toBeGreaterThanOrEqual(44)
        expect(h, `${name} is tall enough`).toBeGreaterThanOrEqual(44)
      }
    } finally {
      await context.close()
      await wica.stop()
    }
  })

  test('shows no suite and no service that needs a client this server lacks', async () => {
    const { wica, context, page } = await open({})
    try {
      const services = page.locator('.wica-service')
      await services.first().waitFor()
      const names = await services.locator('.wica-service-words > :first-child').allTextContents()
      for (const name of ADDED) expect(names).toContain(name)
      for (const name of ['Google Workspace', ...GOOGLE, 'Asana'])
        expect(names, `${name} needs a client`).not.toContain(name)
      // GitHub also takes a key, so it shows.
      expect(names).toContain('GitHub')
      expect(await page.getByText('Coming soon', { exact: false }).count()).toBe(0)
      await picture(page, 'without-clients')
      expect(await sideways(page)).toBeLessThanOrEqual(0)
    } finally {
      await context.close()
      await wica.stop()
    }
  })
})
