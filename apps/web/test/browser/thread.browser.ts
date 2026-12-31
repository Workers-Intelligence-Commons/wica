// The thread of a Wicamarade's room in a real browser (ADR 0057 and 0061): after six hours of
// silence its crab sleeps at the shore and the next message begins a new conversation under a red
// line with its date; a break shows the crab at the shore with its activity, and what the person
// writes waits for the end of it; a message edited keeps its earlier version, which the person
// shows again by mouse, keyboard or touch. Wica's clock and the page's are moved on by the test,
// so nothing waits six real hours. Each at 360 and 1440 pixels, in both themes.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { PAUSES } from '@workers-intelligence-commons/wica-crab'
import { type Browser, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(90_000)
const STEP_MS = 15_000
const HOURS = 3_600_000

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''
/** How far the test moved Wica's clock on from the computer's. */
let ahead = 0

beforeAll(async () => {
  wica = await startDemoWica('single-person', 0, {
    delayMs: 5,
    now: () => new Date(Date.now() + ahead),
  })
  // The browser's home is a temporary folder, so it writes nothing in the person's.
  home = await mkdtemp(join(tmpdir(), 'wica-thread-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
})

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

const SIZES = [
  { width: 360, dark: false },
  { width: 1440, dark: true },
  { width: 360, dark: true },
  { width: 1440, dark: false },
] as const

/** How many rooms the tests opened, so that each Wicamarade has a name of its own. */
let rooms = 0

/**
 * The room of a new Wicamarade, its page's clock as far ahead as Wica's. Its name is `name`
 * followed by a number, since a person's Wicamarades each have their own name.
 */
async function room(base: string, width: number, dark: boolean) {
  const name = `${base} ${++rooms}`
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    colorScheme: dark ? 'dark' : 'light',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  const page = await context.newPage()
  await page.clock.setSystemTime(new Date(Date.now() + ahead))
  await page.goto(wica.launch)
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  const id = await page.evaluate(async (named) => {
    const answer = await fetch('/api/agents', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: named }),
    })
    return ((await answer.json()) as { id: string }).id
  }, name)
  await page.goto(`${wica.url}/a/${id}`)
  return { context, page, id, name }
}

const say = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.keyboard.press('Enter')
}

const reply = (page: Page, text: string) =>
  page.locator('.wic-message-assistant', { hasText: text }).last()

/** Moves Wica's clock and the page's on, then reloads the page, as a person coming back would. */
async function later(page: Page, ms: number) {
  ahead += ms
  await page.clock.setSystemTime(new Date(Date.now() + ahead))
  await page.reload()
}

const problems = (page: Page) =>
  page.evaluate(() => [
    ...globalThis.wicMeasures.sideways(),
    ...globalThis.wicMeasures.targets(),
    ...globalThis.wicMeasures.contrast(),
    ...globalThis.wicaRules.cut(),
  ])

