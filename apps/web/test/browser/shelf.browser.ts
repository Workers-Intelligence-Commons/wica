// The shelf of a room (ADR 0073) in a real browser, on a phone, a tablet and wide screens: what the
// person and a Wicamarade write in one text at once is all kept, words typed without the network come
// back after a reload, an earlier version returns, a page is kept in one click and still runs, and
// everything is done with the keyboard alone. Thirty things stay easy to find, and nothing overflows.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import type { ThingView } from '@workers-intelligence-commons/wica-client/api'
import {
  type Browser,
  type BrowserContext,
  chromium,
  type Locator,
  type Page,
} from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
const pictures = process.env['WICA_PICTURES']
const LETTER =
  '# A letter\n\nDear all,\n\nWe meet on Saturday. Bring a chair. Bring a cup.\n\nSee you'

/** The change the demonstration model makes when a message says "Shorten it". */
let shorten: { thing: string; old: string; new: string } | null = null
let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''
let rooms = 0

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-shelf-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home },
  })
  wica = await startDemoWica('single-person', 0, {
    delayMs: 15,
    script: (request) => {
      const from = request.view.findLastIndex((entry) => entry.kind === 'message')
      const said = JSON.stringify(request.view[from] ?? '')
      if (shorten === null || !said.includes('Shorten it')) return null
      return request.view.slice(from).some((entry) => entry.kind === 'tool_result')
        ? [{ type: 'text', text: 'It is shorter.' }]
        : [
            {
              type: 'tool_call',
              callId: crypto.randomUUID(),
              tool: 'edit_on_shelf',
              input: shorten,
            },
          ]
    },
  })
})
afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (home) await rm(home, { recursive: true, force: true })
})

const api = <A = ThingView>(page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, p, b]) => {
      const answer = await fetch(p as string, {
        method: m as string,
        headers: { 'content-type': 'application/json' },
        ...(b === undefined ? {} : { body: JSON.stringify(b) }),
      })
      const text = await answer.text()
      if (!answer.ok) throw new Error(`${m} ${p} answered ${answer.status}: ${text}`)
      return text === '' ? null : JSON.parse(text)
    },
    [method, path, body] as const,
  ) as Promise<A>

/** Reads until `wanted`, and gives the last value read when it never is. */
async function settledOn<T>(read: () => Promise<T>, wanted: (value: T) => boolean): Promise<T> {
  const until = Date.now() + STEP_MS
  let value = await read()
  while (!wanted(value) && Date.now() < until) {
    await Bun.sleep(100)
    value = await read()
  }
  return value
}

const textOf = async (page: Page, id: string) =>
  (await api<{ text: string }>(page, 'GET', `/api/shelf/${id}`)).text

const top = async (it: Locator) => Math.round((await it.boundingBox())!.y)

