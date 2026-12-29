// The size of the text in a real browser: one choice in Settings, Appearance, makes every text of
// the interface bigger, on every device of the person, and nothing runs out of its place at the
// largest one. On a phone and a wide screen, in both themes.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords, tells } from './everyday.ts'

setDefaultTimeout(120_000)

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('text-size')
})
afterAll(() => t?.stop())

/** The size of the letters of each text in sight, by the text. */
const sizes = (page: Page) =>
  page.evaluate(() => {
    const found: Record<string, number> = {}
    const walk = document.createTreeWalker(document.getElementById('root')!, NodeFilter.SHOW_TEXT)
    for (let node = walk.nextNode(); node !== null; node = walk.nextNode()) {
      const words = node.textContent!.trim()
      const element = node.parentElement!
      if (words === '' || !element.checkVisibility({ visibilityProperty: true })) continue
      const { width, height } = element.getBoundingClientRect()
      if (width > 1 && height > 1)
        found[words] = Number.parseFloat(getComputedStyle(element).fontSize)
    }
    return found
  })

/** Read in the page. */
const bigger = () => document.documentElement.style.getPropertyValue('--text-size') !== ''

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      await api(page, 'PUT', '/api/me/text-size', { size: 'usual' })
      room = (
        await api(page, 'POST', '/api/agents', { name: `Tomatoes ${SIZES.indexOf(size) + 1}` })
      ).id
      await tells(page, room, 'receipts please')
      await tells(page, room, 'markdown')
    })
    afterAll(() => context?.close())

    test('one press makes every text bigger, and another device follows', async () => {
      const { context: elsewhere, page: other } = await t.open(size)
      const tab = await context.newPage()
      await tab.goto(`${t.wica.url}/spending`)
      await other.goto(`${t.wica.url}/a/${room}`)
      await other.getByText('receipts please').first().waitFor()
      const usual = await sizes(other)
      await page.goto(`${t.wica.url}/settings/appearance`)
      await page.getByRole('radio', { name: 'Largest' }).click()
      expect(await t.problems(page, size, 'settings')).toEqual([])
      await tab.waitForFunction(bigger)
      // The person comes back to the other device.
      await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await other.waitForFunction(bigger)
      const largest = await sizes(other)
      const read = Object.entries(usual).filter(([words, px]) => px <= 24 && words in largest)
      expect(read.length).toBeGreaterThan(10)
      // Every text that is read is half as big again; the letters drawn in a sign keep theirs.
      expect(read.filter(([words, px]) => Math.abs(largest[words]! / px - 1.5) > 0.02)).toEqual([])
      await tab.close()
      await elsewhere.close()
    })

    test('the largest text runs out of nothing, in every place', async () => {
      await api(page, 'PUT', '/api/me/text-size', { size: 'largest' })
      for (const [state, path] of [
        ['home', '/'],
        ['room', `/a/${room}`],
        ['spending', '/spending'],
        ['profile', '/settings/profile'],
        ['new', '/new-wicamarade'],
      ] as const) {
        await page.goto(`${t.wica.url}${path}`)
        await page.waitForLoadState('networkidle')
        await page.waitForTimeout(700)
        expect([state, await t.problems(page, size, state)]).toEqual([state, []])
      }
    })

    test('by the keyboard alone', async () => {
      await page.goto(`${t.wica.url}/settings/appearance`)
      const chosen = page.getByRole('radio', { name: 'Largest' })
      await chosen.waitFor()
      await chosen.focus()
      // The arrows go to a choice, and Space takes it.
      await page.keyboard.press('ArrowLeft')
      await page.keyboard.press(' ')
      expect(await page.getByRole('radio', { name: 'Larger' }).getAttribute('aria-checked')).toBe(
        'true',
      )
      const kept = async () => (await api<{ textSize: string }>(page, 'GET', '/api/me')).textSize
      for (let tries = 0; tries < 40 && (await kept()) !== 'larger'; tries++)
        await page.waitForTimeout(50)
      expect(await kept()).toBe('larger')
    })
  })
