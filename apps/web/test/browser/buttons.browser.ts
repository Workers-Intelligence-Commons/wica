// The person's own buttons in a real browser (ADR 0100): one made in a press from a message, sent
// in a press from its room and from Home, taken back while it waits, changed and removed. On a
// phone and a wide screen, in both themes.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords, tells } from './everyday.ts'
import { atField } from './ready.ts'

setDefaultTimeout(120_000)

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('buttons')
})
afterAll(() => t?.stop())

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    const said = `What is new in plot ${SIZES.indexOf(size) + 1}?`
    const button = () => page.getByRole('button', { name: said, exact: false }).first()
    /** How many times Wica took the request. */
    const taken = async () => {
      const { items } = await api<{ items: { kind: string }[] }>(
        page,
        'GET',
        `/api/conversations/${room}/messages`,
      )
      return items.filter((item) => item.kind === 'message' && JSON.stringify(item).includes(said))
        .length
    }
    const becomes = async (count: number) => {
      for (let tries = 0; tries < 100 && (await taken()) !== count; tries++)
        await page.waitForTimeout(100)
      expect(await taken()).toBe(count)
    }
    const mine = async () =>
      (
        await api<{ buttons: { conversation: string }[] }>(page, 'GET', '/api/me/buttons')
      ).buttons.filter(({ conversation }) => conversation === room)

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      room = (await api(page, 'POST', '/api/agents', { name: `Plot ${SIZES.indexOf(size) + 1}` }))
        .id
      await tells(page, room, said)
    })
    afterAll(() => context?.close())

    test('is made in one press from a message already sent', async () => {
      await page.goto(`${t.wica.url}/a/${room}`)
      await page.getByRole('button', { name: 'Make a button of this' }).first().click()
      await atField(page)
      await page.getByRole('list', { name: 'Your buttons' }).waitFor()
      expect(await mine()).toHaveLength(1)
      // It stands at the bottom of the message field, under Send.
      const row = await page
        .getByRole('list', { name: 'Your buttons' })
        .locator('button, [role=button]')
        .first()
        .boundingBox()
      const send = await page.getByRole('button', { name: 'Send', exact: true }).boundingBox()
      expect(row!.y).toBeGreaterThanOrEqual(send!.y + send!.height - 1)
      expect(await page.getByRole('button', { name: 'Make a button of this' }).count()).toBe(0)
      expect(await t.problems(page, size, 'room')).toEqual([])
    })

    test('a double click neither sends twice nor takes back, and Undo sends nothing', async () => {
      const before = await taken()
      await button().dblclick()
      const undo = page.getByRole('button', { name: `Undo: ${said}` })
      await undo.waitFor()
      expect(await t.problems(page, size, 'undo')).toEqual([])
      await page.waitForTimeout(1200)
      await undo.click()
      await page.getByRole('button', { name: said, exact: true }).waitFor()
      await page.waitForTimeout(7000)
      expect(await taken()).toBe(before)
      await button().dblclick()
      await becomes(before + 1)
      await page.waitForTimeout(1500)
      expect(await taken()).toBe(before + 1)
    })

    test('sends from Home, even when the person leaves the page at once', async () => {
      const before = await taken()
      await page.goto(`${t.wica.url}/`)
      const row = page.getByRole('list', { name: 'Your buttons' })
      await row.waitFor()
      expect(await t.problems(page, size, 'home')).toEqual([])
      await page
        .getByRole('button', { name: `${said}, to Plot` })
        .first()
        .click()
      await page.getByRole('button', { name: `Undo: ${said}` }).waitFor()
      await page.goto('about:blank')
      await page.goto(`${t.wica.url}/a/${room}`)
      await becomes(before + 1)
    })

    test('by the keyboard alone', async () => {
      const before = await taken()
      await atField(page)
      await button().waitFor()
      await button().focus()
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: `Undo: ${said}` }).waitFor()
      await page.waitForTimeout(1200)
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: said, exact: true }).waitFor()
      await page.waitForTimeout(6500)
      expect(await taken()).toBe(before)
    })

    test('is changed, then removed', async () => {
      await page.getByRole('button', { name: 'Change your buttons' }).click()
      const dialog = page.getByRole('dialog', { name: 'Your buttons' })
      await dialog.getByLabel('Name').fill('News')
      expect(await t.problems(page, size, 'change')).toEqual([])
      await dialog.getByLabel('Name').press('Enter')
      // Enter in the window sends no message.
      await dialog.getByRole('button', { name: 'Save' }).click()
      await page.getByRole('button', { name: 'News', exact: true }).waitFor({ state: 'attached' })
      await dialog.getByRole('button', { name: 'Remove' }).click()
      await dialog.getByText('You have no button here any more').waitFor()
      expect(await mine()).toHaveLength(0)
      await page.keyboard.press('Escape')
      await dialog.waitFor({ state: 'hidden' })
    })
  })
