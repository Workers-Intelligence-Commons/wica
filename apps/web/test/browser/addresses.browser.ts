// The interface's addresses and the browser tab's title in a real browser (ADR 0041), with the
// interface at the root of its origin, as on every Wica but the official instance, and under
// `/space`, as on the official instance: every page shows at its address and again after a reload,
// the earlier addresses lead to the new ones, links stay under the base path, and the tab names the
// page, follows a rename and counts what waits.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests
//
// It builds the interface under `/space` into `dist-space/` itself. The Chromium is the one
// `WICA_CHROMIUM` names, else one found on the PATH (see check.ts).

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Browser, chromium, type Page } from 'playwright-core'
import { out } from '../../scripts/out.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'

setDefaultTimeout(30_000)
const STEP_MS = 5_000

const web = fileURLToPath(new URL('../..', import.meta.url))
/** The one person of a Wica that runs for a single person, who owns its rooms. */
const OWNER = 'local'

const shapes = [
  { name: 'at the root', base: '', folder: out() },
  { name: 'under /space', base: '/space', folder: join(web, 'dist-space') },
] as const

let browser: Browser
let home = ''

beforeAll(async () => {
  if (!existsSync(out('index.html')))
    throw new Error('No web build: run `bun run build` in apps/web first.')
  const built = Bun.spawnSync(['bun', 'scripts/build.ts'], {
    cwd: web,
    env: { ...process.env, WICA_BASE_PATH: '/space', WICA_WEB_OUT: 'dist-space' },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (built.exitCode !== 0) {
    process.stderr.write(built.stderr)
    throw new Error('The web export under /space failed to build.')
  }
  home = await mkdtemp(join(tmpdir(), 'wica-addresses-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
}, 300_000)

afterAll(async () => {
  await browser?.close()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

/** Calls Wica's API from the page, with its session. */
const api = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, p, b]) => {
      const answer = await fetch(p as string, {
        method: m as string,
        headers: { 'content-type': 'application/json' },
        ...(b === undefined ? {} : { body: JSON.stringify(b) }),
      })
      const text = await answer.text()
      return { status: answer.status, body: text === '' ? null : JSON.parse(text) }
    },
    [method, path, body] as const,
  )

/** Waits until the tab's title is `title`. */
const titled = (page: Page, title: string) =>
  page.waitForFunction((wanted) => document.title === wanted, title, { timeout: STEP_MS })

for (const shape of shapes)
  describe(`the addresses ${shape.name}`, () => {
    let wica: Awaited<ReturnType<typeof startDemoWica>>
    let page: Page
    const ids: Record<string, string> = {}
    const at = (path: string) => `${wica.url}${shape.base}${path}`

    beforeAll(async () => {
      wica = await startDemoWica('single-person', 0, {
        web: { folder: shape.folder, base: shape.base },
      })
      const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
      context.setDefaultTimeout(STEP_MS)
      page = await context.newPage()
      await page.goto(wica.launch)
      await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
      ids.Papers = (await api(page, 'POST', '/api/agents', { name: 'Papers' })).body.id
      ids.seeds = (await api(page, 'POST', '/api/conversations', { title: 'Seeds' })).body.id
    }, 60_000)

    afterAll(async () => {
      await page?.context().close()
      await wica?.stop()
    })

    test('every page shows at its address, and again after a reload', async () => {
      const pages: [string, string][] = [
        ['/', 'Hall · Wica'],
        [`/${OWNER}/${ids.Papers}`, 'Papers · Wica'],
        [`/${OWNER}/c/${ids.seeds}`, 'Seeds · Wica'],
        [`/${OWNER}/new`, 'New quick question · Wica'],
        ['/settings', 'Settings · Wica'],
        ['/settings/models', 'Settings · Wica'],
        ['/trash', 'Trash · Wica'],
        ['/pair?code=ABCD-1234', 'Pair a machine · Wica'],
        ['/sign-in/code?code=wica_code', 'Sign in · Wica'],
        ['/no/such/page/here', 'No such page · Wica'],
      ]
      for (const [path, title] of pages) {
        await page.goto(at(path))
        await titled(page, title)
        await page.reload()
        await titled(page, title)
        const shown = new URL(page.url())
        expect(`${shown.pathname}${shown.search}`).toBe(`${shape.base}${path}`)
      }
    })

    test('the earlier addresses lead to the new ones', async () => {
      for (const [earlier, now] of [
        [`/a/${ids.Papers}`, `/${OWNER}/${ids.Papers}`],
        [`/c/${ids.seeds}`, `/${OWNER}/c/${ids.seeds}`],
        ['/new', `/${OWNER}/new`],
      ] as const) {
        await page.goto(at(earlier))
        await page.waitForURL(at(now))
      }
    })

    test('links lead to the pages under the base path, and the icons are found there', async () => {
      await page.goto(at('/'))
      const door = page.locator(`a[href="${shape.base}/${OWNER}/${ids.Papers}"]`).first()
      await door.click()
      await page.waitForURL(at(`/${OWNER}/${ids.Papers}`))
      await page.getByRole('heading', { level: 1, name: 'Papers' }).waitFor()
      for (const icon of await page
        .locator('link[rel~="icon"]')
        .evaluateAll((links) => links.map((l) => l.getAttribute('href') ?? ''))) {
        expect(icon.startsWith(`${shape.base}/`)).toBe(true)
        expect((await fetch(`${wica.url}${icon}`)).status).toBe(200)
      }
    })

    test('the rules of each level and what a Wicamarade may use show under the base path (ADR 0040)', async () => {
      // The one person of a local Wica administers it, so they set the rules of this Wica too.
      for (const [path, says] of [
        ['/settings/tool-approvals', 'A rule answers in your place.'],
        ['/settings/wica/tool-approvals', 'Rules for every tool call on this Wica.'],
      ] as const) {
        await page.goto(at(path))
        await page.getByText(says).waitFor()
        expect(new URL(page.url()).pathname).toBe(`${shape.base}${path}`)
      }
      await page.goto(at(`/${OWNER}/${ids.Papers}`))
      const name = (await api(page, 'GET', `/api/agents/${ids.Papers}`)).body.name as string
      await page.getByRole('button', { name: `Actions for ${name}` }).click()
      await page.getByRole('button', { name: 'Its settings' }).click()
      // Its settings open on it, with nothing more to press.
      await page.getByRole('region', { name: 'What it may use' }).waitFor()
      await page.getByRole('button', { name: `Rules of ${name}` }).click()
      await page.getByText(`Rules for this Wicamarade alone.`).waitFor()
      expect(new URL(page.url()).pathname).toBe(`${shape.base}/settings/wicamarades`)
    })

    test('the tab follows a rename, and counts what waits', async () => {
      await page.goto(at(`/${OWNER}/${ids.Papers}`))
      await titled(page, 'Papers · Wica')
      await api(page, 'PATCH', `/api/agents/${ids.Papers}`, { name: 'Letters' })
      await titled(page, 'Letters · Wica')
      // The demonstration model asks the person a question when the message says "ask".
      await api(page, 'POST', `/api/conversations/${ids.Papers}/messages`, {
        parts: [{ type: 'text', text: 'ask me' }],
      })
      await titled(page, '(1) Letters · Wica')
      await page.goto(at('/'))
      await titled(page, '(1) Hall · Wica')
    })
  })
