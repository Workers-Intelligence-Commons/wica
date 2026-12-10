// The interface served from one origin and the server from another, as on the official instance,
// where wica.app serves the interface under /space and api.wica.app the server (ADR 0042): the page
// names the server it calls, signs in at it, and writes and reads with the person's cookie, which
// the server accepts from that page alone.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests
//
// It builds the interface under `/space` into `dist-elsewhere/` itself, naming a server that it then
// starts on that address. The Chromium is the one `WICA_CHROMIUM` names, else one found on the PATH
// (see check.ts).

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type Browser, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'

setDefaultTimeout(30_000)
const STEP_MS = 15_000

const web = fileURLToPath(new URL('../..', import.meta.url))
const folder = join(web, 'dist-elsewhere')

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''
let page: Page
/** What the browser refused to load or run, from the build's Content-Security-Policy (ADR 0042). */
const refused: string[] = []

/** An address nothing listens on yet, for the server whose address the build names. */
function freePort(): number {
  const probe = Bun.serve({ port: 0, hostname: '127.0.0.1', fetch: () => new Response(null) })
  const address = probe.port
  probe.stop(true)
  if (address === undefined) throw new Error('no port was free')
  return address
}

beforeAll(async () => {
  const port = freePort()
  const built = Bun.spawnSync(['bun', 'scripts/build.ts'], {
    cwd: web,
    env: {
      ...process.env,
      WICA_BASE_PATH: '/space',
      WICA_SERVER_URL: `http://127.0.0.1:${port}`,
      WICA_WEB_OUT: 'dist-elsewhere',
    },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  if (built.exitCode !== 0) {
    process.stderr.write(built.stderr)
    throw new Error('The web export for a server at another origin failed to build.')
  }
  wica = await startDemoWica('single-person', port, {
    web: { folder, base: '/space', elsewhere: true },
  })
  home = await mkdtemp(join(tmpdir(), 'wica-two-origins-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  context.setDefaultTimeout(STEP_MS)
  page = await context.newPage()
  page.on('console', (message) => {
    if (/content.security.policy|refused to/iu.test(message.text())) refused.push(message.text())
  })
}, 300_000)

afterAll(async () => {
  await page?.context().close()
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

test('the page comes from the interface, names the server it calls, and carries its policy', async () => {
  await page.goto(wica.launch)
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  expect(new URL(page.url()).origin).toBe(new URL(wica.interface).origin)
  expect(new URL(wica.interface).origin).not.toBe(wica.url)
  expect(await page.locator('meta[name="wica-server"]').getAttribute('content')).toBe(wica.url)
  const page1 = await page.goto(wica.interface)
  const policy = page1?.headers()['content-security-policy'] ?? ''
  expect(policy).toContain("default-src 'self'")
  expect(policy).toContain(wica.url.replace(/^http/u, 'ws'))
})

test('the person writes and reads across the two origins, with their cookie', async () => {
  // A write the page makes to the server's own origin, as the interface does, with the session's
  // cookie: the server answers that page, and no other.
  const made = await page.evaluate(async (server) => {
    const answer = await fetch(`${server}/api/agents`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name: 'Elsewhere' }),
    })
    return { status: answer.status, body: (await answer.json()) as { id?: string } }
  }, wica.url)
  expect(made.status).toBe(201)
  if (made.body.id === undefined) throw new Error('the agent was not made')

  // The interface itself calls the server for the room, sends through it, and the stream brings
  // the demonstration model's answer back.
  await page.goto(`${wica.interface}/a/${made.body.id}`)
  await page.waitForURL((url) => !url.pathname.endsWith('/a'))
  const log = page.getByRole('log', { name: 'Conversation' })
  await page.getByRole('textbox', { name: 'Message' }).fill('Hello from the other origin')
  await page.keyboard.press('Enter')
  await log.getByText('You said: Hello from the other origin').waitFor()
  // The policy the build carries allows everything the page did.
  expect(refused).toEqual([])
})
