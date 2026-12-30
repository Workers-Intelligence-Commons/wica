// The rooms in a real browser: giving a tool by dragging with a mouse and with a finger, by a
// click and by the keyboard alone; finding words in a room; and Wica on a phone. It serves the web
// build with the demonstration Wica (test/e2e/wica.ts), which stays on this computer, and drives a
// headless Chromium.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then this file
//
// The Chromium is the one `WICA_CHROMIUM` names, else one found on the PATH (see check.ts).

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { out } from '../../scripts/out.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press, ready } from './ready.ts'

// A browser takes longer than a function; a step that waits gives up well before the test does.
setDefaultTimeout(30_000)
const STEP_MS = 5_000
/** A step of a test that loads several Wicas and pages while the other files run. */
const BUSY_MS = 15_000

const dist = out('index.html')

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''
const ids: Record<string, string> = {}

/** A signed-in page of `width` by `height`, with touch on a phone. */
async function open(width: number, height = 860): Promise<{ context: BrowserContext; page: Page }> {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  const page = await context.newPage()
  await page.goto(wica.launch)
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  return { context, page }
}

/** Calls Wica's API from the page, with its session. */
const api = (page: Page, method: string, path: string, body?: unknown) =>
  page.evaluate(
    async ([m, p, b]) => {
      const answer = await fetch(p as string, {
        method: m as string,
        headers: { 'content-type': 'application/json' },
        ...(b === undefined ? {} : { body: JSON.stringify(b) }),
      })
      const text = await answer.text()
      return { status: answer.status, body: text === '' ? null : JSON.parse(text) }
    },
    [method, path, body] as const,
  )

const toolsOf = async (page: Page, agentId: string): Promise<string[]> =>
  (await api(page, 'GET', `/api/agents/${agentId}`)).body.connectors

const noTools = async (page: Page) => {
  for (const name of ['Papers', 'Garden'])
    await api(page, 'PUT', `/api/agents/${ids[name]}/grants`, { connectors: [] })
}

const middle = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox()
  if (!box) throw new Error(`${selector} is not on the screen`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const toast = (page: Page) => page.locator('.wica-toast').first()

/** Puts off the pile of stories, so that the hall is whole. */
const later = async (page: Page) => {
  const button = page.getByRole('button', { name: 'Later', exact: true })
  await button.waitFor({ timeout: BUSY_MS })
  await press(button)
  await ready(page)
}

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('No web build: run `bun run build` in apps/web first.')
  wica = await startDemoWica('single-person')
  // The browser's home is a temporary folder, so it writes nothing in the person's.
  home = await mkdtemp(join(tmpdir(), 'wica-rooms-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
  const { context, page } = await open(1280)
  for (const name of ['Papers', 'Garden']) {
    const made = await api(page, 'POST', '/api/agents', { name })
    ids[name] = made.body.id
  }
  for (const name of ['notion', 'calendar']) {
    const made = await api(page, 'POST', '/api/connectors', {
      name,
      url: `https://${name}.invalid/mcp`,
    })
    expect(made.status).toBe(201)
    ids[name] = made.body.id
  }
  // Words to find, written by the person.
  await api(page, 'POST', `/api/conversations/${ids.Papers}/messages`, {
    parts: [{ type: 'text', text: 'Find my Résumé and the receipt for the shed.' }],
  })
  // Its reply is over before any test: one that came later would be news in the hall of another.
  await page.goto(`${wica.url}/a/${ids.Papers}`)
  await page.getByText('the page shows the text as it arrives.').waitFor({ timeout: BUSY_MS })
  await page.getByRole('button', { name: 'Stop' }).waitFor({ state: 'detached' })
  await context.close()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

describe('giving a tool to a Wicamarade', () => {
  test('by dragging it with a mouse onto its door in the hall', async () => {
    const { context, page } = await open(1280)
    await noTools(page)
    await page.getByRole('button', { name: 'Give a tool to a Wicamarade' }).click()
    const from = await middle(page, '[role="button"][aria-label^="notion:"]')
    const to = await middle(page, `.wica-doors [data-gift-to="${ids.Papers}"]`)
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    for (let i = 1; i <= 10; i++)
      await page.mouse.move(
        from.x + ((to.x - from.x) * i) / 10,
        from.y + ((to.y - from.y) * i) / 10,
      )
    // The tool follows the pointer, and the door under it lights up.
    await expect(page.locator('.wica-ghost').textContent()).resolves.toBe('notion')
    await expect(page.locator('[data-gift-over]').getAttribute('data-gift-name')).resolves.toBe(
      'Papers',
    )
    await page.mouse.up()
    await expect(toast(page).textContent()).resolves.toContain(
      'Papers gets notion from your next message',
    )
    expect(await toolsOf(page, ids.Papers!)).toEqual([ids.notion!])
    expect(await page.locator('.wica-ghost').count()).toBe(0)
    await context.close()
  })

  test('by dragging it with a finger onto its row in the hall of a phone', async () => {
    const { context, page } = await open(390)
    await noTools(page)
    await page.getByRole('button', { name: 'Give a tool to a Wicamarade' }).click()
    // The rows stand where they stay once each says the last thing said in its room.
    await page
      .locator(`.wica-side-hall [data-gift-to="${ids.Papers}"]`, { hasText: 'You said' })
      .waitFor()
    const from = await middle(page, '[role="button"][aria-label^="calendar:"]')
    const to = await middle(page, `.wica-side-hall [data-gift-to="${ids.Garden}"]`)
    const cdp = await context.newCDPSession(page)
    const touch = (type: string, at?: { x: number; y: number }) =>
      cdp.send('Input.dispatchTouchEvent', { type: type as never, touchPoints: at ? [at] : [] })
    await touch('touchStart', from)
    for (let i = 1; i <= 10; i++)
      await touch('touchMove', {
        x: from.x + ((to.x - from.x) * i) / 10,
        y: from.y + ((to.y - from.y) * i) / 10,
      })
    await touch('touchEnd')
    await expect(toast(page).textContent()).resolves.toContain('Garden gets calendar')
    expect(await toolsOf(page, ids.Garden!)).toEqual([ids.calendar!])
    await context.close()
  })

  test('by a click on the tool, then on the Wicamarade', async () => {
    const { context, page } = await open(1280)
    await noTools(page)
    await page.getByRole('button', { name: 'Give a tool to a Wicamarade' }).click()
    await page.getByRole('button', { name: /^notion:/ }).click()
    // The choice opens under the tool, not wherever a box around the tray would put it.
    const tool = (await page.getByRole('button', { name: /^notion:/ }).boundingBox())!
    const choice = (await page.getByRole('dialog', { name: 'Give notion to' }).boundingBox())!
    expect(Math.abs(choice.y - (tool.y + tool.height))).toBeLessThan(24)
    await page
      .getByRole('dialog', { name: 'Give notion to' })
      .getByRole('button', { name: 'Garden' })
      .click()
    await expect(toast(page).textContent()).resolves.toContain('Garden gets notion')
    expect(await toolsOf(page, ids.Garden!)).toEqual([ids.notion!])
    // Opened again, the choice shows that Garden uses it, and a press takes it back.
    await page.getByRole('button', { name: /^notion:/ }).click()
    const has = page
      .getByRole('dialog', { name: 'Give notion to' })
      .getByRole('button', { name: 'Garden uses notion: take it back' })
    await expect(has.getAttribute('aria-pressed')).resolves.toBe('true')
    await context.close()
  })

  test('by the keyboard alone', async () => {
    const { context, page } = await open(1280)
    await noTools(page)
    await page.getByRole('button', { name: 'Give a tool to a Wicamarade' }).focus()
    await page.keyboard.press('Enter')
    await page.getByRole('button', { name: /^notion:/ }).waitFor()
    // Tab reaches the tray's first tool, Enter opens the choice and moves the focus into it.
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab')
      const at = await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))
      if (at?.startsWith('notion:') || at?.startsWith('calendar:')) break
    }
    const tool = (await page.evaluate(() => document.activeElement?.getAttribute('aria-label')))!
    await page.keyboard.press('Space')
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe('Papers')
    await page.keyboard.press('Enter')
    const name = tool.split(':')[0]!
    await expect(toast(page).textContent()).resolves.toContain(`Papers gets ${name}`)
    expect(await toolsOf(page, ids.Papers!)).toEqual([ids[name]!])
    await context.close()
  })

  test('in its room: a press gives it and takes it back, and a drop on the wall gives it', async () => {
    const { context, page } = await open(1024)
    await noTools(page)
    await page.goto(`${wica.url}/local/${ids.Papers}`)
    await page.getByRole('button', { name: 'Actions for Papers' }).click()
    await page.getByRole('button', { name: 'Give it a tool' }).click()
    await page.getByRole('button', { name: /^calendar: press to give/ }).click()
    await expect(
      page.getByRole('button', { name: /^calendar: Papers uses it/ }).getAttribute('aria-pressed'),
    ).resolves.toBe('true')
    expect(await toolsOf(page, ids.Papers!)).toEqual([ids.calendar!])
    await page.getByRole('button', { name: /^calendar: Papers uses it/ }).click()
    await page.getByRole('button', { name: /^calendar: press to give/ }).waitFor()
    expect(await toolsOf(page, ids.Papers!)).toEqual([])
    const from = await middle(page, '[role="button"][aria-label^="notion:"]')
    const wall = await page.locator('[role="banner"][data-gift-to]').boundingBox()
    await page.mouse.move(from.x, from.y)
    await page.mouse.down()
    await page.mouse.move(from.x + 20, from.y - 20)
    await page.mouse.move(wall!.x + wall!.width / 2, wall!.y + 24)
    await page.mouse.up()
    await page.getByRole('button', { name: /^notion: Papers uses it/ }).waitFor()
    expect(await toolsOf(page, ids.Papers!)).toEqual([ids.notion!])
    await context.close()
  })
})

