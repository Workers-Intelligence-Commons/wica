// A photo or a file with a message in a real browser (ADR 0101): chosen, pasted and dropped, taken
// back, sent with words or alone, still there after a reload, and put on the shelf in one press.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, asksFromHome, everyday, SIZES, sizeWords } from './everyday.ts'
import { atField, press } from './ready.ts'

setDefaultTimeout(120_000)

const PICTURE = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
)
let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('files')
})
afterAll(() => t?.stop())

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    const added = () => page.getByRole('list', { name: 'Added to your message' })
    const sent = () => page.getByRole('list', { name: 'Files of this message' })
    const field = () => page.getByRole('textbox', { name: 'Message', exact: true })
    const files = async () =>
      (
        await api<{ files: { name: string }[] }>(page, 'GET', `/api/conversations/${room}/files`)
      ).files.map(({ name }) => name)
    /** Gives a file to the page as a paste or a drop does. */
    const comes = (kind: 'paste' | 'drop', name: string) =>
      page.evaluate(
        ([how, called]) => {
          const data = new DataTransfer()
          data.items.add(new File(['Water the beans.'], called!, { type: 'text/plain' }))
          const target = document.querySelector('.wic-composer-field')!
          target.dispatchEvent(
            how === 'paste'
              ? new ClipboardEvent('paste', {
                  clipboardData: data,
                  bubbles: true,
                  cancelable: true,
                })
              : new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
          )
        },
        [kind, name] as const,
      )

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      room = (await api(page, 'POST', '/api/agents', { name: `Plot ${SIZES.indexOf(size) + 1}` }))
        .id
      await page.goto(`${t.wica.url}/a/${room}`)
      await atField(page)
    })
    afterAll(() => context?.close())

    test('is chosen, pasted or dropped, and one taken back is given to nobody', async () => {
      const choosing = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Add a photo or a file' }).click()
      await (await choosing).setFiles({ name: 'pot.png', mimeType: 'image/png', buffer: PICTURE })
      await comes('paste', 'pasted.txt')
      await comes('drop', 'a long name that goes on and on for the third plot of beans.txt')
      await added().getByRole('listitem').nth(2).waitFor()
      expect(await t.problems(page, size, 'added')).toEqual([])
      await added()
        .getByRole('listitem')
        .filter({ hasText: 'pasted.txt' })
        .getByRole('button')
        .click()
      expect(await added().getByRole('listitem').count()).toBe(2)
      expect(await files()).toEqual([])
    })

    test('goes with the words, and stays in the message after a reload', async () => {
      await field().fill('What do you see?')
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await sent().waitFor()
      await added().waitFor({ state: 'detached' })
      expect((await files()).toSorted()).toEqual([
        'a long name that goes on and on for the third plot of beans.txt',
        'pot.png',
      ])
      await page.reload()
      await sent().getByRole('img', { name: 'pot.png' }).waitFor()
      await sent().getByText('for the third plot').waitFor()
      // The room opens like a door, and is read once it stands still.
      await page.waitForTimeout(300)
      await page.waitForFunction(() =>
        document
          .getAnimations()
          .every(
            (one) =>
              one.playState === 'finished' ||
              one.effect?.getComputedTiming().iterations === Infinity,
          ),
      )
      expect(await t.problems(page, size, 'sent')).toEqual([])
    })

    test('goes on the shelf in one press', async () => {
      const one = sent().getByRole('listitem').filter({ hasText: 'pot.png' })
      await one.getByRole('button', { name: 'Keep this file on the shelf' }).click()
      await one.getByRole('button', { name: 'Open it on the shelf' }).waitFor()
      const { things } = await api<{ things: { name: string }[] }>(
        page,
        'GET',
        `/api/conversations/${room}/shelf`,
      )
      expect(things.map(({ name }) => name)).toEqual(['pot.png'])
    })

    test('goes alone, by the keyboard', async () => {
      await atField(page)
      const choosing = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Add a photo or a file' }).focus()
      await page.keyboard.press('Enter')
      await (
        await choosing
      ).setFiles({ name: 'alone.txt', mimeType: 'text/plain', buffer: Buffer.from('a') })
      const alone = page.getByRole('button', { name: 'Send without words' })
      await alone.waitFor()
      await alone.focus()
      await page.keyboard.press('Enter')
      await sent().getByText('alone.txt').waitFor()
      expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true)
    })

    test('starts a question from Home', async () => {
      await asksFromHome(page, t.wica.url, size)
      const choosing = page.waitForEvent('filechooser')
      await page.getByRole('button', { name: 'Add a photo or a file' }).first().click()
      await (
        await choosing
      ).setFiles({ name: 'home.txt', mimeType: 'text/plain', buffer: Buffer.from('a') })
      await added().waitFor()
      expect(await t.problems(page, size, 'home')).toEqual([])
      await page.getByRole('button', { name: 'Send without words' }).click()
      await sent().getByText('home.txt').waitFor()
    })
  })

