// What a person writes without a network, in a real browser (ADR 0105): it waits on this device, one
// message can be taken back, a reload keeps the others, and each leaves once and in order when the
// network is back. A page opened once then opens without a network, and draws a reply that holds code.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords, tells } from './everyday.ts'
import { press } from './ready.ts'

setDefaultTimeout(120_000)

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('unsent')
})
afterAll(() => t?.stop())

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    const field = () => page.getByRole('textbox', { name: 'Message', exact: true })
    const waiting = () => page.getByText('Waits for the network, then leaves by itself.')
    const writes = async (text: string) => {
      await field().fill(text)
      await field().press('Enter')
      await page.getByText(text, { exact: true }).waitFor()
    }

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      room = (await api(page, 'POST', '/api/agents', { name: `Plot ${SIZES.indexOf(size) + 1}` }))
        .id
      await tells(page, room, 'Show markdown please')
      // One visit: the worker takes the pages after it.
      await page.evaluate(async () => void (await navigator.serviceWorker.ready))
      await context.setOffline(true)
      await page.goto(`${t.wica.url}/a/${room}`)
      await field().waitFor()
    })
    afterAll(() => context?.close())

    test('a room opens without a network, and its code is drawn', async () => {
      const code = page.locator('.wica-markdown pre').filter({ hasText: 'export function add' })
      await code.waitFor({ state: 'attached' })
      // Its text and not what is drawn of it: what is far from the screen is drawn later.
      expect(await page.locator('.wic-messages').textContent()).not.toContain('```')
    })

    test('what waits is taken back or kept, and leaves once and in order', async () => {
      await writes('First, water the beans')
      await writes('Second, feed the cat')
      await writes('Third, call the plumber')
      expect(await waiting().count()).toBe(3)
      expect(await t.problems(page, size, 'waiting')).toEqual([])
      await press(page.getByRole('button', { name: 'Cancel', exact: true }).nth(1))
      await waiting().nth(2).waitFor({ state: 'detached' })
      // The words are not lost: they are back where they were written.
      expect(await field().inputValue()).toBe('Second, feed the cat')
      await field().fill('')

      await page.reload()
      await field().waitFor()
      await waiting().nth(1).waitFor()
      expect(await waiting().count()).toBe(2)

      await context.setOffline(false)
      const messages = async () => {
        const { items } = await api<{ items: { kind: string }[] }>(
          page,
          'GET',
          `/api/conversations/${room}/messages`,
        )
        return items.filter(({ kind }) => kind === 'message').map((it) => JSON.stringify(it))
      }
      await waiting().first().waitFor({ state: 'detached' })
      // The last one waits until the Wicamarade answered the first.
      let said = await messages()
      for (let i = 0; i < 100 && !said.some((it) => it.includes('Third')); i++) {
        await Bun.sleep(100)
        said = await messages()
      }
      const at = (words: string) => said.flatMap((it, i) => (it.includes(words) ? [i] : []))
      expect(at('First, water the beans')).toHaveLength(1)
      expect(at('Third, call the plumber')).toHaveLength(1)
      expect(at('Second, feed the cat')).toEqual([])
      expect(at('First, water')[0]!).toBeLessThan(at('Third, call')[0]!)
    })
  })
