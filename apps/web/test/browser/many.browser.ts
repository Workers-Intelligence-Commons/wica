// Wica for a person with a lot in it, in a real browser: many organizations, many Wicamarades, long
// names and long lists. What fits with three of something must also fit with thirty, on a phone and
// on a computer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures, type Measures } from '@workers-intelligence-commons/checks'
import { type Browser, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules, type Rules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 8_000
const WORD = 'Donaudampfschifffahrtsgesellschaftskapitänsvereinigung'
const SENTENCE = 'The very long name of someone who looks after everything at home'
const ORGANIZATIONS = 14
const WICAMARADES = 60

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let folder = ''
const rooms: string[] = []

const api = (page: Page, method: string, path: string, body?: unknown) =>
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
  )

type Look = { readonly height?: number; readonly dark?: boolean }

/** Wica at `path`, with the rules on the page and what it failed on. */
async function open(width: number, path = '/', look: Look = {}) {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: look.height ?? (phone ? 640 : 800) },
    reducedMotion: 'reduce',
    colorScheme: look.dark === true ? 'dark' : 'light',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.goto(wica.launch)
  await page.goto(`${wica.url}${path}`)
  return { context, page, errors }
}

const settled = async (page: Page) => {
  await page.evaluate(() => document.fonts.ready)
  await page.waitForLoadState('networkidle', { timeout: 2_000 }).catch(() => undefined)
}

const found = (page: Page, ...names: (keyof Rules | Exclude<keyof Measures, 'all'>)[]) =>
  page.evaluate(
    (all) =>
      all.flatMap((name) =>
        name in globalThis.wicaRules
          ? globalThis.wicaRules[name as keyof Rules]()
          : globalThis.wicMeasures[name as Exclude<keyof Measures, 'all'>](),
      ),
    names,
  )

/** Where the first element of `selector` is in the window. */
const boxOf = (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((element) => {
      const box = element.getBoundingClientRect()
      return { top: box.top, bottom: box.bottom, window: innerHeight }
    })

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wica-many-browser-'))
  wica = await startDemoWica('single-person', 0)
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: folder, XDG_CONFIG_HOME: folder, XDG_CACHE_HOME: folder },
  })
  const { context, page } = await open(1280)
  const me = (await api(page, 'GET', '/api/me')).id
  for (let i = 0; i < ORGANIZATIONS; i++) {
    const name = i === 0 ? WORD : i === 1 ? `${SENTENCE} and at work` : `Group ${i}`
    await api(page, 'POST', '/api/admin/organizations', { id: `group-${i}`, name })
    await api(page, 'PUT', `/api/admin/organizations/group-${i}/members/${me}`, { role: 'owner' })
  }
  for (let i = 0; i < WICAMARADES; i++) {
    const name = i === 0 ? WORD : i === 1 ? SENTENCE : `Helper ${i}`
    rooms.push((await api(page, 'POST', '/api/agents', { name })).id)
  }
  for (let i = 0; i < 12; i++) {
    const description = `${SENTENCE}, ${WORD}. `.repeat(3)
    await api(page, 'POST', '/api/skills', { name: `skill-${i}`, description, body: 'Do it.' })
  }
  await api(page, 'POST', '/api/me/setup', {})
  await context.close()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (folder !== '') await rm(folder, { recursive: true, force: true })
})

describe('long names and long lists', () => {
  for (const [width, dark] of [
    [360, false],
    [360, true],
    [1280, false],
    [1280, true],
  ] as const)
    test(`are never cut, and keep their contrast, at ${width} pixels${dark ? ' in the dark' : ''}`, async () => {
      const { context, page, errors } = await open(width, '/', { dark })
      const problems: string[] = []
      for (const path of [
        '/',
        `/a/${rooms[0]}`,
        `/a/${rooms[1]}`,
        '/new',
        '/settings',
        '/settings/wicamarades',
        '/settings/skills',
        '/settings/organizations/group-0/members',
        '/settings/organizations/group-1/skills',
        '/settings/wica/organizations',
      ]) {
        await page.goto(`${wica.url}${path}`)
        await page.locator('[role="heading"], h1').first().waitFor()
        await settled(page)
        for (const problem of await found(page, 'cut', 'sideways', 'reachable', 'contrast'))
          problems.push(`${path}: ${problem}`)
      }
      expect(problems).toEqual([])
      expect(errors).toEqual([])
      await context.close()
    })
})

