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
import { fileURLToPath } from 'node:url'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'

// A browser takes longer than a function; a step that waits gives up well before the test does.
setDefaultTimeout(30_000)
const STEP_MS = 5_000

const dist = fileURLToPath(new URL('../../dist/index.html', import.meta.url))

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
    await api(page, 'PATCH', `/api/agents/${ids[name]}`, { connectors: [] })
}

const middle = async (page: Page, selector: string) => {
  const box = await page.locator(selector).first().boundingBox()
  if (!box) throw new Error(`${selector} is not on the screen`)
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

const toast = (page: Page) => page.locator('.wica-toast').first()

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
    await page.getByRole('button', { name: 'Give Papers a tool' }).click()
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
    await page.getByRole('button', { name: 'Give Papers a tool' }).click()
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

describe('a dialog that asks for words', () => {
  test('takes what the person types as it opens: the search, and the name of a new Wicamarade', async () => {
    const { context, page } = await open(1280)
    await page.getByRole('button', { name: 'Find a room' }).click()
    await page.waitForTimeout(200)
    await page.keyboard.type('Pap')
    expect(await page.getByRole('textbox', { name: 'Name or title' }).inputValue()).toBe('Pap')
    // One Escape closes the dialog, words and all.
    await page.keyboard.press('Escape')
    await page.getByRole('dialog', { name: 'Find a room' }).waitFor({ state: 'detached' })
    await page.getByRole('button', { name: 'New Wicamarade' }).first().click()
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
  test('show on keyboard focus, hide on Escape, and come back with the next Tab', async () => {
    const { context, page } = await open(1280)
    const shown = () =>
      page.evaluate(() =>
        [...document.querySelectorAll('.wica-tip')].some(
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
      const tip = [...document.querySelectorAll<HTMLElement>('.wica-tip')].find(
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

describe('the hall on a tablet', () => {
  test('keeps a door into the room of a Wicamarade that waits, under its request', async () => {
    const { context, page } = await open(768, 1024)
    const made = await api(page, 'POST', '/api/agents', { name: 'Notes' })
    // The demonstration model asks before it uses a tool.
    await api(page, 'POST', `/api/conversations/${made.body.id}/messages`, {
      parts: [{ type: 'text', text: 'Use the tool to note this' }],
    })
    await page.goto(wica.url)
    await page.getByRole('button', { name: 'Allow' }).first().waitFor({ timeout: 15_000 })
    const door = page.locator('[role="main"] [role="link"][aria-label^="Notes"]')
    expect(await door.isVisible()).toBe(true)
    await context.close()
  })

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
    const line = page.locator('.wica-other-link').first()
    await line.waitFor({ timeout: 15_000 })
    const box = (await line.boundingBox())!
    expect(box.height).toBeGreaterThanOrEqual(44)
    expect(await page.locator('.wica-other-link', { hasText: 'answered' }).count()).toBe(0)
    await context.close()
  })
})