describe.each([360, 768, 1280, 1920])('at %ipx', (width) => {
  let context: BrowserContext
  let page: Page
  let room = ''
  let who = ''
  const errors: string[] = []

  /** Goes into a new room, once `fill` has put on its shelf what the test needs. */
  const enter = async (fill: (room: string) => Promise<unknown> = async () => {}) => {
    who = `Ada ${++rooms}`
    room = (await api<{ id: string }>(page, 'POST', '/api/agents', { name: who })).id
    await fill(room)
    await page.goto(`${wica.url}/`)
    await page.locator(`a[href*="${room}"]`).first().click()
    // Home has a message field of its own.
    await page.locator('.wica-room .wic-composer-field').waitFor()
  }
  const openShelf = async () => {
    if (width < 768) await page.locator('[data-back-room]').click()
    await page.getByRole('tab', { name: /shelf/iu }).waitFor()
    if (!(await page.locator('.wica-shelf').isVisible()))
      await page.getByRole('tab', { name: /shelf/iu }).click()
    await page.locator('.wica-shelf').waitFor()
  }
  const thing = (name: string) => page.locator('[data-thing]', { hasText: name })
  /** Where to press an object of the shelf. */
  const middle = async (name: string) => {
    const box = (await thing(name).boundingBox())!
    return { x: box.x + box.width / 2, y: box.y + box.height / 3 }
  }
  const measured = async (name: string) => {
    if (pictures) await page.screenshot({ path: join(pictures, `shelf-${width}-${name}.png`) })
    const found = await page.evaluate(() => [
      ...globalThis.wicMeasures.sideways(),
      ...globalThis.wicMeasures.targets(),
      ...globalThis.wicaRules.cut(),
      ...globalThis.wicaRules.silent(),
    ])
    expect(found).toEqual([])
  }

  beforeAll(async () => {
    context = await browser.newContext({
      viewport: { width, height: width < 768 ? 740 : 900 },
      reducedMotion: 'reduce',
      ...(width < 768 ? { hasTouch: true, isMobile: true } : {}),
    })
    context.setDefaultTimeout(STEP_MS)
    await context.addInitScript(installRules)
    await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
    page = await context.newPage()
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(wica.launch)
    await api(page, 'POST', '/api/me/setup', {})
  })
  afterAll(async () => {
    await context?.close()
    expect(errors).toEqual([])
  })

  test('what both write at once is kept, shown, and can be undone', async () => {
    let letter = ''
    await enter(async (id) => {
      letter = (
        await api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Letter', text: LETTER })
      ).id
    })
    await openShelf()
    await thing('Letter').click()
    shorten = { thing: letter, old: ' Bring a chair. Bring a cup.', new: '' }
    await api(page, 'POST', `/api/conversations/${room}/messages`, {
      parts: [{ type: 'text', text: 'Shorten it' }],
    })
    // The person is writing in another paragraph while the change arrives.
    await page.locator('.wica-piece', { hasText: 'Dear all' }).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' and hello to the new ones', { delay: 40 })
    await page.locator('.wica-text-others').waitFor()
    await page.keyboard.type(' too', { delay: 40 })
    const kept = await settledOn(
      () => textOf(page, letter),
      (text) => text.includes('ones too') && !text.includes('chair'),
    )
    expect(kept).toBe(
      '# A letter\n\nDear all, and hello to the new ones too\n\nWe meet on Saturday.\n\nSee you',
    )
    expect(await page.locator('.wica-text-others').innerText()).toContain(
      `${who} changed this text`,
    )
    await measured('both')
    await page.getByRole('button', { name: 'See what changed' }).click()
    expect(await page.getByRole('deletion').allInnerTexts()).toEqual([
      expect.stringContaining('Bring a chair. Bring a cup.'),
    ])
    await page.getByRole('button', { name: 'Got it' }).click()

    await page.getByRole('button', { name: /^Actions for Letter/u }).click()
    await page.getByText('Earlier versions').click()
    await page.locator('.wica-text-version').last().click()
    await measured('versions')
    await page.getByRole('button', { name: 'Bring this version back' }).click()
    expect(
      await settledOn(
        () => textOf(page, letter),
        (text) => text === LETTER,
      ),
    ).toBe(LETTER)
  })

  test('words written without the network come back after a reload', async () => {
    let letter = ''
    await enter(async (id) => {
      letter = (
        await api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Letter', text: LETTER })
      ).id
    })
    await openShelf()
    await thing('Letter').click()
    await page.locator('.wica-piece', { hasText: 'See you' }).click()
    await page.route(`**/api/shelf/${letter}/**`, (route) => route.abort())
    await page.keyboard.press('End')
    await page.keyboard.type(' there, in the rain or not')
    await Bun.sleep(1200)
    expect(await textOf(page, letter)).toBe(LETTER)
    await page.unroute(`**/api/shelf/${letter}/**`)
    await page.reload()
    await openShelf()
    await thing('Letter').click()
    // What was on its way goes first, then what was typed after it.
    const whole = `${LETTER} there, in the rain or not`
    expect(
      await settledOn(
        () => textOf(page, letter),
        (text) => text === whole,
      ),
    ).toBe(whole)
  })

  test('a page is kept in one click, and still runs and speaks', async () => {
    await enter()
    await page.locator('.wic-composer-field').fill('Show me a page')
    await page.locator('.wic-composer-field').press('Enter')
    await page.getByRole('button', { name: 'Keep this page on the shelf' }).click()
    await page.getByRole('button', { name: 'Open it on the shelf' }).click()
    const open = page.locator('.wica-open-thing')
    await open.getByRole('button', { name: 'Let it run' }).click()
    const frame = open.locator('iframe').contentFrame()
    await frame.getByRole('checkbox').first().check()
    // Another name for it leaves what is ticked in it.
    const { things } = await api<{ things: ThingView[] }>(
      page,
      'GET',
      `/api/conversations/${room}/shelf`,
    )
    await api(page, 'PATCH', `/api/shelf/${things[0]!.id}`, { name: 'Errands' })
    await open.getByRole('heading', { name: 'Errands' }).waitFor()
    await Bun.sleep(300)
    expect(await frame.getByRole('checkbox').first().isChecked()).toBe(true)
    await frame.getByRole('button').click()
    await frame.getByText('Sent.').waitFor()
    await measured('page')
  })

  test('nothing a person aims at moves while a reply ends or a text changes', async () => {
    let letter = ''
    await enter(async (id) => {
      letter = (
        await api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Letter', text: LETTER })
      ).id
      await api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Plan', text: 'A plan.' })
    })
    /** Notes, on every frame, each place where what `selector` finds can be pressed. */
    const watch = (selector: string) =>
      page.evaluate((wanted) => {
        const places: Record<string, string[]> = {}
        ;(globalThis as { places?: typeof places }).places = places
        const look = () => {
          for (const it of document.querySelectorAll<HTMLElement>(wanted)) {
            if (getComputedStyle(it).visibility === 'hidden') continue
            const { x, y } = it.getBoundingClientRect()
            const at = `${Math.round(x)} ${Math.round(y)}`
            const known = (places[it.innerText.trim() || (it.getAttribute('aria-label') ?? '')] ??=
              [])
            if (known.at(-1) !== at) known.push(at)
          }
          if ((globalThis as { places?: typeof places }).places === places)
            requestAnimationFrame(look)
        }
        look()
      }, selector)
    const moved = async (names: readonly (string | RegExp)[]) => {
      const places = await page.evaluate(
        () => (globalThis as unknown as { places: Record<string, string[]> }).places,
      )
      for (const name of names)
        expect(Object.keys(places)).toContainEqual(expect.stringMatching(name))
      return Object.entries(places).filter(
        ([name, at]) => at.length > 1 && names.some((wanted) => name.match(wanted) !== null),
      )
    }

    await watch('.wica-page button')
    await page.locator('.wic-composer-field').fill('Show me a page')
    await page.locator('.wic-composer-field').press('Enter')
    await page.getByRole('button', { name: 'Keep this page on the shelf' }).waitFor()
    await Bun.sleep(1000)
    expect(await moved([/^Keep$/u, 'Close the page', 'Let it run'])).toEqual([])

    // What comes on the shelf while the person looks at it leaves the others where they are.
    await openShelf()
    await thing('Letter').waitFor()
    await watch('[data-thing]')
    await api(page, 'POST', `/api/conversations/${room}/shelf`, { name: 'Newcomer', text: 'Hi.' })
    await thing('Newcomer').waitFor()
    await Bun.sleep(300)
    expect(await moved([/Letter/u, /Plan/u])).toEqual([])

    // A longer paragraph above, then a shorter one, leave the piece under the pointer in its place.
    await thing('Letter').click()
    const aimed = page.locator('.wica-piece', { hasText: 'See you' })
    await aimed.hover()
    await watch('.wica-piece')
    for (const text of [LETTER.replace('Dear all,', 'Dear all, '.repeat(60)), LETTER]) {
      await api(page, 'PUT', `/api/shelf/${letter}/text`, {
        was: await textOf(page, letter),
        text,
        action: crypto.randomUUID(),
      })
      await Bun.sleep(1200)
    }
    expect(await moved(['See you'])).toEqual([])

    // So does what can be pressed around and inside the pieces.
    for (const name of ['Write more', 'milk']) {
      const start = `Hello.\n\n- [ ] bread\n- [ ] milk`
      const put = async (text: string) =>
        api(page, 'PUT', `/api/shelf/${letter}/text`, {
          was: await textOf(page, letter),
          text,
          action: crypto.randomUUID(),
        })
      await page.mouse.move(2, 2)
      await put(start)
      await page.locator('.wica-tick').nth(1).waitFor()
      const aim = name === 'milk' ? page.locator('.wica-tick').nth(1) : page.getByText(name)
      await aim.hover()
      const was = await top(aim)
      await put(
        start
          .replace('Hello.', 'Hello. '.repeat(90))
          .replace('- [ ] bread', '- [ ] bread\n- [ ] eggs'),
      )
      await page.locator('.wica-tick').nth(2).waitFor()
      const now = name === 'milk' ? page.locator('.wica-tick').nth(2) : aim
      expect([name, await top(now)]).toEqual([name, was])
    }
  })

  test('what is added at the edges of the open paragraph shows in it, and stays apart from it', async () => {
    let letter = ''
    await enter(async (id) => {
      letter = (
        await api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Letter', text: LETTER })
      ).id
    })
    await openShelf()
    await thing('Letter').click()
    const other = async (change: (text: string) => string) => {
      const was = await textOf(page, letter)
      await api(page, 'PUT', `/api/shelf/${letter}/text`, {
        was,
        text: change(was),
        action: crypto.randomUUID(),
      })
    }
    const field = page.locator('.wica-writing-field > textarea')
    const shows = (words: string) =>
      settledOn(
        () => field.inputValue(),
        (value) => value === words,
      )
    await page.locator('.wica-piece', { hasText: 'See you' }).click()
    await page.keyboard.press('End')
    await other((text) => text.replace('See you', 'Mind the step. See you'))
    expect(await shows('Mind the step. See you')).toBe('Mind the step. See you')
    await other((text) => `${text} soon`)
    expect(await shows('Mind the step. See you soon')).toBe('Mind the step. See you soon')
    // A paragraph put before it is drawn before it, and Backspace joins the two without losing any.
    await other((text) => text.replace('Mind the step', 'The yard is closed.\n\nMind the step'))
    await page.locator('.wica-piece', { hasText: 'The yard is closed.' }).waitFor()
    await page.keyboard.press('Home')
    await page.keyboard.press('Backspace')
    const joined = 'The yard is closed.Mind the step. See you soon'
    expect(await field.inputValue()).toBe(joined)
    await page.keyboard.press('Control+z')
    expect(await field.inputValue()).toBe('Mind the step. See you soon')
    // Its paragraph is removed: what is dictated then stands alone.
    await other((text) =>
      text.replace('\n\nMind the step. See you soon', '\n\n## End').replace('Mind the step', ''),
    )
    await other((text) => (text.includes('## End') ? text : `${text}\n\n## End`))
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
    await page.keyboard.insertText('I dictate this.')
    const held = await settledOn(
      () => textOf(page, letter),
      (text) => text.includes('I dictate this.'),
    )
    expect(held.split('\n\n')).toContain('I dictate this.')
    expect(await page.locator('.wica-text-sheet').innerText()).toContain('The yard is closed.')
  })

  test('a hand that slides while it presses still opens, and choosing words stays possible', async () => {
    await enter(async (id) => {
      await api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Letter', text: LETTER })
      await api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Plan', text: 'A plan.' })
      await api(page, 'POST', `/api/conversations/${id}/shelf/folders`, { name: 'Party' })
    })
    await openShelf()
    const slide = async (at: { x: number; y: number }, by: number) => {
      await page.mouse.move(at.x, at.y)
      await page.mouse.down()
      for (let i = 1; i <= 4; i++) await page.mouse.move(at.x + (by * i) / 4, at.y)
      await page.mouse.up()
    }
    await slide(await middle('Letter'), 14)
    await page.locator('.wica-open-thing').waitFor()
    const piece = page.locator('.wica-piece', { hasText: 'We meet on Saturday' })
    const words = (await piece.boundingBox())!
    const at = { x: words.x + 40, y: words.y + 20 }
    for (const by of [6, 14]) {
      await slide(at, by)
      await page.locator('.wica-writing-field > textarea').waitFor()
      await page.keyboard.press('Escape')
      await piece.waitFor()
    }
    await slide(at, 110)
    expect((await page.evaluate(() => getSelection()?.toString() ?? '')).length).toBeGreaterThan(3)
    expect(await page.locator('.wica-writing').count()).toBe(0)
    // Words chosen before do not take the next press.
    await slide(at, 6)
    await page.locator('.wica-writing-field > textarea').waitFor()
    await page.getByRole('button', { name: 'Back to the shelf' }).click()

    // A clear drag still puts a thing in a folder, and opens nothing.
    const [from, to] = [await middle('Plan'), await middle('Party')]
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    for (let i = 1; i <= 6; i++)
      await page.mouse.move(from.x + ((to.x - from.x) * i) / 6, from.y + ((to.y - from.y) * i) / 6)
    await page.mouse.up()
    await page.locator('.wica-folder-open [data-thing]', { hasText: 'Plan' }).waitFor()
    expect(await page.locator('.wica-open-thing').count()).toBe(0)
  })

  test('everything is done with the keyboard, and what leaves can come back', async () => {
    await enter((id) =>
      api(page, 'POST', `/api/conversations/${id}/shelf`, { name: 'Plan', text: 'A plan.' }),
    )
    await openShelf()
    const press = async (name: string | RegExp, role: 'button' | 'menuitem' = 'button') => {
      await page.getByRole(role, { name }).last().focus()
      await page.keyboard.press('Enter')
    }
    await press('Write a text')
    await page.locator('.wica-writing-field > textarea').waitFor()
    await page.keyboard.type('Bread')
    await page.keyboard.press('Escape')
    await page.locator('.wica-piece:focus').waitFor()
    await press('Back to the shelf')
    await thing('Bread').waitFor()
    await press('Put in a folder')
    for (const name of ['Bread', 'Plan']) {
      await thing(name).focus()
      await page.keyboard.press('Enter')
    }
    await measured('picking')
    await press('A new folder')
    await page.keyboard.type('Party')
    await page.keyboard.press('Enter')
    await thing('Party').waitFor()
    // A new folder opens by itself on what was put in it.
    await thing('Plan').waitFor()
    await measured('folder')
    await thing('Plan').focus()
    await page.keyboard.press('Enter')
    await press(/^Actions for Plan/u)
    await page.getByText('Take it off the shelf').focus()
    await page.keyboard.press('Enter')
    await thing('Plan').waitFor({ state: 'detached' })
    expect(
      await settledOn(
        () => page.evaluate(() => document.activeElement === document.body),
        (lost) => !lost,
      ),
    ).toBe(false)
    await press('Put it back')
    await page.locator('.wica-shelf').getByText('Plan').first().waitFor()
  })

  test('an empty shelf takes no attention, and thirty things stay easy to find', async () => {
    await enter()
    expect(await page.locator('.wica-shelf').count()).toBe(0)
    await enter(async (id) => {
      for (let i = 1; i <= 30; i++)
        await api(page, 'POST', `/api/conversations/${id}/shelf`, {
          name: `Report of the neighbourhood association number ${i}`,
          text: i === 17 ? 'The plumber came.' : 'Nothing new.',
        })
    })
    await openShelf()
    await page.locator('[data-thing]').first().waitFor()
    expect(await page.locator('[data-thing]').count()).toBe(30)
    await measured('thirty')
    await page.getByRole('searchbox', { name: 'Find on the shelf' }).fill('number 23')
    expect(await page.locator('[data-thing]').count()).toBe(1)
    await thing('number 23').click()
    await page.locator('.wica-open-thing').waitFor()
  })
})

