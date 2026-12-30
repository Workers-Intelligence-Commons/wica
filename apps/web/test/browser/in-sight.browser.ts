// What a person must have in sight at once, in a real browser, at the sizes of phone and computer
// and with the largest text (the wica-interface skill): every answer of a request in a story, the
// rows of what can be begun, the button of a window with what it does, and the room being decorated.
// A toast that comes on the wall of a room moves nothing, the message field of a room is one row on
// a phone until the person goes to it, and what arranges the list of rooms is one row of the menu.

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { BrowserContext, Locator, Page } from 'playwright-core'
import { api, everyday, type Size } from './everyday.ts'
import { atField, makesNew, press, ready, tidies } from './ready.ts'

setDefaultTimeout(120_000)

type Shape = Size & { readonly height: number; readonly text: 'usual' | 'largest' }
const SHAPES: readonly Shape[] = [
  { width: 360, height: 640, dark: false, text: 'usual' },
  { width: 360, height: 740, dark: true, text: 'usual' },
  { width: 360, height: 640, dark: true, text: 'largest' },
  { width: 768, height: 1024, dark: true, text: 'usual' },
  { width: 768, height: 1024, dark: false, text: 'largest' },
  { width: 1280, height: 800, dark: false, text: 'usual' },
  { width: 1280, height: 800, dark: true, text: 'largest' },
]
const words = ({ width, height, dark, text }: Shape) =>
  `at ${width} x ${height}${dark ? ', dark' : ''}${text === 'largest' ? ', largest text' : ''}`

let t: Awaited<ReturnType<typeof everyday>>
beforeAll(async () => {
  t = await everyday('in-sight')
})
afterAll(() => t?.stop())

/** Whether a press at the middle, the top and the bottom of each reaches it, all of it on screen. */
const inSight = (these: Locator) =>
  these.evaluateAll((all) =>
    all.map((one) => {
      const { left, right, top, bottom } = one.getBoundingClientRect()
      const x = (left + right) / 2
      return (
        top >= 0 &&
        bottom <= innerHeight &&
        [top + 4, (top + bottom) / 2, bottom - 4].every((y) =>
          one.contains(document.elementFromPoint(x, y)),
        )
      )
    }),
  )
const allOf = (count: number) => Array.from({ length: count }, () => true)