describe('finding words in a room', () => {
  for (const width of [1280, 360]) {
    test(`marks every match and moves between them, at ${width} pixels`, async () => {
      const { context, page } = await open(width)
      await page.goto(`${wica.url}/local/${ids.Papers}`)
      await page.getByText('the receipt for the shed').first().waitFor()
      await page.keyboard.press('Control+f')
      const field = page.getByRole('textbox', { name: 'Find in this conversation' })
      await expect(field.evaluate((e) => e === document.activeElement)).resolves.toBe(true)
      // Whatever its case and its accents.
      await field.fill('RESUME')
      const count = page.locator('.wica-find-count')
      expect(await count.textContent()).toMatch(/^1 of \d+$/u)
      expect(
        await page.evaluate(() =>
          [
            ...(CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get(
              'wica-find-now',
            )!,
          ].map((range) => range.toString()),
        ),
      ).toEqual(['Résumé'])
      await field.fill('e')
      const all = Number((await count.textContent())!.split(' of ')[1])
      expect(all).toBeGreaterThan(3)
      const marks = () =>
        page.evaluate(() => [
          (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('wica-find')
            ?.size,
          (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get(
            'wica-find-now',
          )?.size,
        ])
      expect(await marks()).toEqual([all, 1])
      const first = await count.textContent()
      await field.press('Enter')
      expect(await count.textContent()).not.toBe(first)
      await field.press('Shift+Enter')
      expect(await count.textContent()).toBe(first)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await field.press('Escape')
      expect(await page.locator('.wica-find').count()).toBe(0)
      expect(await marks()).toEqual([undefined, undefined])
      await expect(
        page.evaluate(() => document.activeElement?.getAttribute('aria-label')),
      ).resolves.toBe('Find in this conversation (Ctrl+F)')
      await context.close()
    })
  }
})

describe('Wica on a phone', () => {
  test('the hall is the list of rooms, under the top bar', async () => {
    const { context, page } = await open(360)
    const list = page.locator('[role="main"] [role="navigation"][aria-label^="Rooms of"]')
    await list.getByRole('link', { name: /^Papers/ }).waitFor()
    expect(await page.locator('[role="navigation"][aria-label="Everywhere"]').count()).toBe(1)
    // With one organization nothing follows Home in the top bar, so no line sets it apart.
    expect(await page.locator('.wica-rail-sep').count()).toBe(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await context.close()
  })

  test('a room takes the whole screen, its toast under its name, its back room a sheet', async () => {
    const { context, page } = await open(360)
    await page.goto(`${wica.url}/local/${ids.Papers}`)
    await page.getByRole('heading', { level: 1, name: 'Papers' }).waitFor()
    expect(await page.locator('[role="navigation"][aria-label="Everywhere"]').count()).toBe(0)
    expect(await page.getByRole('link', { name: /^Back to Home/ }).count()).toBe(1)
    // A toast, from giving a tool.
    await page.getByRole('button', { name: 'Actions for Papers' }).click()
    await page.getByRole('button', { name: 'Give it a tool' }).click()
    await page.getByRole('button', { name: /^calendar: (press|Papers)/ }).click()
    await toast(page).waitFor()
    const name = await page.getByRole('heading', { level: 1, name: 'Papers' }).boundingBox()
    const shown = await toast(page).boundingBox()
    expect(shown!.y).toBeGreaterThanOrEqual(name!.y + name!.height)
    await page.getByRole('button', { name: 'Open the back room' }).click()
    const sheet = await page.locator('.wica-dock-open').boundingBox()
    expect(sheet).toEqual({ x: 0, y: 0, width: 360, height: 860 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    await context.close()
  })
})

describe('talking in a room', () => {
  test('a message the person sends brings the conversation to its end, and the reply with it', async () => {
    const { context, page } = await open(1280, 700)
    const made = await api(page, 'POST', '/api/agents', { name: 'Letters' })
    // A letter of many short lines, which the demonstration model says back word by word.
    const long = Array.from({ length: 30 }, (_, i) => `Line${i + 1}`).join('\n\n')
    await api(page, 'POST', `/api/conversations/${made.body.id}/messages`, {
      parts: [{ type: 'text', text: long }],
    })
    await page.goto(`${wica.url}/a/${made.body.id}`)
    const log = page.getByRole('log', { name: 'Conversation' })
    await log
      .getByText('This answer comes from the demonstration model')
      .waitFor({ timeout: 15_000 })
    // The person scrolled back up to read the letter.
    await log.evaluate((list) => {
      list.scrollTop = 0
      list.dispatchEvent(new Event('scroll'))
    })
    await page.getByRole('textbox', { name: 'Message' }).fill('Hello again')
    await page.keyboard.press('Enter')
    await log.getByText('You said: Hello again').waitFor({ timeout: 15_000 })
    await log.locator('[aria-busy]').waitFor({ state: 'detached', timeout: 15_000 })
    await page.waitForTimeout(600)
    const left = await log.evaluate(
      (list) => list.scrollHeight - list.scrollTop - list.clientHeight,
    )
    expect(left).toBeLessThan(40)
    await context.close()
  })
})

describe('the whole conversation in the back room', () => {
  test.each([1280, 360])(
    'says at its top how much the conversation used, at %ipx',
    async (width) => {
      const { context, page } = await open(width)
      await newRoom(page, `Counted ${width}`)
      // The demonstration model reports what a provider would when it is asked about units.
      await say(page, 'How many units did this use?')
      await page.getByText('You said: How many units did this use?').waitFor({ timeout: 15_000 })
      await page.getByText('This answer comes from the demonstration model').waitFor()
      await page
        .getByRole('button', { name: 'Open the back room' })
        .click()
        .catch(() => undefined)
      await page.getByRole('tab', { name: 'The whole conversation, to copy or download' }).click()
      const used = page.locator('.wica-md-used')
      await used.waitFor()
      expect(await used.textContent()).toBe('1,580 units used in all: 1,500 read and 80 written.')
      // It stands above the copy and download buttons, which come before the text.
      const [top, actions] = [
        await used.boundingBox(),
        await page.locator('.wica-md-actions').boundingBox(),
      ]
      expect(top!.y + top!.height).toBeLessThanOrEqual(actions!.y)
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      )
      await context.close()
    },
  )
})

/** Goes into the room of a new Wicamarade, and answers its id. */
async function newRoom(page: Page, name: string): Promise<string> {
  const made = await api(page, 'POST', '/api/agents', { name })
  expect(made.status).toBe(201)
  await page.goto(`${wica.url}/a/${made.body.id}`)
  await page.getByRole('textbox', { name: 'Message' }).waitFor()
  return made.body.id
}

const say = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.keyboard.press('Enter')
}

/** Whether the whole of an element is in sight in the conversation, not under its edges. */
const inSight = (page: Page, selector: string) =>
  page
    .locator(selector)
    .last()
    .evaluate((element) => {
      const box = element.getBoundingClientRect()
      const list = element.closest('.wic-messages')!.getBoundingClientRect()
      return box.top >= list.top - 1 && box.bottom <= list.bottom + 1
    })

describe('what the person writes', () => {
  test('waits in the field of its room when they leave, and goes once it is sent', async () => {
    const { context, page } = await open(1280)
    const id = await newRoom(page, 'Drafts')
    const field = page.getByRole('textbox', { name: 'Message' })
    await field.fill('Half a thought')
    await page.goto(wica.url)
    await page.goto(`${wica.url}/a/${id}`)
    await field.waitFor()
    expect(await field.inputValue()).toBe('Half a thought')
    await field.press('Enter')
    await page.getByText('You said: Half a thought').waitFor({ timeout: 15_000 })
    await page.reload()
    await field.waitFor()
    expect(await field.inputValue()).toBe('')
    await context.close()
  })

  test('is shown as sent while the Wicamarade still works, then once only, with what was stopped', async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Waiting')
    await say(page, Array.from({ length: 400 }, (_, i) => `word${i}`).join(' '))
    const log = page.getByRole('log', { name: 'Conversation' })
    await log.getByText('You said: word0').waitFor({ timeout: 15_000 })
    await say(page, 'And the tea?')
    const second = page.locator('.wic-message-user', { hasText: 'And the tea?' })
    await page.locator('.wica-not-read').waitFor()
    expect(await second.count()).toBe(1)
    await page
      .getByRole('button', { name: /^Stop Waiting/ })
      .first()
      .click()
    await page.locator('.wica-not-read').waitFor({ state: 'detached', timeout: 15_000 })
    expect(await second.count()).toBe(1)
    // What was written before the stop stays on the page.
    expect(
      await page.locator('.wic-message-assistant', { hasText: 'You said: word0' }).count(),
    ).toBe(1)
    await context.close()
  })

  test('can be edited: the pencil is under the pointer, and Escape gives the focus back to it', async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Pencil')
    await say(page, 'Hello')
    await page.getByText('You said: Hello').waitFor({ timeout: 15_000 })
    const message = page.locator('.wic-message-user').first()
    await message.hover()
    // A real click, which fails when anything stands over the pencil or cuts it.
    await message.getByRole('button', { name: 'Edit this message' }).click()
    const field = page.locator('.wica-edit textarea')
    await field.waitFor()
    expect(await field.evaluate((e) => e === document.activeElement)).toBe(true)
    await page.keyboard.press('Escape')
    await page.locator('.wica-edit').waitFor({ state: 'detached' })
    // The focus moves once the pencil is drawn again, a frame after the field is gone.
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-label') === 'Edit this message',
      undefined,
      { timeout: 2_000 },
    )
    await context.close()
  })
})

describe('the keyboard alone', () => {
  test('reaches the message field in one step past the lists', async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Keys')
    await page.getByRole('button', { name: 'Go to the message field' }).focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-label') === 'Message',
    )
    // The top of the room, with "Share", is the next way past the lists.
    await page.getByRole('button', { name: 'Go to the message field' }).focus()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Enter')
    let presses = 0
    for (; presses < 10; presses++) {
      await page.keyboard.press('Tab')
      if ((await page.locator(':focus').textContent())?.includes('Share')) break
    }
    expect(presses).toBeLessThan(10)
    await context.close()
  })
})

