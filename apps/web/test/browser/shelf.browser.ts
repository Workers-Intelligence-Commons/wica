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
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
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
    expect(await moved(['Keep this page', 'Close the page', 'Let it run'])).toEqual([])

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
    if (!(await thing('Plan').isVisible())) {
      await thing('Party').focus()
      await page.keyboard.press('Enter')
    }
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
    expect(await page.locator('[data-thing]').count()).toBe(30)
    await measured('thirty')
    await page.getByRole('searchbox', { name: 'Find on the shelf' }).fill('number 23')
    expect(await page.locator('[data-thing]').count()).toBe(1)
    await thing('number 23').click()
    await page.locator('.wica-open-thing').waitFor()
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