for (const shape of SHAPES)
  describe(words(shape), () => {
    let context: BrowserContext
    let page: Page
    const phone = shape.width < 768
    const rooms: string[] = []
    const says = (room: string, text: string) =>
      api(page, 'POST', `/api/conversations/${room}/messages`, { parts: [{ type: 'text', text }] })
    /** Whether the wall is narrow, where a toast has a line under the name. */
    const narrow = shape.width <= 768
    const state = (name: string) => `${name}-${shape.height}-${shape.text}`

    beforeAll(async () => {
      ;({ context, page } = await t.open(shape, {
        viewport: { width: shape.width, height: shape.height },
      }))
      await api(page, 'PUT', '/api/me/text-size', { size: shape.text })
      for (const { id } of (await api<{ agents: { id: string }[] }>(page, 'GET', '/api/agents'))
        .agents)
        await api(page, 'DELETE', `/api/conversations/${id}`)
      rooms.length = 0
      for (const name of ['Garden', 'Kitchen', 'Papers', 'Budget', 'Journeys', 'Neighbours'])
        rooms.push((await api(page, 'POST', '/api/agents', { name })).id)
    })
    afterAll(() => context?.close())

    test('two rows begin something, and the first opens on the four kinds', async () => {
      await page.goto(`${t.wica.url}/`)
      const rows = page.locator('.wica-side-end .wica-row')
      await rows.first().waitFor()
      expect(await rows.allInnerTexts()).toEqual(['New…', 'Quick question'])
      expect(await inSight(rows)).toEqual(allOf(2))
      if (phone)
        // Two rooms at least are whole over them, and more once the list scrolls.
        expect(
          (await inSight(page.locator('.wica-side-lists [role="listitem"] .wica-row'))).filter(
            Boolean,
          ).length,
        ).toBeGreaterThanOrEqual(2)
      // With the keyboard: the menu opens on its first choice, and Escape gives the row back.
      await rows.first().focus()
      await page.keyboard.press('Enter')
      const choices = page.getByRole('dialog', { name: 'New…' }).getByRole('button')
      await choices.first().waitFor()
      expect(await choices.allInnerTexts()).toEqual([
        'New Wicamarade',
        'New channel',
        'New Wiconseil',
        'New folder',
      ])
      expect(await inSight(choices)).toEqual(allOf(4))
      expect(await t.problems(page, shape, state('new'))).toEqual([])
      await page.keyboard.press('Escape')
      await choices.first().waitFor({ state: 'detached' })
      expect(await rows.first().evaluate((it) => it === document.activeElement)).toBe(true)
    })

    for (const [kind, act] of [
      ['New channel', 'Make the channel'],
      ['New Wiconseil', 'Ask them'],
    ] as const)
      test(`the window "${kind}" keeps its button in sight`, async () => {
        await page.goto(`${t.wica.url}/`)
        await makesNew(page, kind)
        const window = page.getByRole('dialog', { name: kind })
        const button = window.locator('.wica-share-button button')
        await button.waitFor()
        await page.waitForTimeout(400)
        expect(await button.innerText()).toBe(act)
        expect(await inSight(button)).toEqual([true])
        expect(await t.problems(page, shape, state(kind))).toEqual([])
        await page.keyboard.press('Escape')
        await window.waitFor({ state: 'detached' })
        // The row it was opened from has the focus again.
        expect(
          await page.evaluate(() => document.activeElement?.closest('.wica-side-end') !== null),
        ).toBe(true)
      })

    test('a toast on the wall of a room moves nothing', async () => {
      await page.goto(`${t.wica.url}/a/${rooms[1]}`)
      const menu = page.getByRole('button', { name: 'Actions for Kitchen' })
      await menu.waitFor()
      await page.waitForTimeout(600)
      const boxes = () =>
        page.evaluate(() =>
          ['.wica-wall', '.wica-wall-name', '.wica-wall-actions', '.wic-messages'].map((what) => {
            const { left, top, width, height } = document
              .querySelector(what)!
              .getBoundingClientRect()
            return [what, left, top, width, height].join(' ')
          }),
        )
      const before = await boxes()
      // An action that fails says so in a toast.
      await page.route('**/arrangement', (route) =>
        route.fulfill({ status: 500, contentType: 'application/json', body: '{}' }),
      )
      await press(menu)
      await tidies(page)
      await press(page.locator('.wic-menu-item', { hasText: 'Keep it in your favorites' }))
      const toast = page.locator('.wica-wall .wica-toast')
      await toast.waitFor()
      await page.waitForTimeout(400)
      // It covers nothing of the name, however large the text.
      expect(
        await toast.evaluate((it) => {
          const { top, bottom } = it.getBoundingClientRect()
          const name = document.querySelector('.wica-wall-name')!.getBoundingClientRect()
          return bottom <= name.top || top >= name.bottom
        }),
      ).toBe(true)
      // On a phone the top line of the wall is full, and the toast has a line under the name.
      if (!narrow) {
        expect(await boxes()).toEqual(before)
        expect(await inSight(page.locator('.wica-wall-actions button:visible'))).not.toContain(
          false,
        )
      }
      expect(await inSight(toast.getByRole('button'))).not.toContain(false)
      expect(await t.problems(page, shape, state('toast'))).toEqual([])
      await page.unroute('**/arrangement')
      await toast.getByRole('button', { name: 'Close' }).click()
      await toast.waitFor({ state: 'detached' })
      expect(await boxes()).toEqual(before)
    })

    test('the message field is one row on a phone until the person goes to it', async () => {
      await page.goto(`${t.wica.url}/a/${rooms[2]}`)
      const box = page.locator('.wica-composer .wic-composer-box')
      const field = page.getByRole('textbox', { name: 'Message', exact: true })
      const model = page.locator('.wica-model-button')
      const send = page.getByRole('button', { name: 'Send', exact: true })
      const top = async () => (await box.boundingBox())!.y
      await field.waitFor()
      await page.waitForTimeout(600)
      if (!phone) {
        expect(await inSight(model.or(send))).toEqual(allOf(2))
        const before = await top()
        await field.focus()
        await page.waitForTimeout(700)
        expect(await top()).toBe(before)
        return
      }
      const rested = await top()
      const folded = () => page.locator('.wica-folded').waitFor()
      await folded()
      expect(await inSight(field)).toEqual([true])
      expect((await box.boundingBox())!.height).toBeLessThanOrEqual(
        shape.text === 'usual' ? 54 : 70,
      )
      expect(await model.isVisible()).toBe(false)
      expect(await t.problems(page, shape, state('field-folded'))).toEqual([])
      // It opens once the finger or the mouse lets go, and not under it.
      await field.hover()
      await page.mouse.down()
      await page.waitForTimeout(300)
      expect(await top()).toBe(rested)
      await page.mouse.up()
      await model.waitFor()
      await ready(page)
      expect(await inSight(model.or(send))).toEqual(allOf(2))
      expect(await t.problems(page, shape, state('field-open'))).toEqual([])
      // The list of models keeps it open, and gives the focus back to its button.
      await press(model)
      await page.waitForTimeout(700)
      expect(await page.locator('.wica-model-choice').isVisible()).toBe(true)
      await page.keyboard.press('Escape')
      expect(await model.evaluate((it) => it === document.activeElement)).toBe(true)
      // A press elsewhere folds it, after that press.
      await page.locator('.wica-wall-name').click()
      await folded()
      expect(await top()).toBe(rested)
      // With the keyboard, the field opens and the next stop is the model.
      await field.focus()
      await model.waitFor()
      await page.keyboard.press('Tab')
      expect(await model.evaluate((it) => it === document.activeElement)).toBe(true)
      // Words keep it open, also after the page opens again.
      await field.fill('Seeds for Monday')
      await page.locator('.wica-wall-name').click()
      await page.waitForTimeout(800)
      expect(await inSight(send)).toEqual([true])
      await page.reload()
      await send.waitFor()
      await page.waitForTimeout(800)
      expect(await inSight(send)).toEqual([true])
      await atField(page)
      await field.fill('')
      await page.locator('.wica-wall-name').click()
      await folded()
      // One's own button waits to be taken back: it stays in sight.
      const made = await api<{ id: string }>(
        page,
        'POST',
        `/api/conversations/${rooms[2]}/buttons`,
        {
          name: 'Water',
          text: 'Water the garden',
        },
      )
      await page.reload()
      await folded()
      await atField(page)
      await press(page.getByRole('button', { name: 'Water', exact: true }))
      await page.locator('.wica-wall-name').click()
      await page.waitForTimeout(800)
      const undo = page.getByRole('button', { name: 'Undo: Water' })
      expect(await inSight(undo)).toEqual([true])
      await press(undo)
      await undo.waitFor({ state: 'detached' })
      await page.locator('.wica-wall-name').click()
      await folded()
      await api(page, 'DELETE', `/api/me/buttons/${made.id}`)
    })

    test('favorites, folder and hiding wait under one row of the menu', async () => {
      await page.goto(`${t.wica.url}/a/${rooms[3]}`)
      const menu = page.getByRole('button', { name: 'Actions for Budget' })
      await menu.waitFor()
      await page.waitForTimeout(600)
      await menu.focus()
      await page.keyboard.press('Enter')
      const rows = page.locator('.wic-pop .wic-menu-item')
      const texts = async () => (await rows.allInnerTexts()).map((text) => text.trim())
      await rows.first().waitFor()
      const all = await texts()
      expect(all.slice(-2)).toEqual(['Tidy', 'Put it in the trash'])
      expect(all.join()).not.toContain('favorites')
      expect(await t.problems(page, shape, state('menu'))).toEqual([])
      await rows.nth(all.length - 2).focus()
      await page.keyboard.press('Enter')
      await page.getByRole('button', { name: 'Back', exact: true }).waitFor()
      await ready(page)
      expect(await texts()).toEqual([
        'Back',
        'Keep it in your favorites',
        'Put it in a new folder',
        'Hide it from your list',
      ])
      expect(await inSight(rows)).toEqual(allOf(4))
      expect(await rows.first().evaluate((it) => it === document.activeElement)).toBe(true)
      expect(await t.problems(page, shape, state('tidy'))).toEqual([])
      await page.keyboard.press('Enter')
      await rows.nth(all.length - 1).waitFor()
      expect(await texts()).toEqual(all)
      expect(await page.evaluate(() => document.activeElement?.textContent?.trim())).toBe('Tidy')
      await page.keyboard.press('Escape')
      await rows.first().waitFor({ state: 'detached' })
      expect(await menu.evaluate((it) => it === document.activeElement)).toBe(true)
    })

    test('the room being decorated stays in sight with the way back', async () => {
      await api(page, 'PATCH', `/api/agents/${rooms[4]}/look/room`, {
        objects: [1, 2, 3, 4, 5].map((place) => ({ place, object: 'plant' })),
      })
      await page.goto(`${t.wica.url}/a/${rooms[4]}`)
      await press(page.getByRole('button', { name: 'Actions for Journeys' }))
      await press(page.locator('.wic-menu-item', { hasText: 'Dress it and decorate its room' }))
      const window = page.getByRole('dialog', { name: 'The crab and the room of Journeys' })
      await window.waitFor()
      await page.waitForTimeout(400)
      const places = window
        .getByRole('group', { name: 'Where to put an object' })
        .getByRole('button')
      expect(await inSight(places)).toEqual(allOf(5))
      // What the window says of an object is what the wall behind it does.
      const drawn = await page.locator('.wica-wall .wica-decor-place').evaluateAll((all) => {
        const wall = all[0]!.parentElement!.getBoundingClientRect()
        return all.map((one) => one.getBoundingClientRect().bottom <= wall.bottom + 1)
      })
      const told = (
        await places.evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')!))
      ).map((label) => !label.includes('only on a wider screen'))
      expect(told).toEqual(drawn)
      if (phone) expect(drawn).toContain(false)
      expect(await t.problems(page, shape, state('dressing'))).toEqual([])
      if (!phone) return
      await window.getByRole('button', { name: 'Cap', exact: true }).scrollIntoViewIfNeeded()
      await page.waitForTimeout(200)
      expect(await inSight(places)).toEqual(allOf(5))
      expect(await inSight(window.getByRole('button', { name: 'Undo the last change' }))).toEqual([
        true,
      ])
    })

    test('a request in a story shows every answer, and its field at a press', async () => {
      await says(rooms[0]!, 'tool please')
      await page.goto(`${t.wica.url}/`)
      await press(page.getByRole('button', { name: 'Open it' }))
      const story = page.getByRole('dialog')
      const answers = story.locator('.wic-question-actions button')
      await answers.first().waitFor()
      await page.waitForTimeout(400)
      const count = await answers.count()
      expect(count).toBeGreaterThanOrEqual(4)
      if (phone) expect(await inSight(answers)).toEqual(allOf(count))
      // The question is read whole, from its label to its last line, over the answers. The name of
      // who asks stands over it, and gives its room only to text too large for both.
      expect(
        await story.locator('.wica-story').evaluate((it) => {
          const { top } = it.getBoundingClientRect()
          const [name, label, text, actions] = [
            '.wica-story-name',
            '.wic-question-label',
            '.wic-question-text',
            '.wic-question-actions',
          ].map((what) => it.querySelector(what)!.getBoundingClientRect())
          return {
            label: label!.top >= top - 1,
            question: text!.bottom <= actions!.top + 1,
            named: name!.top >= top - 1,
          }
        }),
      ).toEqual({ label: true, question: true, named: !phone || shape.text === 'usual' })
      expect(await t.problems(page, shape, state('story'))).toEqual([])
      const field = story.getByRole('textbox', { name: 'Write to Garden instead' })
      if (!phone) return expect(await field.count()).toBe(1)
      expect(await field.count()).toBe(0)
      await press(story.getByRole('button', { name: 'Write instead' }))
      await field.waitFor()
      expect(await field.evaluate((it) => it === document.activeElement)).toBe(true)
      expect(await t.problems(page, shape, state('story-field'))).toEqual([])
      // Words begun there are there again, with their field, when the story opens again.
      await field.fill('Not this one')
      await page.waitForTimeout(600)
      await page.reload()
      await press(page.getByRole('button', { name: 'Open it' }))
      await field.waitFor()
      expect(await field.inputValue()).toBe('Not this one')
    })
  })