describe('the keyboard alone in the hall', () => {
  for (const width of [1440, 360])
    test(`reaches what waits in one step past the lists, at ${width} pixels`, async () => {
      const { context, page } = await open(width, 740)
      const id = await newRoom(page, `Hall keys ${width}`)
      await say(page, 'Use the tool')
      await page.locator('.wic-question', { hasText: 'May it use the tool' }).waitFor()
      await page.goto(wica.url)
      await page.locator('.wica-pile').waitFor()
      // The first stop of the page, as in a room: a way past the rail, the lists and the doors.
      await page.keyboard.press('Tab')
      expect(
        await page.evaluate(() => (document.activeElement as HTMLElement).textContent?.trim()),
      ).toBe('Go to what waits for you')
      await page.keyboard.press('Enter')
      // The focus is on the button of the pile, which opens the first story on its name.
      await page.waitForFunction(() => document.activeElement?.closest('.wica-pile') != null)
      await ready(page)
      await page.keyboard.press('Enter')
      await page.waitForFunction(() => document.activeElement?.matches('.wica-story-name'))
      await page.keyboard.press('Escape')
      await page.waitForFunction(() => document.activeElement?.closest('.wica-pile') != null)
      // What this test asked for does not stay waiting for the tests that follow.
      await page.goto(`${wica.url}/a/${id}`)
      await page.getByRole('button', { name: 'Refuse once', exact: true }).click()
      await page.locator('.wic-question').waitFor({ state: 'detached' })
      await context.close()
    })
})

describe('the keyboard alone in the hall, before what waits is ready', () => {
  test('reaches the request whose answers Wica still checks, at 1440 pixels', async () => {
    const { context, page } = await open(1440, 740)
    const id = await newRoom(page, 'Hall keys early')
    await say(page, 'Use the tool')
    await page.locator('.wic-question', { hasText: 'May it use the tool' }).waitFor()
    await page.goto(wica.url)
    await later(page)
    await page.locator('.wica-focal .wic-question').waitFor()
    // While Wica checks what a request allows, its answers wait, disabled; a busy computer makes
    // that moment long enough for a person to press the way past the lists.
    await page.evaluate(() => {
      for (const button of document.querySelectorAll<HTMLButtonElement>('.wica-focal button'))
        button.disabled = true
    })
    await page.getByRole('button', { name: 'Go to what waits for you' }).focus()
    await page.keyboard.press('Enter')
    await page.waitForFunction(
      () => document.activeElement?.closest('.wica-main .wica-focal') != null,
    )
    await page.goto(`${wica.url}/a/${id}`)
    await page.getByRole('button', { name: 'Refuse once', exact: true }).click()
    await page.locator('.wic-question').waitFor({ state: 'detached' })
    await context.close()
  })
})