for (const size of SIZES.slice(0, 2))
  // The limit on what one person keeps (ADR 0110).
  test(`one too many says why where it was sent, and leaves nothing behind, ${sizeWords(size)}`, async () => {
    const { context, page } = await t.open(size)
    // The field of the design system throws what refused its message, for nobody to catch.
    await page.addInitScript(() =>
      addEventListener('unhandledrejection', (event) => event.preventDefault()),
    )
    const limit = (personFilesMb: number | null) =>
      api(page, 'PUT', '/api/admin/instance/settings/limits', { personFilesMb })
    try {
      await limit(1)
      const { id } = await api(page, 'POST', '/api/agents', { name: `Full ${size.width}` })
      await page.goto(`${t.wica.url}/a/${id}`)
      const field = page.getByRole('textbox', { name: 'Message', exact: true })
      await field.fill('Look at these')
      const choosing = page.waitForEvent('filechooser')
      await press(page.getByRole('button', { name: 'Add a photo or a file' }))
      await (
        await choosing
      ).setFiles([
        { name: 'small.txt', mimeType: 'text/plain', buffer: Buffer.alloc(1000, 'a') },
        { name: 'large.txt', mimeType: 'text/plain', buffer: Buffer.alloc(1_500_000, 'a') },
      ])
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await page
        .getByText(/“large\.txt”: .*MB/u)
        .first()
        .waitFor()
      expect(await t.problems(page, size, 'full')).toEqual([])
      // The message waits in its field, and the file that was already given is taken back.
      expect(await field.inputValue()).toBe('Look at these')
      const { files } = await api<{ files: unknown[] }>(
        page,
        'GET',
        `/api/conversations/${id}/files`,
      )
      expect(files).toEqual([])
    } finally {
      await limit(null)
      await context.close()
    }
  })

test('a message whose answer was lost, sent again with its files, arrives once', async () => {
  const { context, page } = await t.open(SIZES.at(-1)!)
  // The field of the design system throws what refused its message, for nobody to catch.
  await page.addInitScript(() =>
    addEventListener('unhandledrejection', (event) => event.preventDefault()),
  )
  const room = (await api(page, 'POST', '/api/agents', { name: 'Lost answer' })).id
  await page.goto(`${t.wica.url}/a/${room}`)
  const field = page.getByRole('textbox', { name: 'Message', exact: true })
  await field.waitFor()
  const choosing = page.waitForEvent('filechooser')
  await page.getByRole('button', { name: 'Add a photo or a file' }).click()
  await (
    await choosing
  ).setFiles({ name: 'beans.txt', mimeType: 'text/plain', buffer: Buffer.from('a') })
  await field.fill('Read this once')
  // Wica takes the message, and what stands before it answers in its place.
  const sent: { id: string; again?: true }[] = []
  await page.route('**/api/conversations/*/messages', async (route) => {
    sent.push(route.request().postDataJSON())
    const taken = await route.fetch()
    await (sent.length === 1
      ? route.fulfill({ status: 502, body: '' })
      : route.fulfill({ response: taken }))
  })
  const send = page.getByRole('button', { name: 'Send', exact: true })
  await send.click()
  await page.getByText('Read this once').nth(1).waitFor()
  await send.click()
  await page.getByRole('list', { name: 'Added to your message' }).waitFor({ state: 'detached' })
  expect(sent).toHaveLength(2)
  expect(sent[1]).toMatchObject({ id: sent[0]!.id, again: true })
  const files = page.getByRole('list', { name: 'Files of this message' })
  expect(await files.count()).toBe(1)
  await page.reload()
  await page.getByText('Read this once').first().waitFor()
  await page.getByText('beans.txt').first().waitFor()
  expect(await files.count()).toBe(1)
  await context.close()
})
