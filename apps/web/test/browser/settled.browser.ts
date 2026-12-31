// A measure waits for the page to be drawn, however slow the computer is.

import { afterAll, beforeAll, expect, setDefaultTimeout, test } from 'bun:test'
import { type Browser, chromium } from 'playwright-core'
import { findChromium } from './check.ts'
import { settled } from './settled.ts'

setDefaultTimeout(60_000)
let browser: Browser

beforeAll(async () => {
  browser = await chromium.launch({ executablePath: findChromium() })
})
afterAll(() => browser?.close())

test('a page is measured once it shows its title', async () => {
  const page = await browser.newPage()
  await page.setContent(`<main></main><script>
    setTimeout(() => (document.querySelector('main').innerHTML = '<h1>Permissions</h1>'), 1500)
  </script>`)
  await settled(page)
  expect(await page.locator('h1').count()).toBe(1)
})

test('a page that never has a title is measured all the same, which says so', async () => {
  const page = await browser.newPage()
  await page.setContent('<main>Nothing</main>')
  await settled(page, 500)
  expect(await page.locator('h1').count()).toBe(0)
})