const PERMISSIONS = '/api/settings/permissions'
const setNotes = (page: Page, path: string, answer: string) =>
  api(page, 'PUT', path, { action: 'write_note', answer })

/** Presses “Always allow”, and accepts what YOLO means where Wica had not said it yet. */
const allowForGood = async (page: Page) => {
  const sheet = page.locator('.wic-question')
  const { warned } = (await api(page, 'GET', PERMISSIONS)).body as { warned: boolean }
  await sheet.getByRole('button', { name: 'Always allow' }).click()
  if (!warned) await page.getByRole('button', { name: 'Turn YOLO on' }).click()
}

describe('a request of a Wicamarade', () => {
  for (const width of [1280, 360])
    test(`is whole in sight, and one click refuses it, at ${width} pixels`, async () => {
      const { context, page } = await open(width, 740)
      await newRoom(page, `Asking${width}`)
      await say(page, 'Use the tool')
      await page.getByRole('button', { name: 'Refuse once', exact: true }).waitFor()
      await page.waitForTimeout(400)
      expect(await inSight(page, '.wic-question .wic-btn')).toBe(true)
      // The same four answers show at every width, each large enough for a finger.
      for (const name of ['Allow once', 'Refuse once', 'Always allow', 'Always refuse']) {
        const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!
        expect(box.width).toBeGreaterThanOrEqual(44)
        expect(box.height).toBeGreaterThanOrEqual(44)
      }
      await page.getByRole('button', { name: 'Refuse and say why' }).click()
      await page.waitForTimeout(400)
      expect(await inSight(page, '.wic-question .wic-btn')).toBe(true)
      await page.getByRole('button', { name: 'Back', exact: true }).click()
      await page.getByRole('button', { name: 'Refuse once', exact: true }).click()
      await page.locator('.wic-question').waitFor({ state: 'detached' })
      await context.close()
    })

  test('can be allowed for good from it, which names what it allows and asks no more', async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Notebook')
    await say(page, 'Use the tool')
    const sheet = page.locator('.wic-question')
    await allowForGood(page)
    await sheet.waitFor({ state: 'detached' })
    await toast(page).getByText('change it in Settings, under Permissions').waitFor()
    await page.getByText('Done. The tool answered: Noted').first().waitFor({ timeout: 15_000 })
    await say(page, 'Use the tool once more')
    await page.getByText('Done. The tool answered: Noted').nth(1).waitFor({ timeout: 15_000 })
    expect(await sheet.count()).toBe(0)
    // Where the toast says, the answer stays once the toast is gone, and can be changed.
    await page.goto(`${wica.url}/settings`)
    await page.getByRole('link', { name: 'Permissions', exact: true }).first().click()
    await page.getByRole('button', { name: 'What they do in Wica, one by one' }).click()
    const kept = page.getByRole('radiogroup', { name: 'Write note' })
    expect(await kept.getByRole('radio', { name: 'YOLO' }).isChecked()).toBe(true)
    // The other tests of this file are asked about the tool again.
    await kept.getByRole('radio', { name: /^As above/u }).click()
    await kept.waitFor({ state: 'detached' })
    await context.close()
  })

  test('says in a toast what "Always allow" set, whose Undo takes back that alone', async () => {
    const { context, page } = await open(1280)
    await setNotes(page, PERMISSIONS, 'ask')
    const answers = async () =>
      ((await api(page, 'GET', PERMISSIONS)).body as { permissions: unknown }).permissions
    const before = await answers()
    await newRoom(page, 'Undone')
    await say(page, 'Use the tool')
    const sheet = page.locator('.wic-question')
    await allowForGood(page)
    const told = toast(page)
    await told.getByText('“Write note” is now on YOLO for your Wicamarades').waitFor()
    await page.getByText('Done. The tool answered: Noted').first().waitFor({ timeout: 15_000 })
    await told.getByRole('button', { name: 'Undo' }).click()
    await told.waitFor({ state: 'detached' })
    expect(await answers()).toEqual(before)
    // The toast stays in the room's notices, and the next call is asked about again.
    await page.getByRole('tab', { name: 'What Wica told you here' }).click()
    await page
      .locator('.wica-step-text', { hasText: '“Write note” is now on YOLO for your Wicamarades' })
      .waitFor()
    await say(page, 'Use the tool once more')
    await sheet.getByRole('button', { name: 'Refuse once', exact: true }).click()
    await sheet.waitFor({ state: 'detached' })
    await setNotes(page, PERMISSIONS, 'above')
    await context.close()
  })

  test('can be refused for good from it, and is then refused without asking', async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Refused')
    await say(page, 'Use the tool')
    const sheet = page.locator('.wic-question')
    await sheet.getByRole('button', { name: 'Always refuse' }).click()
    await sheet.waitFor({ state: 'detached' })
    const { permissions } = (await api(page, 'GET', PERMISSIONS)).body as {
      permissions: readonly { on: unknown; answer: string }[]
    }
    expect(permissions).toContainEqual(
      expect.objectContaining({ on: { action: 'write_note' }, answer: 'no' }),
    )
    await setNotes(page, PERMISSIONS, 'above')
    await context.close()
  })

  test('offers no "Always allow" while this Wica still asks about the tool', async () => {
    const { context, page } = await open(1280)
    const instance = '/api/admin/instance/permissions'
    expect((await setNotes(page, instance, 'ask')).status).toBe(200)
    try {
      await newRoom(page, 'Asked above')
      await say(page, 'Use the tool')
      const sheet = page.locator('.wic-question')
      // Once Wica said which ways there are, every button can be pressed.
      await sheet
        .getByRole('button', { name: 'Allow once', exact: true })
        .and(page.locator(':enabled'))
        .waitFor()
      expect(await sheet.getByRole('button', { name: /^Always allow/u }).count()).toBe(0)
      await sheet.getByRole('button', { name: 'Refuse once', exact: true }).click()
      await sheet.waitFor({ state: 'detached' })
    } finally {
      await setNotes(page, instance, 'above')
    }
    await context.close()
  })

  test('its crab wears a bandana wherever it shows, as long as it goes ahead without asking', async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Daring')
    const id = new URL(page.url()).pathname.split('/').at(-1)!
    const worn = page.locator('.wica-crab-bandana').first()
    const answer = (is: string) => api(page, 'PUT', `/api/agents/${id}/permissions`, { answer: is })
    expect((await answer('yolo')).status).toBe(200)
    await page.reload()
    await worn.waitFor({ state: 'attached' })
    expect((await answer('above')).status).toBe(200)
    await page.reload()
    await page.locator('.wica-crab').first().waitFor()
    await page.waitForLoadState('networkidle')
    expect(await worn.count()).toBe(0)
    await context.close()
  })

  test('sets a request aside with a sentence, which allows nothing, and the conversation says so', async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Hushed')
    await say(page, 'Use the tool')
    const sheet = page.locator('.wic-question', { hasText: 'May it use the tool' })
    await sheet.waitFor()
    // The field does not say that words answer it, as it says for a question: only a button does.
    expect(await page.getByRole('textbox', { name: 'Message' }).getAttribute('placeholder')).toBe(
      'Or write something else',
    )
    await say(page, 'Yes, go ahead')
    // The sentence ended the wait at once: the request is gone, and nothing says it still waits.
    await sheet.waitFor({ state: 'detached' })
    expect(await page.locator('.wica-not-read').count()).toBe(0)
    // The demonstration model does not make the call again: it answers the sentence, as it does any.
    await page.locator('.wic-message-assistant', { hasText: 'You said: Yes, go ahead' }).waitFor()
    // The call was not made, and the work of the turn says why.
    expect(await page.getByText('The tool answered').count()).toBe(0)
    await page.locator('button.wic-work-line').first().click()
    await page.getByText('you wrote instead of answering').waitFor()
    expect(await page.getByText('you refused it').count()).toBe(0)
    await context.close()
  })

  test('tells a sentence sent while a request that always asks waits that it is read after the answer', async () => {
    const { context, page } = await open(1280)
    const id = await newRoom(page, 'Always asked')
    // Erasing for good always needs the person's own answer, whatever they write.
    await say(page, `use erase_conversation {"conversation":"${id}"}`)
    const sheet = page.locator('.wic-question')
    await sheet.waitFor()
    expect(await page.getByRole('textbox', { name: 'Message' }).getAttribute('placeholder')).toBe(
      'Or write something else',
    )
    await say(page, 'Yes, go ahead')
    const note = page.locator('.wica-not-read')
    await note.waitFor()
    expect(await note.textContent()).toBe('Sent. Always asked reads it once you answer above.')
    // Wica stored the sentence long ago: the note stays for as long as the request waits.
    await page.waitForTimeout(2_000)
    expect(await note.count()).toBe(1)
    expect(await sheet.isVisible()).toBe(true)
    await sheet.getByRole('button', { name: 'Refuse once', exact: true }).click()
    await note.waitFor({ state: 'detached' })
    await context.close()
  })

  test("takes an answer in the person's own words from the composer", async () => {
    const { context, page } = await open(1280)
    await newRoom(page, 'Days')
    await say(page, 'Please ask')
    await page.locator('.wic-question').waitFor()
    await say(page, 'Neither, Sunday')
    await page.getByText('The tool answered: Neither, Sunday').waitFor({ timeout: 15_000 })
    await context.close()
  })
})