/**
 * How a title in cut lettering sits at 360 pixels: its size, its lines, and whether one line holds it
 * at 36px, in the width its wall or its page gives it.
 */
const readTitle = (page: Page, title: string, room: string) =>
  page.locator(title).evaluate((name, roomSelector) => {
    const size = Number.parseFloat(getComputedStyle(name).fontSize)
    const lines = Math.round(name.getBoundingClientRect().height / (size * 0.95))
    const around = name.closest(roomSelector) as HTMLElement
    const inside = getComputedStyle(around)
    const width =
      around.clientWidth -
      Number.parseFloat(inside.paddingLeft) -
      Number.parseFloat(inside.paddingRight)
    const { fontSize, whiteSpace } = name.style
    name.style.fontSize = '36px'
    name.style.whiteSpace = 'nowrap'
    const letters = document.createRange()
    letters.selectNodeContents(name)
    const one = letters.getBoundingClientRect().width
    name.style.fontSize = fontSize
    name.style.whiteSpace = whiteSpace
    return { text: name.textContent, size, lines, fits: one <= width }
  }, room)

/** What is wrong with a title: under 36px, or on several lines where one line holds it. */
const wrongTitle = (path: string, read: Awaited<ReturnType<typeof readTitle>>) => [
  ...(read.size < 35.99 ? [`${path}: ${read.text} is ${read.size}px, under 36px`] : []),
  ...(read.fits && read.lines !== 1
    ? [`${path}: ${read.text} takes ${read.lines} lines though one holds it at 36px`]
    : []),
]

describe('a title in cut lettering, at 360 pixels', () => {
  test('keeps to one line down to 36px in every section of Settings, wherever one line holds it', async () => {
    const { context, page } = await open(360, '/settings')
    await page.locator('a[href^="/settings/"]').first().waitFor()
    // Every section of the person and of this Wica, and those of the first organization, which its
    // group in the list folds away.
    const inOrganization = [
      'members',
      'connectors',
      'skills',
      'models',
      'usage-limits',
      'tool-approvals',
    ]
    const sections = [
      ...new Set([
        ...(await page
          .locator('a[href^="/settings/"]')
          .evaluateAll((links) => links.map((a) => a.getAttribute('href')!))),
        ...inOrganization.map((section) => `/settings/organizations/group-0/${section}`),
      ]),
    ].filter((path) => !/organizations\/group-(?!0\/)/u.test(path))
    for (const path of ['/settings/programs', '/settings/wica/tool-approvals'])
      expect(sections).toContain(path)
    expect(sections.length).toBeGreaterThanOrEqual(25)
    const wrong: string[] = []
    for (const path of sections) {
      await page.goto(`${wica.url}${path}`)
      await page.locator('.wica-wall-name').waitFor()
      await settled(page)
      wrong.push(...wrongTitle(path, await readTitle(page, '.wica-wall-name', '.wica-wall')))
    }
    expect(wrong).toEqual([])
    await context.close()
  })

  test('keeps to one line down to 36px on a page of its own, such as the pairing of a machine', async () => {
    const { context, page } = await open(360, '/pair?code=ABCD-1234')
    await page.locator('.wica-page-name-text').waitFor()
    await settled(page)
    const read = await readTitle(page, '.wica-page-name-text', '.wica-page-name')
    expect(read.text).toBe('Pair a machine')
    expect(read.fits).toBe(true)
    expect(wrongTitle('/pair', read)).toEqual([])
    await context.close()
  })
})

