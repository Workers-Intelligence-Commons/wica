// The person's own account on the official instance (ADR 0015, 0078), in a real browser: they accept
// the association's text before going on, find it among their data after, and are offered nowhere to
// give a conversation to the commons.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, chromium } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press } from './ready.ts'

setDefaultTimeout(60_000)

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''

beforeAll(async () => {
  wica = await startDemoWica('official', 0)
  home = await mkdtemp(join(tmpdir(), 'wica-account-browser-'))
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

test('a text of the association is accepted once, then shows among the data of the account', async () => {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  context.setDefaultTimeout(15_000)
  const page = await context.newPage()
  await page.goto(wica.launch)
  await press(page.getByRole('button', { name: 'I accept' }))
  await page.getByRole('button', { name: 'I accept' }).waitFor({ state: 'detached' })
  await press(page.getByText('Skip setup'))
  await page.getByText('Skip setup').waitFor({ state: 'detached' })

  await page.goto(`${wica.url}/settings/data`)
  await page.getByRole('heading', { name: 'Texts you accepted' }).waitFor()
  await page.getByText('Version 1', { exact: true }).waitFor()
  expect(await page.getByRole('button', { name: 'I accept' }).count()).toBe(0)
  await page.locator('a[href^="/settings/"]').first().waitFor()
  expect(await page.getByText(/commons/iu).count()).toBe(0)
  await context.close()
})