describe('a room at 360 pixels', () => {
  for (const pointer of ['a finger', 'a mouse'] as const)
    test(`keeps Allow and Refuse of a request of several fields above the message field, with ${pointer}`, async () => {
      const context = await browser.newContext({
        viewport: { width: 360, height: 740 },
        ...(pointer === 'a finger' ? { hasTouch: true, isMobile: true } : {}),
      })
      context.setDefaultTimeout(STEP_MS)
      const page = await context.newPage()
      await page.goto(wica.launch)
      await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
      await newRoom(page, `Vault with ${pointer}`)
      await say(page, 'Use the vault')
      const sheet = page.locator('.wic-question')
      await sheet.getByText('hidden by Wica').waitFor({ timeout: 15_000 })
      await page.waitForTimeout(600)
      // The request sends two things, so it is tall.
      expect(await sheet.locator('.wica-sent > *').count()).toBeGreaterThanOrEqual(2)
      const composer = (await page.locator('.wic-composer').boundingBox())!
      for (const name of ['Allow once', 'Refuse once']) {
        const button = sheet.getByRole('button', { name, exact: true })
        expect(await inSight(page, `.wic-question .wic-btn:text-is("${name}")`)).toBe(true)
        expect(
          (await button.boundingBox())!.y + (await button.boundingBox())!.height,
        ).toBeLessThanOrEqual(composer.y)
      }
      await press(sheet.getByRole('button', { name: 'Refuse once', exact: true }))
      await sheet.waitFor({ state: 'detached' })
      await context.close()
    })

  test('shows a request of several fields with one red and one ink button, and its other ways in sight, each on one line', async () => {
    const { context, page } = await open(360, 740)
    await newRoom(page, 'Vault ways')
    await say(page, 'Use the vault')
    const sheet = page.locator('.wic-question')
    await sheet.getByText('hidden by Wica').waitFor({ timeout: 15_000 })
    await sheet
      .getByRole('button', { name: 'Allow once', exact: true })
      .and(page.locator(':enabled'))
      .waitFor()
    await page.waitForTimeout(600)
    expect(await sheet.locator('.wica-sent > *').count()).toBeGreaterThanOrEqual(2)
    // The focal point: one red button and one ink one, Allow then Refuse.
    const filled = await sheet
      .locator('.wic-btn-primary, .wic-btn-ink')
      .evaluateAll((all) =>
        all.map((b) => [b.className.includes('primary') ? 'red' : 'ink', b.textContent]),
      )
    expect(filled).toEqual([
      ['red', 'Allow once'],
      ['ink', 'Refuse once'],
    ])
    // The four answers stand above the composer (ADR 0096).
    const composer = (await page.locator('.wic-composer').boundingBox())!
    for (const name of ['Allow once', 'Refuse once', 'Always allow', 'Always refuse']) {
      const box = (await sheet.getByRole('button', { name, exact: true }).boundingBox())!
      expect(box.y + box.height).toBeLessThanOrEqual(composer.y)
    }
    for (const name of ['Always allow', 'Always refuse', 'Refuse and say why']) {
      const row = sheet.getByRole('button', { name, exact: true })
      await row.scrollIntoViewIfNeeded()
      // Nothing covers it, and its words keep to one line.
      expect(
        await row.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
          const range = document.createRange()
          range.selectNodeContents(element)
          const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
          return [element.contains(at), lines.size]
        }),
      ).toEqual([true, 1])
    }
    await page.getByRole('button', { name: 'Refuse and say why', exact: true }).click()
    await page.getByRole('textbox', { name: /^Why/u }).waitFor()
    await page.waitForTimeout(400)
    expect(await inSight(page, '.wic-question .wic-btn')).toBe(true)
    await sheet.getByRole('button', { name: 'Refuse', exact: true }).click()
    await sheet.waitFor({ state: 'detached' })
    await context.close()
  })

  for (const width of [360, 1440]) {
    test(`draws the crab of a waiting turn inside the conversation's scroll area, clear of the wall, when the conversation is scrolled, at ${width} pixels`, async () => {
      const { context, page } = await open(width, 740)
      await newRoom(page, `Wall crab ${width}`)
      await say(page, 'Use the tool')
      await page
        .locator('.wic-question')
        .getByRole('button', { name: 'Allow once', exact: true })
        .waitFor()
      await page.waitForTimeout(600)
      const list = page.locator('.wic-messages')
      // Scrolled to the end, where the room has most to cover.
      await list.evaluate((element) => {
        element.scrollTop = element.scrollHeight
      })
      await page.waitForTimeout(300)
      const { scrollable, area, crab, wall } = await page.evaluate(() => {
        const [messages, figure, header] = [
          document.querySelector('.wic-messages')!,
          document.querySelector('.wic-turn-figure svg')!,
          document.querySelector('.wica-wall')!,
        ]
        const [within, drawn, above] = [messages, figure, header].map((element) => {
          const { top, bottom } = element.getBoundingClientRect()
          return { top, bottom }
        }) as [
          { top: number; bottom: number },
          { top: number; bottom: number },
          { top: number; bottom: number },
        ]
        return {
          scrollable: messages.scrollHeight > messages.clientHeight,
          area: within,
          crab: drawn,
          wall: above,
        }
      })
      expect(scrollable).toBe(true)
      // The turn may be taller than the room: what is scrolled away is cut, never drawn on the wall.
      expect(area.top).toBeGreaterThanOrEqual(wall.bottom - 1)
      expect(crab.bottom).toBeLessThanOrEqual(area.bottom)
      expect(
        await page.evaluate(() => {
          const figure = document.querySelector('.wic-turn-figure')!
          const room = document.querySelector('.wic-messages')!
          const box = figure.getBoundingClientRect()
          const at = document.elementFromPoint(
            box.left + box.width / 2,
            room.getBoundingClientRect().top - 4,
          )
          return figure.contains(at) || getComputedStyle(room).overflowY === 'visible'
        }),
      ).toBe(false)
      await context.close()
    })
  }

  for (const width of [360, 1440]) {
    test(`keeps the crab of a turn that works for long clear of the wall, at ${width} pixels`, async () => {
      const { context, page } = await open(width, 740)
      await newRoom(page, `Long work ${width}`)
      await say(page, 'Sort the dozens')
      // Long enough for the work to fill the room and scroll under the wall.
      await page.locator('.wic-work-steps > li').nth(9).waitFor({ timeout: 30_000 })
      // The person scrolls up with the mouse wheel until the turn begins at the top of the room. A
      // jump of the scroll position is no such move: while the work grows, the room may take it for
      // its own resizing and follow the end again.
      const list = page.locator('.wic-messages')
      const away = () =>
        list.evaluate(
          (e) =>
            e.querySelector('.wic-turn-figured')!.getBoundingClientRect().top -
            e.getBoundingClientRect().top,
        )
      const area = (await list.boundingBox())!
      await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2)
      for (let tries = 0; (await away()) < 0; tries++) {
        expect(tries).toBeLessThan(100)
        await page.mouse.wheel(0, -120)
        await page.waitForTimeout(50)
      }
      // What the last notch passed over, the person scrolls back down.
      await page.mouse.wheel(0, Math.round(await away()))
      await page.waitForTimeout(300)
      const {
        crab,
        area: inside,
        wall,
      } = await page.evaluate(() => {
        const [figure, messages, header] = [
          '.wic-turn-figure svg',
          '.wic-messages',
          '.wica-wall',
        ].map((selector) => document.querySelector(selector)!.getBoundingClientRect()) as [
          DOMRect,
          DOMRect,
          DOMRect,
        ]
        return {
          crab: { top: figure.top },
          area: { top: messages.top },
          wall: { bottom: header.bottom },
        }
      })
      // The crab's whole body is in the scroll area, so nothing of it is cut at the wall's bar.
      expect(crab.top).toBeGreaterThanOrEqual(inside.top)
      expect(crab.top).toBeGreaterThanOrEqual(wall.bottom)
      await context.close()
    })
  }

  test('draws a step from the line down, with no word cut and no blank band, on a phone', async () => {
    const { context, page } = await open(360, 740)
    await newRoom(page, 'Under the line')
    await say(page, 'Sort the dozens')
    const line = page.locator('.wic-work-head-open')
    await line.waitFor({ timeout: 15_000 })
    const steps = page.locator('.wic-work-steps > li')
    // Long enough that the first steps have gone up under the line.
    await steps.nth(9).waitFor({ timeout: 30_000 })
    // The work keeps scrolling, so what the person sees changes: look at it several times.
    const sample = () =>
      page.evaluate(() => {
        const under = document.querySelector('.wic-work-head-open')!.getBoundingClientRect().bottom
        const rows = [...document.querySelectorAll<HTMLElement>('.wic-work-steps > li')].map(
          (row) => ({ row, box: row.getBoundingClientRect() }),
        )
        const across = rows.filter(({ box }) => box.top < under - 1 && box.bottom > under + 1)
        const below = rows.find(({ box }) => box.bottom > under + 1)
        return {
          // For a row the line crosses: how much of it the line covers, and how much of it the
          // browser leaves out of the drawing, from its top and fading in.
          crossed: across.map(({ row, box }) => ({
            covered: ((under - box.top) / box.height) * 100,
            left: parseFloat(getComputedStyle(row).getPropertyValue('--wica-cut')),
            fades: Number(getComputedStyle(row).getPropertyValue('--wica-soft')) > 0,
            masked: getComputedStyle(row).maskImage !== 'none',
            opaque: Number(getComputedStyle(row).opacity) === 1,
          })),
          gone: rows.some(({ box }) => box.bottom <= under + 1),
          // Where the first row that shows under the line begins, below the line's edge.
          gap: below === undefined ? null : below.box.top - under,
        }
      })
    const looking = (seen: Awaited<ReturnType<typeof sample>>) =>
      seen.crossed.every((row) => Math.abs(row.left - row.covered) < 2)
    for (let look = 0; look < 6; look++) {
      await page.waitForTimeout(400)
      // The browser draws the cut a frame after the work has moved: it must agree within a moment.
      let seen = await sample()
      for (let again = 0; again < 10 && !looking(seen); again++) {
        await page.waitForTimeout(50)
        seen = await sample()
      }
      for (const row of seen.crossed) {
        // Only what the line covers is left out: the rest of the row is there to read.
        expect(Math.abs(row.left - row.covered)).toBeLessThan(2)
        expect(row.fades).toBe(true)
        expect(row.masked).toBe(true)
        expect(row.opaque).toBe(true)
      }
      // Nothing blank between the line and the first step, whether or not a step crosses the line.
      expect(seen.gone).toBe(true)
      expect(seen.gap).not.toBeNull()
      expect(seen.gap!).toBeLessThanOrEqual(2)
    }
    await context.close()
  })

  test("keeps a room's name of two words on one line, in cut lettering no smaller than 36 pixels", async () => {
    const { context, page } = await open(360, 740)
    await newRoom(page, 'Garden notes')
    const name = page.getByRole('heading', { level: 1, name: 'Garden notes' })
    await name.waitFor()
    await page.waitForTimeout(400)
    const [lines, size] = await name.evaluate((element) => {
      const range = document.createRange()
      range.selectNodeContents(element)
      const tops = new Set([...range.getClientRects()].map((r) => Math.round(r.top)))
      return [tops.size, parseFloat(getComputedStyle(element).fontSize)]
    })
    expect(lines).toBe(1)
    expect(size).toBeGreaterThanOrEqual(36)
    await context.close()
  })

  test('shows the whole 44 pixels of the pencil beside a long message, with a mouse', async () => {
    const context = await browser.newContext({ viewport: { width: 360, height: 740 } })
    context.setDefaultTimeout(STEP_MS)
    const page = await context.newPage()
    await page.goto(wica.launch)
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
    await newRoom(page, 'Long words')
    await say(page, 'Put my greenhouse receipts in order, every one of them, by month and by shop')
    const message = page.locator('.wic-message-user').last()
    await message.waitFor()
    await message.hover()
    const pencil = page.getByRole('button', { name: 'Edit this message' }).last()
    await page.waitForTimeout(400)
    const box = (await pencil.boundingBox())!
    const list = (await page.locator('.wic-messages').boundingBox())!
    expect(box.width).toBeGreaterThanOrEqual(44)
    expect(box.x).toBeGreaterThanOrEqual(list.x)
    expect(box.x + box.width).toBeLessThanOrEqual(list.x + list.width)
    await context.close()
  })
})

