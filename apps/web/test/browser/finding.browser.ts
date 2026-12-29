// Finding a message in a real browser (ADR 0090): the search reads what was said, and a press on a
// result opens the room at that very message, marked, wherever it hides: far above the end, in the
// folded work of a turn, or in an earlier conversation. By mouse, finger and keyboard, on a phone and
// a wide screen, in both themes.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Locator, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords, tells } from './everyday.ts'

setDefaultTimeout(120_000)
const HOURS = 3_600_000

let ahead = 0
let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('finding', { now: () => new Date(Date.now() + ahead) })
})
afterAll(() => t?.stop())

let rooms = 0
const LONG = 'Then we talked of the garden, the weather and what to sow in spring. '.repeat(6)

const search = async (page: Page, words: string) => {
  await page.getByRole('button', { name: 'Find a message or a room' }).click()
  await page.getByRole('textbox', { name: 'Words, a name or a title' }).fill(words)
}
const found = (page: Page) => page.getByRole('list', { name: 'Messages found' }).getByRole('link')
const came = (page: Page) => page.locator('[data-came]')

/** Waits until the whole of what was found is in the window, with nothing over it. */
const inSight = async (page: Page, it: Locator) => {
  const seen = () => it.evaluate(shows)
  // The door of the room first opens over it.
  for (let tries = 0; tries < 40 && !(await seen()); tries++) await page.waitForTimeout(50)
  expect(await seen()).toBe(true)
}
const shows = (element: Element) => {
  const { top, bottom, left, width } = element.getBoundingClientRect()
  const list = element.closest('.wic-messages')!.getBoundingClientRect()
  const over = document.elementFromPoint(left + width / 2, (top + bottom) / 2)
  return top >= list.top && bottom <= list.bottom && element.contains(over)
}

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    let name = ''
    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      name = `Garden ${++rooms}`
      room = (await api(page, 'POST', '/api/agents', { name })).id
      await tells(page, room, `The plombier of number ${rooms} is Émile Quartz`)
      await tells(page, room, `receipts please, ${rooms}`)
      for (let i = 0; i < 6; i++) await tells(page, room, `${LONG}${i}`)
    })
    afterAll(() => context?.close())

    test('a press opens the room at the message, far above its end', async () => {
      await page.goto(`${t.wica.url}/`)
      await search(page, `emile QUARTZ number ${rooms}`)
      const mine = found(page).filter({ hasText: 'You' }).first()
      await mine.waitFor()
      expect(await mine.innerText()).toContain('Émile Quartz')
      expect(await t.problems(page, size, 'found')).toEqual([])
      await mine.click()
      await came(page).waitFor()
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      expect(await came(page).innerText()).toContain('The plombier of number')
      await inSight(page, came(page))
      expect(await came(page).evaluate((it) => it === document.activeElement)).toBe(true)
      expect(await t.problems(page, size, 'came')).toEqual([])
      // It stays there: nothing brings the person back to the end.
      await page.waitForTimeout(600)
      await inSight(page, came(page))
      // The address holds neither the message nor the words, so a reload shows the end again.
      expect(new URL(page.url()).search).toBe('')
    })

    test('in the room itself, it opens the work that hides the message', async () => {
      // On a phone, the search of everything is in the hall only.
      await page.goto(size.width < 768 ? `${t.wica.url}/` : `${t.wica.url}/a/${room}`)
      if (size.width >= 768) await page.locator('.wica-room .wic-composer-field').waitFor()
      await search(page, 'look in Notion first')
      await found(page).filter({ hasText: name }).first().click()
      await came(page).waitFor()
      expect(await came(page).innerText()).toContain('I will look in Notion first')
      await inSight(page, came(page))
      expect(await t.problems(page, size, 'step')).toEqual([])
    })

    test('by the keyboard alone', async () => {
      await page.goto(`${t.wica.url}/`)
      await page.getByRole('button', { name: 'Find a message or a room' }).focus()
      await page.keyboard.press('Enter')
      await page.keyboard.type(`plombier number ${rooms}`)
      await found(page).first().waitFor()
      await page.keyboard.press('ArrowDown')
      expect(await page.evaluate(() => document.activeElement?.textContent)).toContain('plombier')
      await page.keyboard.press('Enter')
      await came(page).waitFor()
      await inSight(page, came(page))
    })

    test('says when nothing has the words, and when Wica is out of reach', async () => {
      await page.goto(`${t.wica.url}/`)
      await search(page, 'xylophone zebra')
      await page.getByText('No message and no room has these words.').waitFor()
      await context.setOffline(true)
      await page.getByRole('textbox', { name: 'Words, a name or a title' }).fill('plombier')
      await page.getByText('Wica could not look in your messages.').waitFor()
      await context.setOffline(false)
      await page.getByRole('button', { name: 'Try again' }).click()
      await found(page).first().waitFor()
    })
  })

test('a message of an earlier conversation opens where it was said', async () => {
  const size = SIZES[0]!
  const { context, page } = await t.open(size)
  const { id } = await api(page, 'POST', '/api/agents', { name: 'Attic' })
  for (const words of ['the oldest hammock', 'the second lantern', 'the third ladder']) {
    await tells(page, id, words)
    ahead += 7 * HOURS
  }
  await page.goto(`${t.wica.url}/`)
  await search(page, 'oldest hammock')
  await found(page).filter({ hasText: 'You' }).first().click()
  await came(page).waitFor()
  expect(await came(page).innerText()).toContain('the oldest hammock')
  await page.waitForTimeout(600)
  await inSight(page, came(page))
  await context.close()
})
