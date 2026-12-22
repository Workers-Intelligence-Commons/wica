// A reply the person stops, in a real browser (ADR 0060): it stays in the conversation, says that
// it was stopped, and shows the same after a reload, on a phone and on a desktop. The demonstration
// model writes slowly here, so that the reply is still being written when Stop is pressed.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, chromium } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''

beforeAll(async () => {
  wica = await startDemoWica('single-person', 0, { delayMs: 200 })
  home = await mkdtemp(join(tmpdir(), 'wica-stopped-browser-'))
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

describe('a reply the person stopped', () => {
  for (const width of [360, 1440] as const)
    test(`shows as stopped at ${width} pixels and stays after a reload`, async () => {
      const phone = width < 768
      const context = await browser.newContext({
        viewport: { width, height: phone ? 740 : 900 },
        ...(phone ? { hasTouch: true, isMobile: true } : {}),
      })
      context.setDefaultTimeout(15_000)
      await context.addInitScript(installRules)
      await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
      const page = await context.newPage()
      await page.goto(wica.launch)
      await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
      const name = `Marks${width}`
      const id = await page.evaluate(async (named) => {
        const answer = await fetch('/api/agents', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ name: named }),
        })
        return ((await answer.json()) as { id: string }).id
      }, name)
      await page.goto(`${wica.url}/a/${id}`)

      await page.getByRole('textbox', { name: 'Message' }).fill('Tell me about the tides')
      await page.keyboard.press('Enter')
      // The reply is being written: some of it is on the page, and not all.
      await page.locator('.wic-message-assistant', { hasText: 'You said' }).waitFor()
      await page.getByRole('button', { name: `Stop ${name}` }).click()

      const stopped = page.locator('[data-stopped="reply"]')
      await stopped.waitFor()
      expect(await stopped.textContent()).toBe('Stopped by you.')
      const written = await page.locator('.wic-message-assistant').last().textContent()
      expect(written).toContain('You said')
      expect(written).not.toContain('so the page shows the text as it arrives')
      // Said as a stop, never as a failure, and it ended the work.
      expect(await page.getByText('Could not go on').count()).toBe(0)
      expect(await page.getByRole('button', { name: `Stop ${name}` }).count()).toBe(0)

      await page.reload()
      await page.locator('[data-stopped="reply"]').waitFor()
      expect(await page.locator('[data-stopped="reply"]').textContent()).toBe('Stopped by you.')
      expect(await page.locator('.wic-message-assistant').last().textContent()).toBe(written)
      const problems = await page.evaluate(() => [
        ...globalThis.wicMeasures.sideways(),
        ...globalThis.wicMeasures.targets(),
        ...globalThis.wicMeasures.contrast(),
      ])
      expect(problems).toEqual([])
      await context.close()
    })
})