describe('asking what a button is', () => {
  for (const width of [1280, 360])
    test(`explains that button, beside it and never over it, at ${width} pixels`, async () => {
      const { context, page } = await open(width, 740)
      await newRoom(page, `Help${width}`)
      // The question button is on the rail, which a phone shows in the hall; the key is everywhere.
      await page.locator('body').evaluate(() => (document.activeElement as HTMLElement).blur())
      for (const [name, words] of [
        [`Actions for Help${width}`, 'What you do less often here'],
        ['Find in this conversation (Ctrl+F)', 'Find a word in this conversation.'],
      ] as const) {
        const button = page.getByRole('button', { name })
        await page.keyboard.press('?')
        await button.click()
        const card = page.locator('[data-explainer]')
        await card.getByText(words).waitFor()
        await page.waitForTimeout(300)
        const at = (await button.boundingBox())!
        const on = (await card.boundingBox())!
        const apart =
          on.x >= at.x + at.width ||
          on.x + on.width <= at.x ||
          on.y >= at.y + at.height ||
          on.y + on.height <= at.y
        expect(apart).toBe(true)
        const distance = Math.max(
          on.x - (at.x + at.width),
          at.x - (on.x + on.width),
          on.y - (at.y + at.height),
          at.y - (on.y + on.height),
        )
        expect(distance).toBeLessThan(24)
        await page.keyboard.press('Escape')
        await card.waitFor({ state: 'detached' })
      }
      await context.close()
    })
})