describe('the room the person opens, among sixty Wicamarades', () => {
  for (const which of [30, WICAMARADES - 1])
    test(`is followed before every other room, so that its field comes first (room ${which + 1})`, async () => {
      const { context, page } = await open(360)
      const streams: string[] = []
      page.on('websocket', (socket) => {
        const stream = /streams\/([^/]+)\/socket/u.exec(socket.url())?.[1]
        if (stream !== undefined) streams.push(decodeURIComponent(stream))
      })
      // A page loaded into the room, as a link or a reload does.
      await page.goto(`${wica.url}/a/${rooms[which]}`)
      await page.getByRole('textbox', { name: 'Message' }).waitFor()
      // Every other room is followed too, for the dots and the doors.
      for (let i = 0; i < 100 && streams.length <= WICAMARADES; i++) await page.waitForTimeout(100)
      expect(streams.length).toBeGreaterThan(WICAMARADES)
      expect(streams.filter((stream) => stream.startsWith('conversation:'))[0]).toBe(
        `conversation:${rooms[which]}`,
      )
      await context.close()
    })
})

describe('the rail with many organizations', () => {
  for (const height of [640, 800])
    test(`keeps its last buttons in a window ${height} pixels tall`, async () => {
      const { context, page } = await open(1280, '/', { height })
      for (const part of ['a[href="/settings"]', '[data-explain-toggle]', '.wica-me']) {
        const box = await page.locator(`.wica-rail ${part}`).first().boundingBox()
        expect(box!.y + box!.height).toBeLessThanOrEqual(height)
      }
      await context.close()
    })
})

/** The menu open is inside the window, and its last row can be brought into sight. */
const menuFits = async (page: Page) => {
  await page.locator('.wic-pop').waitFor()
  await settled(page)
  const box = await boxOf(page, '.wic-pop')
  expect(box.top).toBeGreaterThanOrEqual(0)
  expect(box.bottom).toBeLessThanOrEqual(box.window)
  // Its last row is reached by the keyboard, so by scrolling too.
  const last = page.locator('.wic-pop .wic-menu-item').last()
  await last.focus()
  const row = (await last.boundingBox())!
  expect(row.y).toBeGreaterThanOrEqual(box.top - 1)
  expect(row.y + row.height).toBeLessThanOrEqual(box.bottom + 1)
}

describe('a menu longer than the window', () => {
  test('stays in it and scrolls: the organizations, on a phone', async () => {
    const { context, page } = await open(360)
    await page.getByRole('button', { name: /change the organization/u }).click()
    await menuFits(page)
    await context.close()
  })
  test('stays in it and scrolls: the organizations by name, on a computer', async () => {
    const { context, page } = await open(1280, '/', { height: 640 })
    await page.getByRole('button', { name: 'Organizations by name' }).click()
    await menuFits(page)
    await page.locator('.wic-pop').getByRole('button', { name: 'Group 9', exact: true }).click()
    await page.locator('.wica-side-head').filter({ hasText: 'Group 9' }).waitFor()
    await context.close()
  })
})

describe('a message after an action', () => {
  for (const width of [360, 1280])
    test(`is in sight however far down the hall the person is, at ${width} pixels`, async () => {
      const { context, page } = await open(width)
      const made = await api(page, 'POST', '/api/agents', { name: `Gone ${width}` })
      await page.goto(`${wica.url}/a/${made.id}`)
      await page.getByRole('button', { name: `Actions for Gone ${width}` }).click()
      await page.getByRole('button', { name: 'Put it in the trash' }).click()
      await page.locator('.wica-toast').waitFor()
      await page.evaluate(() => {
        for (const element of document.querySelectorAll('*')) element.scrollTop = 100_000
      })
      const box = await boxOf(page, '.wica-toast')
      expect(box.top).toBeGreaterThanOrEqual(0)
      expect(box.bottom).toBeLessThanOrEqual(box.window)
      await context.close()
    })
})