/** Whether the whole of it is inside what holds it, and nothing lies over it. */
const inSight = (it: Locator, view: string) =>
  it.evaluate((element, holder) => {
    const box = element.getBoundingClientRect()
    const around = element.closest(holder)!.getBoundingClientRect()
    const over = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    return (
      box.top >= around.top - 1 &&
      box.bottom <= around.bottom + 1 &&
      (element.contains(over) || over?.contains(element) === true)
    )
  }, view)

describe.each([360, 1440])('far down, at %ipx', (width) => {
  let context: BrowserContext
  let page: Page
  let room = ''

  beforeEach(async () => {
    context = await browser.newContext({
      viewport: { width, height: width < 768 ? 740 : 900 },
      reducedMotion: 'reduce',
      ...(width < 768 ? { hasTouch: true, isMobile: true } : {}),
    })
    context.setDefaultTimeout(STEP_MS)
    page = await context.newPage()
    await page.goto(wica.launch)
    await api(page, 'POST', '/api/me/setup', {})
    room = (await api<{ id: string }>(page, 'POST', '/api/agents', { name: `Far ${++rooms}` })).id
  })
  afterEach(() => context.close())

  const openShelf = async () => {
    await page.goto(`${wica.url}/`)
    await page.locator(`a[href*="${room}"]`).first().click()
    await page.locator('.wica-room .wic-composer-field').waitFor()
    if (width < 768) await page.locator('[data-back-room]').click()
    await page.getByRole('tab', { name: /shelf/iu }).waitFor()
    // On a phone, the back room may open on the shelf already.
    if (!(await page.locator('.wica-shelf').isVisible()))
      await page.getByRole('tab', { name: /shelf/iu }).click()
    await page.locator('[data-thing]').first().waitFor()
  }

  test('undoing and redoing show the place they change, and mark it', async () => {
    const paragraphs = Array.from({ length: 40 }, (_, i) => `Paragraph ${i + 1} says what it says.`)
    // One list is one piece, taller than the screen.
    const list = Array.from({ length: 60 }, (_, i) => `- [ ] thing ${i + 1}`).join('\n')
    const letter = await api(page, 'POST', `/api/conversations/${room}/shelf`, {
      name: 'Long',
      text: `${paragraphs.join('\n\n')}\n\n${list}`,
    })
    await openShelf()
    await page.locator('[data-thing]', { hasText: 'Long' }).click()
    const piece = (n: number) => page.locator('.wica-piece', { hasText: `Paragraph ${n} says` })
    const field = page.locator('.wica-writing')
    await piece(2).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' More')
    await piece(40).click()
    expect(await inSight(field, '.wica-text-scroll')).toBe(true)
    await page.keyboard.press('Control+z')
    // The letters of a word are undone at once.
    await page.waitForFunction(
      () =>
        document.querySelector<HTMLTextAreaElement>('.wica-writing textarea')?.value ===
          'Paragraph 2 says what it says. ' ||
        document.querySelector<HTMLTextAreaElement>('.wica-writing textarea')?.value ===
          'Paragraph 2 says what it says.',
    )
    expect(await inSight(field, '.wica-text-scroll')).toBe(true)
    expect(await field.getAttribute('class')).toContain('wica-piece-changed')
    await piece(40).click()
    await page.keyboard.press('Control+Shift+z')
    await page.locator('.wica-writing.wica-piece-changed').waitFor()
    expect(await inSight(field, '.wica-text-scroll')).toBe(true)
    await page.keyboard.press('Escape')

    // A box far down a list, undone from the top of the text.
    await page.locator('.wica-tick').nth(50).click()
    await piece(1).scrollIntoViewIfNeeded()
    await page.locator('.wica-text-scroll').evaluate((it) => (it.scrollTop = 0))
    await page.locator('body').evaluate(() => (document.activeElement as HTMLElement).blur())
    await page.keyboard.press('Control+z')
    await page.locator('.wica-piece-changed').waitFor()
    expect(await inSight(page.locator('.wica-tick').nth(50), '.wica-text-scroll')).toBe(true)

    // What someone changed since stays, and the person reads why.
    await piece(39).click()
    await page.keyboard.press('End')
    await page.keyboard.type('Extra')
    await page.keyboard.press('Escape')
    const now = await settledOn(
      () => textOf(page, letter.id),
      (text) => text.includes('Extra'),
    )
    await api(page, 'PUT', `/api/shelf/${letter.id}/text`, {
      was: now,
      text: now.replace('Extra', 'Else'),
      action: crypto.randomUUID(),
    })
    await page.locator('.wica-piece', { hasText: 'Else' }).waitFor()
    const before = await textOf(page, letter.id)
    await page.keyboard.press('Control+z')
    await page.getByText('Your last change can no longer be undone').waitFor()
    await Bun.sleep(1200)
    expect(await textOf(page, letter.id)).toBe(before)
  })

  /** Presses where the thing is, without the scroll that Playwright may add. */
  const pressed = async (it: Locator) => {
    const box = (await it.boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 3)
  }

  test('what acts on the picked things stays in sight while sixty of them scroll', async () => {
    for (let i = 1; i <= 60; i++)
      await api(page, 'POST', `/api/conversations/${room}/shelf`, {
        name: `Report ${i}`,
        text: 'Nothing new.',
      })
    for (let i = 1; i <= 9; i++)
      await api(page, 'POST', `/api/conversations/${room}/shelf/folders`, {
        name: `Folder ${i}`,
        things: [],
      })
    await openShelf()
    const things = page.locator('[data-thing][data-kind="text"]')
    const folder = page.locator('[data-thing][data-kind="folder"]').first()
    const above = await top(folder)
    await page.getByRole('button', { name: 'Put in a folder' }).click()
    const bar = page.locator('.wica-picking')
    await bar.waitFor()
    expect(await top(folder)).toBe(above)
    for (const [at, said] of [
      [0, '1 thing picked'],
      [30, '2 things picked'],
    ] as const) {
      await things.nth(at).evaluate((it) => it.scrollIntoView({ block: 'center' }))
      const before = await top(things.nth(at))
      await pressed(things.nth(at))
      await page.getByText(said).waitFor()
      expect(await top(things.nth(at))).toBe(before)
    }
    const name = page.getByRole('button', { name: 'A new folder' })
    for (const at of [0, 30, 59]) {
      await things.nth(at).focus()
      expect(await inSight(things.nth(at), '.wica-dock-body')).toBe(true)
      expect(await inSight(name, '.wica-dock-body')).toBe(true)
    }
    expect((await bar.boundingBox())!.height).toBeLessThan(300)
    await page.getByLabel('A folder of the shelf').selectOption({ label: 'Folder 7' })
    await page.getByRole('button', { name: 'Put them there' }).click()
    await bar.waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'Folder 7, folder, 2 things' }).waitFor()
  })
})