describe('what a press shows', () => {
  // Its own Wica: what another test left waiting would stand in the hall in place of the doors.
  test('every kind of control answers the pointer, then the press', () =>
    inOwnWica(async () => {
      const { context, page } = await open(1280)
      const { body } = await api(page, 'POST', '/api/agents', { name: 'Pressed' })
      const look = (selector: string) =>
        page
          .locator(selector)
          .first()
          .evaluate((element) =>
            [element, ...element.querySelectorAll('*')]
              .map((e) => {
                const s = getComputedStyle(e)
                return [s.transform, s.backgroundColor, s.filter, s.textDecorationLine].join(' ')
              })
              .join('|'),
          )
      const places = [
        ['/', ['.wica-side-end .wica-row', '.wica-door']],
        ['/settings/appearance', ['.wica-nav-link:not(.wica-nav-current)', '.wica-chip']],
        [`/a/${body.id}`, ['.wica-wall .wic-ib:not(:disabled)']],
      ] as const
      for (const [path, controls] of places) {
        await page.goto(`${wica.url}${path}`)
        for (const control of controls) {
          await page.locator(control).first().waitFor()
          await page.mouse.move(700, 5)
          await page.waitForTimeout(300)
          const rest = await look(control)
          await page.locator(control).first().hover()
          await page.waitForTimeout(300)
          const hovered = await look(control)
          expect(`${control} ${hovered}`).not.toBe(`${control} ${rest}`)
          await page.mouse.down()
          await page.waitForTimeout(300)
          const pressed = await look(control)
          // Released elsewhere, the press does nothing.
          await page.mouse.move(700, 5)
          await page.mouse.up()
          expect(`${control} ${pressed}`).not.toBe(`${control} ${hovered}`)
        }
      }
      await context.close()
    }))
})

/** What adds a room is whole on a screen 500 pixels high, with nothing over it. */
const addsARoom = async (page: Page) => {
  for (const button of ['New Wicamarade', 'Quick question']) {
    const row = page.locator('.wica-side-end .wica-row', { hasText: button })
    const box = (await row.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(500)
    // A trial click fails when another element stands over the row.
    await row.click({ trial: true })
  }
}

describe('what must stay on the screen', () => {
  test('is the composer of a phone, with the tools open and a toast over them', async () => {
    const { context, page } = await open(360, 740)
    await noTools(page)
    await page.goto(`${wica.url}/a/${ids.Papers}`)
    await page.getByRole('button', { name: 'Actions for Papers' }).click()
    await page.getByRole('button', { name: 'Give it a tool' }).click()
    await page.getByRole('button', { name: /^calendar: press to give/ }).click()
    await toast(page).waitFor()
    const box = (await page.locator('.wic-composer').boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(740)
    await context.close()
  })

  for (const width of [1280, 360])
    test(`is what adds a room, under a long list, at ${width} pixels`, () =>
      inOwnWica(async () => {
        const { context, page } = await open(width, 500)
        for (let i = 1; i <= 12; i++) await api(page, 'POST', '/api/agents', { name: `Row ${i}` })
        await page.goto(wica.url)
        await page.locator('.wica-side-lists .wica-row', { hasText: 'Row 12' }).waitFor()
        await addsARoom(page)
        await context.close()
      }))

  test('is what adds a room, under a request as tall as the screen of a phone', () =>
    inOwnWica(async () => {
      const { context, page } = await open(360, 500)
      await makeWaiting(page, 'Letters')
      await page.goto(wica.url)
      await later(page)
      await page.getByRole('button', { name: 'Allow once' }).first().waitFor({ timeout: 15_000 })
      await addsARoom(page)
      // The end of the list is not left under it: scrolled to, the last room is above it.
      await page
        .locator('.wica-hall-phone')
        .evaluate((hall) => (hall.scrollTop = hall.scrollHeight))
      const last = (await page.locator('.wica-side-lists .wica-row').last().boundingBox())!
      const bar = (await page.locator('.wica-side-end').boundingBox())!
      expect(last.y + last.height).toBeLessThanOrEqual(bar.y)
      await context.close()
    }))
})

describe('finding a room', () => {
  test('opens it from words said in it', async () => {
    const { context, page } = await open(1280)
    await page.getByRole('button', { name: 'Find a message or a room' }).click()
    await page.getByRole('textbox', { name: 'Words, a name or a title' }).fill('receipt shed')
    const said = page.getByRole('list', { name: 'Messages found' })
    await said
      .getByRole('link', { name: /Papers/ })
      .first()
      .click()
    await page.getByRole('heading', { level: 1, name: 'Papers' }).waitFor()
    await context.close()
  })

  test('by the keyboard alone: the arrows walk the rooms, and Enter opens the first', async () => {
    const { context, page } = await open(1280)
    await page.getByRole('button', { name: 'Find a message or a room' }).click()
    const field = page.getByRole('textbox', { name: 'Words, a name or a title' })
    await field.fill('Garden')
    await page.getByRole('list', { name: 'Rooms found' }).getByRole('link').first().waitFor()
    await page.keyboard.press('ArrowDown')
    expect(await page.evaluate(() => document.activeElement?.textContent)).toContain('Garden')
    await page.keyboard.press('ArrowUp')
    expect(await field.evaluate((e) => e === document.activeElement)).toBe(true)
    await page.keyboard.press('Enter')
    await page.getByRole('heading', { level: 1, name: 'Garden' }).waitFor()
    await context.close()
  })
})

describe('a dialog that asks for words', () => {
  test('takes what the person types as it opens: the search, and the name of a new Wicamarade', async () => {
    const { context, page } = await open(1280)
    await page.getByRole('button', { name: 'Find a message or a room' }).click()
    await page.waitForTimeout(200)
    await page.keyboard.type('Pap')
    expect(await page.getByRole('textbox', { name: 'Words, a name or a title' }).inputValue()).toBe(
      'Pap',
    )
    // One Escape closes the dialog, words and all.
    await page.keyboard.press('Escape')
    await page
      .getByRole('dialog', { name: 'Find a message or a room' })
      .waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'New Wicamarade' }).first().click()
    await page.getByRole('button', { name: 'Use a form instead' }).click()
    await page.waitForTimeout(200)
    await page.keyboard.type('Kitchen')
    expect(await page.getByRole('textbox', { name: 'Name' }).inputValue()).toBe('Kitchen')
    await context.close()
  })
})

describe('a window that asks for a key', () => {
  test('takes the key the person pastes as it opens', async () => {
    const { context, page } = await open(1280)
    await page.goto(`${wica.url}/settings/connectors`)
    await page.getByRole('button', { name: 'More for notion' }).click()
    await page.getByRole('button', { name: 'Use a key' }).click()
    await page.waitForTimeout(200)
    await page.keyboard.type('secret')
    const field = page.getByRole('dialog').locator('input').first()
    expect(await field.inputValue()).toBe('secret')
    await context.close()
  })
})