describe('the trash with many rows', () => {
  for (const width of [360, 1280])
    test(`keeps what acts on the chosen rows in sight, at ${width} pixels`, async () => {
      const { context, page } = await open(width)
      for (let i = 0; i < 12; i++) {
        const made = await api(page, 'POST', '/api/agents', { name: `Old ${width} ${i}` })
        await api(page, 'DELETE', `/api/conversations/${made.id}`)
      }
      await page.goto(`${wica.url}/trash`)
      const boxes = page.getByRole('checkbox')
      await boxes.nth(11).waitFor()
      await settled(page)
      await boxes.nth(11).scrollIntoViewIfNeeded()
      await boxes.nth(11).check()
      const restore = page.getByRole('button', { name: 'Restore', exact: true }).first()
      const box = (await restore.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(0)
      expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height)
      // What is erased for ever is named before it is.
      await page.getByRole('button', { name: 'Erase now' }).first().click()
      await page
        .getByRole('dialog')
        .filter({ hasText: `“Old ${width}` })
        .waitFor()
      await context.close()
    })
})

describe('a button whose work takes a while', () => {
  test('says that the press took, keeps the focus, and takes no second press', async () => {
    const { context, page } = await open(1280, '/settings/skills')
    let asked = 0
    const held = Promise.withResolvers<void>()
    await page.route('**/api/skills', async (route) => {
      if (route.request().method() === 'POST') {
        asked++
        await held.promise
      }
      await route.continue()
    })
    const opener = page.getByRole('button', { name: 'New skill' })
    await opener.click()
    // The form that opens takes the focus, on its first field.
    const name = page.getByRole('textbox', { name: 'Name' })
    expect(await name.evaluate((field) => field === document.activeElement)).toBe(true)
    // A name typed as people write one becomes a name Wica takes.
    await name.fill('Opening hours')
    const fields = page.getByRole('textbox')
    for (let i = 1; i < (await fields.count()); i++) await fields.nth(i).fill('When asked.')
    expect(await name.inputValue()).toBe('opening-hours')
    const save = page.getByRole('button', { name: /^(Add|Save|Create)/u }).first()
    await save.click()
    await page.locator('button[aria-busy="true"]').waitFor()
    expect(await save.evaluate((button) => button === document.activeElement)).toBe(true)
    await save.click({ force: true })
    held.resolve()
    await page.getByText('opening-hours', { exact: true }).waitFor()
    expect(asked).toBe(1)
    // The form gone, the button that opened it has the focus again.
    expect(await opener.evaluate((button) => button === document.activeElement)).toBe(true)
    await context.close()
  })

  test('a field Wica cannot take says so itself, and has the cursor', async () => {
    const { context, page } = await open(360, '/settings/skills')
    await page.getByRole('button', { name: 'New skill' }).click()
    const name = page.getByRole('textbox', { name: 'Name' })
    await name.fill('…')
    await page
      .getByRole('button', { name: /^(Add|Save|Create)/u })
      .first()
      .click()
    await page.locator('input[aria-invalid="true"]').waitFor()
    expect(await name.evaluate((field) => field === document.activeElement)).toBe(true)
    await context.close()
  })
})

describe('sending a message with the button', () => {
  test('gives the field back the focus', async () => {
    const { context, page } = await open(1280, `/a/${rooms[5]}`)
    const field = page.getByRole('textbox', { name: 'Message' })
    await field.fill('Hello')
    await page.getByRole('button', { name: 'Send' }).click()
    await page.getByText('Hello', { exact: true }).first().waitFor()
    expect(await field.evaluate((element) => element === document.activeElement)).toBe(true)
    await context.close()
  })
})

describe('many Wicamarades that change at once', () => {
  test('do not stop the page', async () => {
    const { context, page, errors } = await open(1280)
    await page.getByText('Helper 7', { exact: true }).first().waitFor()
    await Promise.all(
      rooms.slice(2).map((id) =>
        api(page, 'POST', `/api/conversations/${id}/messages`, {
          parts: [{ type: 'text', text: 'Hello' }],
        }),
      ),
    )
    await page.reload()
    await page.getByText('Helper 7', { exact: true }).first().waitFor()
    await settled(page)
    expect(errors).toEqual([])
    await context.close()
  })
})