const write = async (at: Page, piece: string, words: string, delay = 0) => {
  await at.locator('.wica-piece', { hasText: piece }).click()
  await at.keyboard.press('End')
  await at.keyboard.type(words, { delay })
}

describe('one person in several windows', () => {
  let context: BrowserContext
  let page: Page
  let room = ''
  let letter = ''

  const enter = async (at: Page, name = 'Letter') => {
    await at.goto(`${wica.url}/`)
    await at.locator(`a[href*="${room}"]`).first().click()
    await at.locator('.wica-room .wic-composer-field').waitFor()
    await at.getByRole('tab', { name: /shelf/iu }).click()
    await at.locator('.wica-shelf').waitFor()
    if (name !== '') await at.locator('[data-thing]', { hasText: name }).click()
  }

  beforeEach(async () => {
    context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
    context.setDefaultTimeout(STEP_MS)
    page = await context.newPage()
    await page.goto(wica.launch)
    await api(page, 'POST', '/api/me/setup', {})
    room = (await api<{ id: string }>(page, 'POST', '/api/agents', { name: `Eve ${++rooms}` })).id
    letter = (
      await api(page, 'POST', `/api/conversations/${room}/shelf`, { name: 'Letter', text: LETTER })
    ).id
  })
  afterEach(() => context.close())

  test('a second tab that opens the shelf leaves what the first one types alone', async () => {
    await enter(page)
    const typing = write(page, 'See you', ' alpha beta gamma delta epsilon zeta eta theta', 80)
    const other = await context.newPage()
    await enter(other, '')
    await typing
    const whole = `${LETTER} alpha beta gamma delta epsilon zeta eta theta`
    expect(
      await settledOn(
        () => textOf(page, letter),
        (text) => text === whole,
      ),
    ).toBe(whole)
    // Nothing else is on its way.
    await Bun.sleep(1500)
    expect(await textOf(page, letter)).toBe(whole)
  })

  test('two tabs closed without the network both leave their words', async () => {
    const other = await context.newPage()
    await enter(page)
    await enter(other)
    await context.setOffline(true)
    await write(page, 'Dear all', ' FIRST')
    await write(other, 'See you', ' SECOND')
    await Bun.sleep(1000)
    const last = await context.newPage()
    await page.close()
    await other.close()
    await context.setOffline(false)
    await last.goto(`${wica.url}/`)
    await enter(last)
    const both = LETTER.replace('Dear all,', 'Dear all, FIRST').replace('See you', 'See you SECOND')
    expect(
      await settledOn(
        () => textOf(last, letter),
        (text) => text === both,
      ),
    ).toBe(both)
  })

  test('two windows that write more at once make two paragraphs, which both see', async () => {
    const other = await context.newPage()
    await enter(page)
    await enter(other)
    await page.getByText('Write more').click()
    await other.getByText('Write more').click()
    await Promise.all([
      page.keyboard.type('Ada writes this here.', { delay: 60 }),
      other.keyboard.type('Bob writes that there.', { delay: 60 }),
    ])
    for (const at of [page, other]) await at.keyboard.press('Escape')
    const held = await settledOn(
      () => textOf(page, letter),
      (text) => text.includes('this here.') && text.includes('that there.'),
    )
    expect(held.split('\n\n').slice(-2).toSorted()).toEqual([
      'Ada writes this here.',
      'Bob writes that there.',
    ])
    for (const at of [page, other])
      for (const words of ['Ada writes this here.', 'Bob writes that there.'])
        await at.locator('.wica-piece', { hasText: words }).waitFor()
  })

  test('no key is lost while paragraphs come and go above the one being written', async () => {
    await enter(page)
    await page.locator('.wica-piece', { hasText: 'See you' }).click()
    await page.keyboard.press('End')
    const said = ' and this is typed without a pause while the letter changes above'
    const typing = page.keyboard.type(said, { delay: 60 })
    for (const above of ['One.\n\nTwo.\n\n', '', 'Three.\n\n']) {
      await Bun.sleep(700)
      const was = await textOf(page, letter)
      await api(page, 'PUT', `/api/shelf/${letter}/text`, {
        was,
        text: above + was.slice(was.indexOf('# A letter')),
        action: crypto.randomUUID(),
      })
    }
    await typing
    const whole = `Three.\n\n${LETTER}${said}`
    expect(
      await settledOn(
        () => textOf(page, letter),
        (text) => text === whole,
      ),
    ).toBe(whole)
  })

  test('a text erased while someone writes in it keeps their words within reach', async () => {
    await enter(page)
    await write(page, 'See you', ' soon')
    const other = await context.newPage()
    await other.goto(`${wica.url}/`)
    await api(other, 'PUT', `/api/shelf/${letter}/off`, {})
    await page.getByText('This is off the shelf').waitFor()
    await api(other, 'DELETE', `/api/shelf/${letter}`)
    await page.getByText('This text was erased.').waitFor()
    await page.keyboard.type(' and later')
    await page.getByRole('button', { name: 'Keep as new text' }).click()
    await page.getByText('This text was erased.').waitFor({ state: 'detached' })
    const { things } = await api<{ things: ThingView[] }>(
      page,
      'GET',
      `/api/conversations/${room}/shelf`,
    )
    expect(things.length).toBe(1)
    expect(await textOf(page, things[0]!.id)).toBe(`${LETTER} soon and later`)
  })

  test('boxes are ticked by keyboard, Enter can be undone, and words far in a text are found', async () => {
    const far = `${'Nothing much here. '.repeat(20)}\n\nThe plumber is called Éloïse.`
    await api(page, 'POST', `/api/conversations/${room}/shelf`, {
      name: 'List',
      text: '- [ ] bread\n- [ ] milk',
    })
    for (let i = 0; i < 8; i++)
      await api(page, 'POST', `/api/conversations/${room}/shelf`, {
        name: `Sheet ${i}`,
        text: i === 5 ? far : 'Nothing.',
      })
    await enter(page, '')
    await page.getByRole('searchbox', { name: 'Find on the shelf' }).fill('plumber eloise')
    await page.locator('[data-thing]', { hasText: 'Sheet 5' }).waitFor()
    expect(await page.locator('[data-thing]').count()).toBe(1)
    await page.getByRole('searchbox', { name: 'Find on the shelf' }).fill('')

    const list = page.locator('[data-thing]', { hasText: 'List' })
    const id = (await list.getAttribute('data-thing'))!
    await list.click()
    const read = (text: string) =>
      settledOn(
        () => textOf(page, id),
        (now) => now === text,
      )
    await page.getByRole('checkbox').nth(1).focus()
    await page.keyboard.press('Space')
    expect(await read('- [ ] bread\n- [x] milk')).toBe('- [ ] bread\n- [x] milk')
    expect(await page.evaluate(() => document.activeElement?.getAttribute('role'))).toBe('checkbox')
    await page.keyboard.press('Enter')
    expect(await read('- [ ] bread\n- [ ] milk')).toBe('- [ ] bread\n- [ ] milk')

    await page.getByRole('button', { name: 'Back to the shelf' }).click()
    await page.locator('[data-thing]', { hasText: 'Letter' }).click()
    await write(page, 'See you', ' one')
    await page.keyboard.press('Enter')
    await page.keyboard.type('two')
    for (let i = 0; i < 12; i++) await page.keyboard.press('Control+z')
    expect(await page.locator('.wica-writing-field > textarea').inputValue()).toBe('See you')
  })
})
