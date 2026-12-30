// What Wicamarades know, in a real browser (ADR 0111): a passage is forgotten and put back exactly
// as it was, corrected in place, and nothing is erased from a note that changed meanwhile, which is
// said beside the passage that was pressed.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords } from './everyday.ts'
import { press, ready } from './ready.ts'

setDefaultTimeout(120_000)

const NOTE = `# How I work

I help with the garden.

## The family

- Zoé, the eldest
  - allergic to nuts
  - plays the cello
- Malik

| Who | When |
| --- | --- |
| Zoé | 12 May |
| Malik | 3 June |

${Array.from({ length: 20 }, (_, i) => `Bed ${i + 1} holds beans.`).join('\n\n')}

> The last word.
`

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('known')
})
afterAll(() => t?.stop())

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let path = ''
    /** The note as Wica keeps it. */
    let kept = ''
    const named = (name: string | RegExp) => page.getByRole('button', { name })
    const note = () =>
      api<{ text: string; version: string }>(
        page,
        'GET',
        `/api/notes/note?path=${encodeURIComponent(path)}`,
      )
    /** Waits until the note is what `holds` says. */
    const until = async (holds: (text: string) => boolean) => {
      for (let i = 0; i < 100; i++) {
        if (holds((await note()).text)) return
        await Bun.sleep(50)
      }
      throw new Error(`the note is still ${(await note()).text.slice(0, 300)}`)
    }

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      const name = `Plot ${SIZES.indexOf(size) + 1}`
      const { id } = await api(page, 'POST', '/api/agents', { name })
      path = `agent/${id}/general.md`
      await api(page, 'PUT', '/api/notes/note', { path, text: NOTE })
      kept = (await note()).text
      await page.goto(`${t.wica.url}/settings/known`)
      // One Wicamarade alone is open from the start.
      const line = page.locator('[aria-expanded]').filter({ hasText: name }).last()
      await line.waitFor()
      if ((await line.getAttribute('aria-expanded')) === 'false') await press(line)
      await named('Forget: Malik').first().waitFor()
    })
    afterAll(() => context?.close())

    test('a passage goes with what is under it, and comes back as it was', async () => {
      expect(await t.problems(page, size, 'open')).toEqual([])
      await press(named('Forget, with the 2 passages under it: Zoé, the eldest'))
      await until((text) => !text.includes('eldest') && !text.includes('cello'))
      const undo = named(/^Undo, put back: Zoé, the eldest/u)
      await undo.waitFor()
      await ready(page)
      await undo.focus()
      await page.keyboard.press('Enter')
      await until((text) => text === kept)
    })

    test('a row of a table is named by its words, without the marks', async () => {
      await press(named('Forget: Zoé, 12 May'))
      await press(named('Undo, put back: Zoé, 12 May'))
      await until((text) => text === kept)
    })

    test('a passage is corrected in place', async () => {
      await press(named('Correct: Malik').first())
      await page.locator('textarea:focus').fill('Malik, who hates peas')
      await press(page.getByRole('button', { name: 'Save', exact: true }))
      await until((text) => text === kept.replace('- Malik\n', '- Malik, who hates peas\n'))
    })

    test('a note that changed meanwhile keeps everything, and says so on the screen', async () => {
      const { text, version } = await note()
      const changed = text.replace('I help with the garden.', 'I help with the greenhouse.')
      await api(page, 'PUT', '/api/notes/note', { path, text: changed, version })
      await press(named('Forget: The last word.'))
      const said = page.getByText(/^This note changed since you opened it/u)
      await said.waitFor()
      // It comes on the screen by itself, however long the note is.
      await said.evaluate(
        (it) =>
          new Promise<void>((seen) =>
            new IntersectionObserver(([at]) => (at?.isIntersecting ? seen() : undefined), {
              threshold: 0.9,
            }).observe(it),
          ),
      )
      expect((await note()).text).toBe(changed)
    })
  })
