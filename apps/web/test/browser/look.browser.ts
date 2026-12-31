// The look of a Wicamarade in a real browser (ADR 0108): an image is hung with its words, a file no
// browser draws is refused on the spot, and what the Wicamarade changes by itself shows at once, says
// who did it, and is undone in one press.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords, tells } from './everyday.ts'
import { press } from './ready.ts'

setDefaultTimeout(120_000)

const PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
type Look = {
  readonly wears: { readonly hat?: string }
  readonly room: { readonly picture: { readonly words: string } | null }
}

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('look')
})
afterAll(() => t?.stop())

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    const name = `Plot ${SIZES.indexOf(size) + 1}`
    const window = () => page.getByRole('dialog', { name: `The crab and the room of ${name}` })
    const button = (words: string) => window().getByRole('button', { name: words, exact: true })
    const look = async () => {
      const { agents } = await api<{ agents: { id: string; look: Look }[] }>(
        page,
        'GET',
        '/api/agents',
      )
      return agents.find(({ id }) => id === room)!.look
    }
    const chooses = async (words: string, file: string, buffer: Buffer) => {
      const choosing = page.waitForEvent('filechooser')
      await press(button(words))
      await (await choosing).setFiles({ name: file, mimeType: 'image/png', buffer })
    }

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      room = (await api(page, 'POST', '/api/agents', { name })).id
      await page.goto(`${t.wica.url}/a/${room}`)
      await press(page.getByRole('button', { name: `Actions for ${name}` }))
      await press(page.locator('.wic-menu-item', { hasText: 'Dress it and decorate its room' }))
      await window().waitFor()
    })
    afterAll(() => context?.close())

    test('an image hangs with its words, and one that cannot be drawn does not', async () => {
      await chooses('Choose an image', 'the sea.png', PICTURE)
      await window().getByRole('img', { name: 'the sea' }).waitFor()
      expect(await t.problems(page, size, 'hung')).toEqual([])
      await chooses('Choose another image', 'broken.png', Buffer.from('not an image'))
      await window()
        .getByText(/^Your browser cannot draw this file/u)
        .waitFor()
      expect((await look()).room.picture?.words).toBe('the sea')
    })

    test('what the Wicamarade changes by itself shows, and is undone in one press', async () => {
      await tells(page, room, 'use dress_crab {"hat":"tophat"}')
      await window().getByText(`${name} changed this by itself`).waitFor()
      expect((await look()).wears.hat).toBe('tophat')
      await press(button('Undo the last change'))
      await window()
        .getByText(/^You changed this last/u)
        .waitFor()
      const now = await look()
      expect(now.wears.hat).toBeUndefined()
      expect(now.room.picture?.words).toBe('the sea')
    })
  })