describe('the tooltips', () => {
  test('are whole and over everything in a room and in Settings, and none shows around an open menu', async () => {
    const { context, page } = await open(1280)
    for (const path of [`/a/${ids.Papers}`, '/settings/models']) {
      await page.goto(`${wica.url}${path}`)
      await page.locator('.wic-tipped').first().waitFor()
      await page.waitForTimeout(600)
      const buttons = await page.locator('.wic-tipped:visible').all()
      expect(buttons.length).toBeGreaterThan(5)
      for (const button of buttons) {
        // A tooltip that its state hides, such as the open tab's, has nothing to show.
        await button.hover()
        const wrong = await button.evaluate((element) => {
          const tip = element.querySelector<HTMLElement>(':scope > .wic-tip')
          if (!tip || getComputedStyle(tip).display === 'none') return null
          const box = tip.getBoundingClientRect()
          if (!tip.matches(':popover-open')) return `${tip.textContent} is not over the page`
          if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight)
            return `${tip.textContent} leaves the window`
          const own = element.getBoundingClientRect()
          const apart =
            box.right <= own.left + 1 ||
            box.left >= own.right - 1 ||
            box.bottom <= own.top + 1 ||
            box.top >= own.bottom - 1
          return apart ? null : `${tip.textContent} covers its button`
        })
        expect(wrong).toBeNull()
      }
    }
    await page.goto(`${wica.url}/a/${ids.Papers}`)
    await page.getByRole('button', { name: 'Actions for Papers' }).click()
    await page.locator('.wic-pop').waitFor()
    const find = await middle(page, '[data-find]')
    await page.mouse.move(find.x, find.y)
    await page.waitForTimeout(200)
    expect(
      await page.evaluate(
        () =>
          [...document.querySelectorAll('.wic-tip')].filter(
            (tip) => getComputedStyle(tip).display !== 'none',
          ).length,
      ),
    ).toBe(0)
    await context.close()
  })

  test('show on keyboard focus, hide on Escape, and come back with the next Tab', async () => {
    const { context, page } = await open(1280)
    const shown = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.wic-tip')].some(
          (tip) => getComputedStyle(tip).display !== 'none',
        ),
      )
    await page.locator('body').click({ position: { x: 700, y: 400 } })
    // Tab goes on until it reaches a button whose words are in a tooltip. Which button that is
    // depends on where the click landed and on how far the page has drawn itself, so the check
    // gives the page time rather than a number of presses.
    const until = Date.now() + STEP_MS
    while (!(await shown()) && Date.now() < until) await page.keyboard.press('Tab')
    expect(await shown()).toBe(true)
    await page.keyboard.press('Escape')
    expect(await shown()).toBe(false)
    await page.keyboard.press('Tab')
    expect(await shown()).toBe(true)
    await context.close()
  })

  test("stay on the screen under the phone's top bar", async () => {
    const { context, page } = await open(390, 844)
    await page.getByRole('link', { name: /^Home/ }).focus()
    await page.keyboard.press('Shift+Tab')
    await page.keyboard.press('Tab')
    const box = await page.evaluate(() => {
      const tip = [...document.querySelectorAll<HTMLElement>('.wic-tip')].find(
        (t) => getComputedStyle(t).display !== 'none',
      )
      const r = tip?.getBoundingClientRect()
      return r ? { left: r.left, right: r.right } : null
    })
    expect(box).not.toBeNull()
    expect(box!.left).toBeGreaterThanOrEqual(0)
    expect(box!.right).toBeLessThanOrEqual(390)
    await context.close()
  })
})

/**
 * Runs `run` in a Wica of its own, so that what an earlier test left waiting does not change
 * which Wicamarade leads the hall.
 */
async function inOwnWica(run: () => Promise<void>) {
  const shared = wica
  wica = await startDemoWica('single-person')
  try {
    await run()
  } finally {
    await wica.stop()
    wica = shared
  }
}

/** Makes a Wicamarade and asks it for something the demonstration model asks leave for. */
async function makeWaiting(page: Page, name: string): Promise<string> {
  const made = await api(page, 'POST', '/api/agents', { name })
  // The demonstration model asks before it uses a tool.
  await api(page, 'POST', `/api/conversations/${made.body.id}/messages`, {
    parts: [{ type: 'text', text: 'Use the tool to note this' }],
  })
  return made.body.id
}

describe('the hall on a tablet', () => {
  test('keeps a door into the room of a Wicamarade that waits, under its request', () =>
    inOwnWica(async () => {
      const { context, page } = await open(768, 1024)
      await makeWaiting(page, 'Notes')
      await page.goto(wica.url)
      await later(page)
      // Its own request, the only one in this Wica.
      await page.getByRole('button', { name: 'Allow once' }).first().waitFor({ timeout: 15_000 })
      const door = page.locator('[role="main"] [role="link"][aria-label^="Notes"]')
      expect(await door.isVisible()).toBe(true)
      await context.close()
    }))

  test('lists what else waits as lines a finger can hit, and no reply as waiting', async () => {
    const { context, page } = await open(1280)
    // Two Wicamarades wait: one leads the hall, the other is listed under it.
    for (const name of ['Letters', 'Parcels']) {
      const made = await api(page, 'POST', '/api/agents', { name })
      await api(page, 'POST', `/api/conversations/${made.body.id}/messages`, {
        parts: [{ type: 'text', text: 'Use the tool to note this too' }],
      })
    }
    await page.goto(wica.url)
    await later(page)
    const line = page.locator('.wica-other-link').first()
    await line.waitFor({ timeout: 15_000 })
    const box = (await line.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(await page.locator('.wica-other-link', { hasText: 'answered' }).count()).toBe(0)
    await context.close()
  })
})

describe('the hall with two Wicamarades that wait', () => {
  for (const width of [360, 1440]) {
    test(
      `gives each its door into its room, at ${width} pixels`,
      () =>
        inOwnWica(async () => {
          const { context, page } = await open(width)
          // Six files run at once: on a computer that busy, a door already drawn took over 5 seconds
          // to take its click, as did plain loads of the page.
          context.setDefaultTimeout(BUSY_MS)
          const waiting: Record<string, string> = { Letters: await makeWaiting(page, 'Letters') }
          await page.goto(wica.url)
          await later(page)
          await page.getByRole('button', { name: 'Allow once' }).first().waitFor()
          waiting.Parcels = await makeWaiting(page, 'Parcels')
          await page.goto(wica.url)
          await later(page)
          // Both requests are in the hall: the older leads and the other is listed under it.
          await page.locator('.wica-other-link').first().waitFor()
          // On a phone the hall is a list of rows; wider, a row of doors, in the hall and not the sidebar.
          const where =
            width < 768
              ? '.wica-hall-phone .wica-side-lists'
              : '[role="main"] :is(.wica-doors, .wica-focal-door)'
          for (const [name, id] of Object.entries(waiting)) {
            const door = page
              .locator(`${where} [role="link"][aria-label*="${name}"]`)
              .filter({ visible: true })
              .first()
            await door.waitFor()
            await door.click()
            await page.waitForURL((url) => url.pathname.endsWith(`/${id}`))
            await page.goBack()
            // Coming back is another visit, which begins with the pile.
            await later(page)
            await page.locator('.wica-other-link, .wica-focal-door').first().waitFor()
            // Home keeps its own address: the room's never takes its place in the history.
            expect(new URL(page.url()).pathname).toBe('/')
          }
          await context.close()
        }),
      4 * BUSY_MS,
    )
  }
})