describe('after six hours of silence', () => {
  for (const { width, dark } of SIZES.slice(0, 2))
    test(`the crab sleeps at the shore, and a message begins a new conversation, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, name } = await room('Garden', width, dark)
      await say(page, 'greenhouse plans')
      await reply(page, 'You said: greenhouse plans').waitFor()
      await page.locator('[data-shore]').waitFor({ state: 'detached' })
      await later(page, 6 * HOURS + 60_000)
      const shore = page.locator('[data-shore="asleep"]')
      await shore.waitFor()
      expect(await shore.getByRole('heading').textContent()).toBe(`${name} is asleep`)
      expect(await shore.textContent()).toContain(
        'Write to wake it up. It will start a new conversation.',
      )
      // The thought is for the eyes only, and one of those a crab asleep may have.
      const thought = shore.locator('.wica-shore-bubble')
      expect(await thought.evaluate((e) => e.closest('[aria-hidden="true"]') !== null)).toBe(true)
      expect([
        'Five more minutes…',
        'No, you are the shrimp…',
        'Zzz… left claw… zzz…',
        'I filed the ocean under O…',
      ]).toContain((await thought.textContent()) ?? '')
      expect(await shore.locator('svg.wica-crab').getAttribute('data-state')).toBe('asleep')
      expect(await problems(page)).toEqual([])
      await say(page, 'too cold to sow')
      await reply(page, 'You said: too cold to sow').waitFor()
      await shore.waitFor({ state: 'detached' })
      // The earlier conversation stays above, under the red line of the new one.
      const day = page.getByRole('separator').filter({ hasText: ',' })
      await day.waitFor()
      const words = (await day.textContent()) ?? ''
      expect(words).toMatch(/^[A-Z][a-z]+day \d{1,2} [A-Z][a-z]+, \d{2}:\d{2}$/u)
      const earlier = page.locator('[data-earlier]')
      expect(await earlier.textContent()).toContain('greenhouse plans')
      const order = await page.evaluate(() =>
        ['You said: greenhouse', 'You said: too cold'].map((text) =>
          [...document.querySelectorAll('.wic-message')].findIndex((m) =>
            m.textContent?.includes(text),
          ),
        ),
      )
      expect(order[0]).toBeLessThan(order[1] as number)
      expect(await problems(page)).toEqual([])
      await context.close()
    })

  test('a message sent before the six hours stays in the same conversation', async () => {
    const { context, page } = await room('Peppers', 1440, false)
    await say(page, 'first')
    await reply(page, 'You said: first').waitFor()
    await later(page, 5 * HOURS)
    expect(await page.locator('[data-shore]').count()).toBe(0)
    await say(page, 'second')
    await reply(page, 'You said: second').waitFor()
    expect(await page.locator('[data-earlier]').count()).toBe(0)
    await context.close()
  })
})

describe('a break', () => {
  for (const { width, dark } of SIZES.slice(2))
    test(`shows the crab at the shore doing one thing, and keeps what the person writes, at ${width} px${dark ? ', dark' : ''}`, async () => {
      const { context, page, name } = await room('Cook', width, dark)
      await say(page, 'hello')
      await reply(page, 'You said: hello').waitFor()
      await page.getByRole('button', { name: `Actions for ${name}` }).click()
      await page.getByRole('button', { name: 'Pause it until you resume it' }).click()
      const shore = page.locator('.wica-shore')
      await shore.waitFor()
      const doing = (await shore.getAttribute('data-shore')) ?? ''
      expect(PAUSES as readonly string[]).toContain(doing)
      expect(await shore.locator('svg.wica-crab').getAttribute('data-state')).toBe(doing)
      expect(await shore.getByRole('heading').textContent()).toBe(`${name} is on a break`)
      // Its crab in the person's list does the same thing: the sidebar, or the hall of a phone.
      const listed = page
        .getByRole('navigation', { name: /^Rooms of / })
        .getByRole('link', { name: new RegExp(`^${name}, `) })
        .locator('svg.wica-crab')
      if (width < 768) await page.goto(wica.url)
      await page.waitForFunction(
        ([wanted, label]) =>
          [...document.querySelectorAll('nav a, nav [role="link"]')]
            .find((row) => row.getAttribute('aria-label')?.startsWith(`${label}, `))
            ?.querySelector('svg.wica-crab')
            ?.getAttribute('data-state') === wanted,
        [doing, name] as const,
      )
      expect(await listed.first().getAttribute('data-state')).toBe(doing)
      if (width < 768) {
        await page.goBack()
        await shore.waitFor()
      }
      // A thought of this activity, or of any break, never one of another activity.
      const thought = (await shore.locator('.wica-shore-bubble').textContent()) ?? ''
      expect([...BREAK_THOUGHTS[doing as keyof typeof BREAK_THOUGHTS], ...ANY_BREAK]).toContain(
        thought,
      )
      expect(await shore.textContent()).toContain('What you write waits until you resume it.')
      expect(await problems(page)).toEqual([])
      // The same activity for the whole break, after a reload too.
      await page.reload()
      await shore.waitFor()
      expect(await shore.getAttribute('data-shore')).toBe(doing)
      await say(page, 'are you there')
      await page.getByText(`Sent. ${name} reads it once you resume it.`).waitFor()
      expect(await page.locator('.wic-message-assistant').count()).toBe(1)
      await shore.getByRole('button', { name: 'Resume it' }).click()
      await reply(page, 'You said: are you there').waitFor()
      await shore.waitFor({ state: 'detached' })
      await context.close()
    })
})

/** The thoughts of each activity of a break, as the owner wrote them. */
const BREAK_THOUGHTS = {
  gum: ['Personal record. Nobody saw it.', 'If it pops, I was never here.'],
  yoyo: ['It always comes back. Like Mondays.', 'Down. Up. I could do this job.'],
  juggle: ['Two claws, three balls. Who planned this?', 'Do not clap, I will drop them.'],
  plane: ['It was an important document.', 'Next stop: the other side of the beach.'],
}
const ANY_BREAK = [
  'Do fish know they are wet?',
  'I walk sideways, but I think straight.',
  'This sand is everywhere. Who do I tell?',
  'Is a sandcastle a home office?',
]

/** A room whose first message was edited, so it has two versions. */
async function edited(width: number, dark: boolean) {
  const opened = await room('Seeds', width, dark)
  const { page } = opened
  await say(page, 'tomatoes')
  await reply(page, 'You said: tomatoes').waitFor()
  const message = page.locator('.wic-message-user', { hasText: 'tomatoes' })
  await message.hover()
  await page.getByRole('button', { name: 'Edit this message' }).click()
  await page.locator('.wica-edit textarea').fill('chillies')
  await page.getByRole('button', { name: 'Send the edit' }).click()
  await reply(page, 'You said: chillies').waitFor()
  const versions = page.getByRole('group', { name: 'Versions of this message' })
  await versions.waitFor({ state: 'attached' })
  return { ...opened, versions }
}

/** Waits until the Wicamarade stops working, which lets the versions switch. */
const idle = (page: Page, label = 'Show the version before') =>
  page.waitForFunction((name) => {
    const button = document.querySelector(`[aria-label="${name}"]`)
    return button !== null && !(button as HTMLButtonElement).disabled
  }, label)

const shown = (locator: ReturnType<Page['locator']>) =>
  locator.evaluate((e) => Number(getComputedStyle(e).opacity) > 0.5)

describe('an edit', () => {
  test('keeps the text the person selected as the edit box opened, at 1440 px', async () => {
    const { context, page } = await room('Seeds', 1440, false)
    await say(page, 'tomatoes')
    await reply(page, 'You said: tomatoes').waitFor()
    // The frames of the page wait until the person has selected the text, as on a busy computer,
    // where the box opens a frame after the person reached it.
    await page.evaluate(() => {
      const real = { request: requestAnimationFrame, cancel: cancelAnimationFrame }
      const held = new Map<number, FrameRequestCallback>()
      let next = 1_000_000
      window.requestAnimationFrame = (frame) => {
        held.set(++next, frame)
        return next
      }
      window.cancelAnimationFrame = (id) => {
        if (typeof id === 'number') held.delete(id)
      }
      Object.assign(window, {
        release: () =>
          new Promise<void>((done) => {
            window.requestAnimationFrame = real.request
            window.cancelAnimationFrame = real.cancel
            for (const frame of held.values()) real.request(frame)
            real.request(() => real.request(() => done()))
          }),
      })
    })
    await page.locator('.wic-message-user', { hasText: 'tomatoes' }).hover()
    await page.getByRole('button', { name: 'Edit this message' }).click()
    const field = page.locator('.wica-edit textarea')
    await field.waitFor()
    await field.evaluate((element: HTMLTextAreaElement) => {
      element.focus()
      element.select()
    })
    await page.evaluate(() => (window as unknown as { release: () => Promise<void> }).release())
    await page.keyboard.insertText('chillies')
    expect(await field.inputValue()).toBe('chillies')
    await context.close()
  })
})

describe('the versions of a message', () => {
  test('show on pointing at it, and the mouse goes back to the first version, at 1440 px', async () => {
    const { context, page, versions } = await edited(1440, false)
    expect(await versions.textContent()).toContain('2 / 2')
    await page.mouse.move(0, 0)
    await page.waitForTimeout(400)
    expect(await shown(versions)).toBe(false)
    await page.locator('.wic-message-user', { hasText: 'chillies' }).hover()
    await page.waitForTimeout(400)
    expect(await shown(versions)).toBe(true)
    await versions.getByRole('button', { name: 'Show the version before' }).click()
    await reply(page, 'You said: tomatoes').waitFor()
    expect(await page.locator('.wic-message-user', { hasText: 'chillies' }).count()).toBe(0)
    expect(await versions.textContent()).toContain('1 / 2')
    // The Wicamarade goes on from the version shown.
    await say(page, 'and beans')
    await reply(page, 'You said: and beans').waitFor()
    expect(await page.locator('.wic-message-user', { hasText: 'tomatoes' }).count()).toBe(1)
    expect(await problems(page)).toEqual([])
    await context.close()
  })

  test('leave no copy of the message they replace, after switching or a reload', async () => {
    const { context, page, versions } = await edited(1440, false)
    const users = page.locator('.wic-message-user')
    const texts = async () => (await users.allTextContents()).map((t) => t.trim())
    expect(await texts()).toHaveLength(1)
    expect(await users.first().textContent()).toContain('chillies')
    await page.reload()
    await versions.waitFor({ state: 'attached' })
    expect(await texts()).toHaveLength(1)
    await idle(page)
    await versions.getByRole('button', { name: 'Show the version before' }).click()
    await reply(page, 'You said: tomatoes').waitFor()
    await idle(page, 'Show the version after')
    await versions.getByRole('button', { name: 'Show the version after' }).click()
    await reply(page, 'You said: chillies').waitFor()
    await page.waitForFunction(
      () => document.querySelector('.wica-versions')?.textContent?.includes('2 / 2') === true,
    )
    expect(await texts()).toHaveLength(1)
    expect(await users.first().textContent()).toContain('chillies')
    await context.close()
  })

  test('say in one closed line what ran before the change, and open on sentences', async () => {
    const { context, page } = await room('Garden', 1440, false)
    await say(page, 'Put my greenhouse receipts in order')
    await page.getByText('The one from March is missing').first().waitFor()
    const message = page.locator('.wic-message-user', { hasText: 'greenhouse receipts' })
    await message.hover()
    await page.getByRole('button', { name: 'Edit this message' }).click()
    await page.locator('.wica-edit textarea').fill('Say hello to the garden')
    await page.getByRole('button', { name: 'Send the edit' }).click()
    await reply(page, 'You said: Say hello to the garden').waitFor()
    const line = page.locator('.wic-work-line', { hasText: 'Before your change' })
    await line.waitFor()
    const main = page.locator('main')
    const mainText = async () => (await main.innerText()).replace(/\s+/gu, ' ')
    // Closed: no tool's name, bracket, brace or quotation mark of the calls shows.
    expect(await line.getAttribute('aria-expanded')).toBe('false')
    expect(await mainText()).not.toMatch(/notion__|\{"|"query"|returned:/u)
    await line.click()
    expect(await line.getAttribute('aria-expanded')).toBe('true')
    expect(await mainText()).toMatch(/Searched Notion/u)
    expect(await mainText()).not.toMatch(/notion__|\{"|"query"|returned:/u)
    await context.close()
  })

  test('show when the keyboard reaches them, and Enter switches, at 1440 px, dark', async () => {
    const { context, page, versions } = await edited(1440, true)
    await page.mouse.move(0, 0)
    const after = versions.getByRole('button', { name: 'Show the version after' })
    const before = versions.getByRole('button', { name: 'Show the version before' })
    await idle(page)
    await before.focus()
    await page.waitForTimeout(400)
    expect(await shown(versions)).toBe(true)
    await page.keyboard.press('Enter')
    await reply(page, 'You said: tomatoes').waitFor()
    await page.waitForFunction(
      () => document.querySelector('.wica-versions')?.textContent?.includes('1 / 2') === true,
    )
    // The button after stays off while the Wicamarade goes on from the version switched to.
    await idle(page, 'Show the version after')
    await after.focus()
    await page.keyboard.press('Enter')
    await page.locator('.wic-message-user', { hasText: 'chillies' }).waitFor()
    expect(await versions.textContent()).toContain('2 / 2')
    await context.close()
  })

  for (const dark of [false, true])
    test(`stay in sight on a touch screen, where a tap switches, at 360 px${dark ? ', dark' : ''}`, async () => {
      const { context, page, versions } = await edited(360, dark)
      expect(await shown(versions)).toBe(true)
      const before = versions.getByRole('button', { name: 'Show the version before' })
      await idle(page)
      await before.tap()
      await reply(page, 'You said: tomatoes').waitFor()
      expect(await versions.textContent()).toContain('1 / 2')
      expect(await problems(page)).toEqual([])
      await context.close()
    })
})
