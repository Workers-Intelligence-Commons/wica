// The sheet of a long errand in a real browser (ADR 0102): on the wall of a room and in its window,
// ticked, added to and corrected by hand and with the keyboard, and the story of a step that waits.
// On a phone and a wide screen, in both themes.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Page } from 'playwright-core'
import { api, everyday, SIZES, sizeWords } from './everyday.ts'
import { press, ready } from './ready.ts'

setDefaultTimeout(120_000)

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('errand')
})
afterAll(() => t?.stop())

type Step = { id: string; name: string; state: string }

for (const size of SIZES)
  describe(sizeWords(size), () => {
    let context: BrowserContext
    let page: Page
    let room = ''
    const title = `The move ${SIZES.indexOf(size) + 1}`
    const paper = () => page.getByRole('button', { name: title })
    const window = () => page.getByRole('dialog', { name: title })
    const step = (name: string) => window().getByRole('checkbox', { name, exact: true })
    const kept = async () =>
      (
        await api<{ sheet: { steps: Step[] } | null }>(
          page,
          'GET',
          `/api/conversations/${room}/sheet`,
        )
      ).sheet
    const becomes = async (what: (steps: readonly Step[]) => boolean) => {
      for (let tries = 0; tries < 100; tries++) {
        if (what((await kept())?.steps ?? [])) return
        await page.waitForTimeout(100)
      }
      throw new Error(`the sheet holds ${JSON.stringify(await kept())}`)
    }

    beforeAll(async () => {
      ;({ context, page } = await t.open(size))
      room = (await api(page, 'POST', '/api/agents', { name: `Mover ${SIZES.indexOf(size) + 1}` }))
        .id
    })
    afterAll(async () => {
      // What waits here would lead Home at the next size.
      await api(page, 'PUT', `/api/conversations/${room}/sheet/off`, {})
      await context?.close()
    })

    test('hangs on the wall as soon as there is one, and says how far it is', async () => {
      await page.goto(`${t.wica.url}/a/${room}`)
      await page.getByRole('heading', { level: 1 }).waitFor()
      expect(await paper().count()).toBe(0)
      await api(page, 'POST', `/api/conversations/${room}/sheet/steps`, {
        title,
        steps: [
          { name: 'Sign the lease', state: 'done' },
          { name: 'Pack the kitchen', description: 'The boxes are in the **cellar**.' },
          { name: 'Give notice to the old landlord, by a letter that must be signed for' },
        ],
      })
      await paper().getByText('1 of 3 done').waitFor()
      expect(await t.problems(page, size, 'wall')).toEqual([])
    })

    test('a step is ticked in one press, and one is added', async () => {
      await paper().click()
      await window().waitFor()
      expect(await t.problems(page, size, 'window')).toEqual([])
      await step('Pack the kitchen').click()
      await becomes((steps) => steps[1]?.state === 'done')
      await window().getByLabel('Another step').fill('Call the movers')
      await window().getByRole('button', { name: 'Add it' }).click()
      await step('Call the movers').waitFor()
    })

    test('a step is corrected, taken off and put back with the keyboard alone', async () => {
      await step('Call the movers').focus()
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      const name = window().getByRole('textbox', { name: 'Step', exact: true })
      await name.waitFor()
      expect(await name.evaluate((it) => it === document.activeElement)).toBe(true)
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.type('Call two movers')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await step('Call two movers').waitFor()
      await step('Call two movers').focus()
      await page.keyboard.press('Space')
      await becomes((steps) => steps.at(-1)?.state === 'done')
      await page.keyboard.press('Space')
      await becomes((steps) => steps.at(-1)?.state === 'to_do')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await becomes((steps) => steps.length === 3)
      await page.getByRole('button', { name: 'Put it back' }).first().focus()
      await page.keyboard.press('Enter')
      await becomes((steps) => steps.at(-1)?.name === 'Call two movers')
    })

    test('a step that waits for the person is a story, which they answer there', async () => {
      const last = (await kept())!.steps.at(-1)!
      const waits = () =>
        api(page, 'PATCH', `/api/conversations/${room}/sheet/steps/${last.id}`, {
          state: 'waits_for_person',
          description: 'Their number is on the fridge.',
        })
      await waits()
      await page.goto(t.wica.url)
      await press(page.getByRole('button', { name: 'Open it' }))
      const story = page.getByRole('dialog', { name: 'What waits for you' })
      await story.getByText('Their number is on the fridge.').waitFor()
      await ready(page)
      expect(await t.problems(page, size, 'story')).toEqual([])
      await story.getByRole('button', { name: 'It is done' }).click()
      await becomes((steps) => steps.at(-1)?.state === 'done')
      const said = async (words: string) => {
        for (let tries = 0; tries < 100; tries++) {
          const { items } = await api<{ items: object[] }>(
            page,
            'GET',
            `/api/conversations/${room}/messages`,
          )
          if (JSON.stringify(items).includes(words)) return
          await page.waitForTimeout(100)
        }
        throw new Error(`the Wicamarade did not hear ${words}`)
      }
      await said('“Call two movers” is done.')
      // The same step again, answered in words.
      await waits()
      await page.goto(t.wica.url)
      await press(page.getByRole('button', { name: 'Open it' }))
      await story.getByRole('textbox').fill('They come on Friday')
      await ready(page)
      await page.keyboard.press('Enter')
      await said('About “Call two movers”: They come on Friday')
      await becomes((steps) => steps.at(-1)?.state === 'to_do')
    })

    test('the sheet is taken down, and put back in one press', async () => {
      await page.goto(`${t.wica.url}/a/${room}`)
      await paper().click()
      await window().getByRole('button', { name: 'Take the sheet down' }).click()
      await paper().waitFor({ state: 'detached' })
      await page.getByRole('button', { name: 'Put it back' }).click()
      await paper().waitFor()
    })
  })
