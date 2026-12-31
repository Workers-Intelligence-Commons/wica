// The pile of stories in a real browser: what the hall shows while something waits, the stories
// answered one after the other, and the crabs around the pile, which the person catches and throws
// without ever losing a click meant for a button (the wica-interface skill, "What waits is a pile of
// stories"). Each test has its own Wica, so that nothing another one left waits in its hall.
//
//   bun test test/browser/stories.browser.ts   # in apps/web, after `bun run build`

import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { HERE_MS } from '../../src/ui/person-here.ts'
import { makesWicamarade, press, ready } from './ready.ts'

setDefaultTimeout(60_000)
const STEP_MS = 15_000

let browser: Browser
let home = ''
beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-stories-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

type Hall = {
  readonly page: Page
  readonly context: BrowserContext
  readonly url: string
  readonly ids: Readonly<Record<string, string>>
  /** Sends a message to a Wicamarade, away from its room. */
  readonly tell: (name: string, text: string) => Promise<void>
  /** Has a Wicamarade speak by itself: something other than the person wakes it. */
  readonly speak: (name: string, text?: string) => Promise<void>
  /** Opens another browser of the same account, such as the person's phone. */
  readonly another: (width?: number) => Promise<Page>
}

/** Runs `body` in the hall of a new Wica that holds these Wicamarades, whose rooms are counted. */
async function inHall(
  names: readonly string[],
  size: { readonly width: number; readonly height?: number; readonly calm?: boolean },
  body: (hall: Hall) => Promise<void>,
) {
  const { width, height = width < 768 ? 740 : 860 } = size
  const file = join(home, `${crypto.randomUUID()}.db`)
  const wica = await startDemoWica('single-person', 0, { delayMs: 1, file })
  const context = await browser.newContext({
    viewport: { width, height },
    ...(size.calm ? { reducedMotion: 'reduce' } : {}),
    ...(width < 768 ? { hasTouch: true, isMobile: true } : {}),
  })
  const others: BrowserContext[] = []
  try {
    context.setDefaultTimeout(STEP_MS)
    // How many frames the page asks for, to see that nothing runs when nobody sees it.
    await context.addInitScript(() => {
      const ask = requestAnimationFrame
      Object.assign(globalThis, { frames: 0 })
      globalThis.requestAnimationFrame = (run) => {
        ;(globalThis as unknown as { frames: number }).frames++
        return ask(run)
      }
    })
    const page = await context.newPage()
    await page.goto(wica.launch)
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
    const post = (path: string, sent: object) =>
      page.evaluate(
        async ([to, what]) => {
          const answer = await fetch(to, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: what,
          })
          return (await answer.json()) as { id: string; url: string }
        },
        [path, JSON.stringify(sent)] as const,
      )
    const ids: Record<string, string> = {}
    for (const name of names) ids[name] = (await post('/api/agents', { name })).id
    await page.goto(wica.url)
    // Once the account counts a room, what is said there from now on is unread.
    await counted(file, Object.values(ids))
    const tell = async (name: string, text: string) => {
      await post(`/api/conversations/${ids[name]}/messages`, { parts: [{ type: 'text', text }] })
    }
    const speak = async (name: string, text = 'ponder') => {
      const { url } = await post(`/api/agents/${ids[name]}/webhook`, {})
      const woken = await fetch(new URL(url, wica.url), { method: 'POST', body: text })
      expect(woken.ok).toBe(true)
    }
    const another = async (wide = 360) => {
      const other = await browser.newContext({
        // Signed in to the same account, and nothing else of the first browser.
        storageState: { cookies: await context.cookies(), origins: [] },
        viewport: { width: wide, height: 740 },
      })
      other.setDefaultTimeout(STEP_MS)
      others.push(other)
      const its = await other.newPage()
      await its.goto(wica.url)
      return its
    }
    await body({ page, context, url: wica.url, ids, tell, speak, another })
  } finally {
    await Promise.all(others.map((other) => other.close()))
    await context.close()
    await wica.stop()
  }
}

/** Waits until the account of the person keeps something of what they have seen of each of these. */
async function counted(file: string, ids: readonly string[]) {
  const db = new Database(file, { readonly: true })
  try {
    const row = db.query('select 1 from seen_marks where journal = ?')
    for (let i = 0; ids.some((id) => row.get(id) === null); i++) {
      if (i === 100) throw new Error('A room was never counted.')
      await Bun.sleep(100)
    }
  } finally {
    db.close()
  }
}

const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) })
const crab = (page: Page, name: string) => button(page, `See what ${name} has for you`)
const story = (page: Page, name: string) =>
  page.getByRole('dialog').getByRole('heading', { level: 3, name, exact: true })
const pile = (page: Page) => page.locator('.wica-pile')
const field = (page: Page, name: string) =>
  page.getByRole('textbox', {
    name: new RegExp(`^(?:Answer ${name} in your words|Write to ${name} instead)$`, 'u'),
  })

const middleOf = async (page: Page, name: string) => {
  const box = (await crab(page, name).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}
/** Puts the pointer on a crab, which may walk off before it gets there. */
const pointAt = async (page: Page, name: string) => {
  for (let i = 0; i < 40; i++) {
    const at = await middleOf(page, name)
    await page.mouse.move(at.x, at.y)
    await page.waitForTimeout(60)
    if ((await crab(page, name).getAttribute('data-mood')) === 'planted') return at
  }
  throw new Error(`${name} never stood still under the pointer.`)
}
/** Opens the story of a crab with the keyboard, under which it stands still. */
const openFrom = async (page: Page, name: string) => {
  await ready(page)
  await crab(page, name).focus()
  await page.keyboard.press('Enter')
  await story(page, name).waitFor()
}
const frames = (page: Page) =>
  page.evaluate(() => (globalThis as unknown as { frames: number }).frames)
/** Whether the page asks for frames during a moment. */
const plays = async (page: Page) => {
  await page.waitForTimeout(300)
  const before = await frames(page)
  await page.waitForTimeout(500)
  return (await frames(page)) - before > 3
}
/** Whether each button of the pile takes a click at its middle and at its corners. */
const buttonsAreFree = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.wica-pile button')].every((one) => {
      const { left, right, top, bottom } = one.getBoundingClientRect()
      return [
        [(left + right) / 2, (top + bottom) / 2],
        [left + 6, top + 8],
        [right - 6, top + 8],
        [left + 6, bottom - 8],
        [right - 6, bottom - 8],
      ].every(([x, y]) => one.contains(document.elementFromPoint(x!, y!)))
    }),
  )

describe('the pile', () => {
  for (const width of [360, 768, 1280, 1920])
    test(`says how much waits and nothing of what it says, at ${width} pixels`, () =>
      inHall(['Garden', 'Papers', 'Rest'], { width }, async ({ page, tell, speak }) => {
        expect(await pile(page).count()).toBe(0)
        await tell('Garden', 'ask')
        await speak('Papers')
        await page.getByText('2 stories for you').waitFor()
        await page.getByText('1 needs your answer').waitFor()
        const hall = page.locator('.wica-hall')
        expect(await hall.textContent()).not.toMatch(/Which day|fifty-one/u)
        // Only those that have something to say are around it.
        expect(await hall.locator('[data-crab]').count()).toBe(2)
        // All of it is on the screen, with nothing to scroll.
        expect(await buttonsAreFree(page)).toBe(true)
        await press(button(page, 'Later'))
        await pile(page).waitFor({ state: 'detached' })
        await hall.getByText('Which day suits you?').waitFor()
        await page.goto(page.url())
        await pile(page).waitFor()
      }))
})

/** Waits for the row of a Wicamarade to count one unread reply. */
const badge = (page: Page, name: string) =>
  page
    .getByRole('link', { name: new RegExp(`^${name}.*1 unread`, 'u') })
    .first()
    .waitFor()

describe('what makes a story', () => {
  test('is what a Wicamarade chooses to say, and never its reply to the person', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, tell, speak }) => {
      // The person's message, as sent from another device: its reply counts beside the room alone.
      await tell('Garden', 'ponder')
      await badge(page, 'Garden')
      await page.waitForTimeout(500)
      expect(await pile(page).count()).toBe(0)
      await speak('Papers')
      await page.getByText('1 story for you').waitFor()
      await press(button(page, 'Open it'))
      await page.getByRole('dialog').getByText('Papers tells you', { exact: true }).waitFor()
    }))

  test('is what it notifies the person of, once, even while it answers them', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, tell }) => {
      await tell('Garden', 'frost')
      await page.getByText('1 story for you').waitFor()
      await press(button(page, 'Open it'))
      const dialog = page.getByRole('dialog')
      await dialog.getByText('Bring the lemon tree in before eight.').waitFor()
      expect(await dialog.getByText('I told you about the frost.').count()).toBe(0)
      await press(button(page, 'Finish'))
      await dialog.waitFor({ state: 'detached' })
      await page.waitForTimeout(1000)
      expect(await pile(page).count()).toBe(0)
      // The reply that came with it is still unread beside the room.
      await badge(page, 'Garden')
    }))
})

test('a quick question being written keeps its field, and the pile comes once it is left', () =>
  inHall(['Garden'], { width: 1280 }, async ({ page, speak }) => {
    const ask = page.getByRole('textbox', { name: 'A quick question' })
    await ask.click()
    await page.waitForTimeout(500)
    await page.keyboard.type('Remind me to')
    await speak('Garden')
    await page.getByText('Something waits for you.').waitFor()
    await page.keyboard.type(' call mum')
    expect(await ask.inputValue()).toBe('Remind me to call mum')
    await ask.blur()
    await pile(page).waitFor()
  }))

describe('the stories', () => {
  for (const width of [360, 1280])
    test(`are answered one after the other, and leave the hall empty, at ${width} pixels`, () =>
      inHall(['Garden', 'Papers'], { width }, async ({ page, tell, speak }) => {
        await tell('Garden', 'ask')
        await speak('Papers')
        await page.getByText('2 stories for you').waitFor()
        await press(button(page, 'Open them'))
        await story(page, 'Garden').waitFor()
        await press(button(page, /^Monday/u))
        await page.getByRole('dialog').getByText('Answered: Monday').waitFor()
        await story(page, 'Papers').waitFor()
        await page.getByRole('dialog').getByText('Seventeen times three is fifty-one.').waitFor()
        await page.waitForTimeout(1100)
        // The reply to the answer came meanwhile, and makes no story of its own.
        await press(button(page, 'Finish'))
        await page.getByRole('dialog').waitFor({ state: 'detached' })
        await page.waitForTimeout(1000)
        expect(await pile(page).count()).toBe(0)
        await page.goto(page.url())
        await page
          .getByRole('link', { name: /^Garden/u })
          .first()
          .waitFor()
        await page.waitForTimeout(1000)
        expect(await pile(page).count()).toBe(0)
      }))

  test('take the words of the person as the answer, and a new question makes a new story', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, tell }) => {
      await tell('Garden', 'careful')
      await press(button(page, 'Open it'))
      await field(page, 'Garden').fill('Neither, on Sunday')
      await press(button(page, 'Send'))
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      // It now asks for leave to write, which a sentence sets aside and never gives (ADR 0096).
      await press(button(page, 'Open it'))
      await page.getByText('May it use the tool').waitFor()
      await field(page, 'Garden').fill('yes')
      await press(button(page, 'Send'))
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await page.waitForTimeout(1000)
      expect(await pile(page).count()).toBe(0)
      await page.goto(`${page.url()}`)
      await page
        .getByRole('link', { name: /^Garden/u })
        .first()
        .click()
      // The sentence went to it, and it reads the person's words as the answer to its question.
      await page.getByText('You said: yes').waitFor()
      await page.locator('button.wic-work-line').first().click()
      await page.getByText('Neither, on Sunday').first().waitFor()
    }))

  test('answer news with a message, and go on', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, speak }) => {
      await speak('Garden')
      await speak('Papers')
      await page.getByText('2 stories for you').waitFor()
      await press(button(page, 'Open them'))
      await field(page, 'Garden').fill('Thank you')
      await press(button(page, 'Send'))
      await story(page, 'Papers').waitFor()
      // Read once it stayed in front of the person.
      await page.waitForTimeout(1100)
      await press(button(page, 'Finish'))
      await page.waitForTimeout(1000)
      expect(await pile(page).count()).toBe(0)
    }))

  test('wait for the person who goes on by hand, or who still writes', () =>
    inHall(['Garden', 'Papers', 'Rest'], { width: 1280 }, async ({ page, speak }) => {
      for (const name of ['Garden', 'Papers', 'Rest']) await speak(name)
      await page.getByText('3 stories for you').waitFor()
      await ready(page)
      await press(button(page, 'Open them'))
      // The message of the first story lands once the person already went to the second.
      await page.route('**/messages', async (route) => {
        await Bun.sleep(1200)
        await route.continue()
      })
      await field(page, 'Garden').fill('Thank you')
      await press(button(page, 'Send'))
      await press(button(page, 'Next'))
      await story(page, 'Papers').waitFor()
      await page.waitForTimeout(2200)
      expect(await story(page, 'Papers').isVisible()).toBe(true)
    }))

  test('keep the words the person writes when the question is answered elsewhere', () =>
    inHall(
      ['Garden', 'Papers'],
      { width: 1280 },
      async ({ page, context, url, ids, tell, speak }) => {
        await tell('Garden', 'ask')
        await speak('Papers')
        await page.getByText('2 stories for you').waitFor()
        await press(button(page, 'Open them'))
        await field(page, 'Garden').fill('On Sunday I')
        const other = await context.newPage()
        await other.goto(`${url}/a/${ids.Garden}`)
        await press(button(other, /^Monday/u))
        await page.getByRole('dialog').getByText('Answered: Monday').waitFor()
        await page.waitForTimeout(1500)
        expect(await field(page, 'Garden').inputValue()).toBe('On Sunday I')
        await field(page, 'Garden').fill('')
        await story(page, 'Papers').waitFor()
      },
    ))

  test('say inside them that an answer failed, and keep the words', () =>
    inHall(['Garden'], { width: 360 }, async ({ page, tell }) => {
      await tell('Garden', 'ask')
      await press(button(page, 'Open it'))
      await page.route('**/api/**', (route) =>
        route.request().method() === 'GET' ? route.continue() : route.abort(),
      )
      await press(button(page, /^Monday/u))
      const told = page.getByRole('dialog').locator('.wica-toast')
      await told.waitFor()
      await told.getByRole('button').last().click()
      await told.waitFor({ state: 'detached' })
      // On a phone the field stays folded while the answers wait.
      await press(button(page, 'Answer in words'))
      await field(page, 'Garden').fill('On Sunday')
      await press(button(page, 'Send'))
      await told.waitFor()
      expect(await field(page, 'Garden').inputValue()).toBe('On Sunday')
      expect(await page.getByText('Which day suits you?').isVisible()).toBe(true)
    }))

  test('are followed with the keyboard alone', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, tell, speak }) => {
      await tell('Garden', 'ask')
      await speak('Papers')
      await page.getByText('2 stories for you').waitFor()
      const named = (name: string) =>
        page.waitForFunction((n) => document.activeElement?.textContent === n, name)
      await ready(page)
      await button(page, 'Open them').focus()
      await page.keyboard.press('Enter')
      await named('Garden')
      await ready(page)
      await page.keyboard.press('ArrowRight')
      await named('Papers')
      await ready(page)
      await page.keyboard.press('ArrowLeft')
      await named('Garden')
      // In the field, the arrows move in the words.
      await field(page, 'Garden').focus()
      await page.keyboard.type('On')
      await page.keyboard.press('ArrowRight')
      expect(await story(page, 'Garden').isVisible()).toBe(true)
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      // A crab is reached and pressed like any button.
      await ready(page)
      await crab(page, 'Garden').focus()
      await page.keyboard.press('Enter')
      await named('Garden')
    }))
})

describe('a crab around the pile', () => {
  for (const width of [360, 1280])
    test(`opens its story with a click, even one whose hand slips, at ${width} pixels`, () =>
      inHall(['Garden', 'Papers'], { width }, async ({ page, tell, speak }) => {
        await tell('Garden', 'ask')
        await speak('Papers')
        await crab(page, 'Papers').waitFor()
        await page.waitForTimeout(1500)
        const at = await pointAt(page, 'Papers')
        await page.mouse.down()
        await page.mouse.move(at.x + 9, at.y + 9, { steps: 4 })
        await page.mouse.move(at.x + 4, at.y - 8, { steps: 4 })
        await page.mouse.up()
        await story(page, 'Papers').waitFor()
      }))

  test('stands still under the pointer and under the focus', () =>
    inHall(['Garden', 'Papers', 'Rest'], { width: 1280 }, async ({ page, speak }) => {
      for (const name of ['Garden', 'Papers', 'Rest']) await speak(name)
      await page.getByText('3 stories for you').waitFor()
      await ready(page)
      await pointAt(page, 'Garden')
      await page.waitForTimeout(200)
      const still = await middleOf(page, 'Garden')
      await page.waitForTimeout(3000)
      expect(await middleOf(page, 'Garden')).toEqual(still)
      await page.mouse.move(400, 300)
      await page.keyboard.press('Tab')
      await crab(page, 'Papers').focus()
      await page.waitForTimeout(200)
      const focused = await middleOf(page, 'Papers')
      await page.waitForTimeout(3000)
      expect(await middleOf(page, 'Papers')).toEqual(focused)
    }))

  test('stands still once it walks under a pointer at rest', () =>
    inHall(['Garden', 'Papers', 'Rest'], { width: 1280 }, async ({ page, speak }) => {
      for (const name of ['Garden', 'Papers', 'Rest']) await speak(name)
      await page.getByText('3 stories for you').waitFor()
      await ready(page)
      const under = (at: { x: number; y: number }) =>
        page.evaluate(
          ({ x, y }) =>
            document.elementFromPoint(x, y)?.closest('[data-crab]')?.getAttribute('data-crab') ??
            null,
          at,
        )
      // The pointer rests just ahead of one that walks, rather than where one may pass some day.
      const found = await (async () => {
        for (let i = 0; i < 60; i++) {
          for (const name of ['Garden', 'Papers', 'Rest']) {
            const before = await middleOf(page, name)
            await page.waitForTimeout(150)
            const now = await middleOf(page, name)
            const went = Math.hypot(now.x - before.x, now.y - before.y)
            if (went < 2) continue
            const half = (await crab(page, name).boundingBox())!.width / 2
            const ahead = {
              x: now.x + ((now.x - before.x) / went) * (half + 14),
              y: now.y + ((now.y - before.y) / went) * (half + 14),
            }
            await page.mouse.move(ahead.x, ahead.y)
            if ((await under(ahead)) !== null) continue
            for (let k = 0; k < 20; k++) {
              const id = await under(ahead)
              if (id !== null) {
                // One that leaps goes on until it touches the floor, maybe past the pointer.
                const mood = await page.locator(`[data-crab="${id}"]`).getAttribute('data-mood')
                if (mood === 'flying') break
                return ahead
              }
              await page.waitForTimeout(100)
            }
          }
        }
        throw new Error('No crab walked under the pointer.')
      })()
      // The browser says a little later that the pointer is on it, later still on a busy computer.
      await page.waitForFunction(
        ({ x, y }) =>
          document.elementFromPoint(x, y)?.closest('[data-crab]')?.getAttribute('data-mood') ===
          'planted',
        found,
        { timeout: 2000 },
      )
      const there = page.locator(`[data-crab="${await under(found)}"]`)
      const still = await there.boundingBox()
      await page.waitForTimeout(1500)
      expect(await there.boundingBox()).toEqual(still)
      expect(await there.getAttribute('data-mood')).toBe('planted')
    }))

  test('takes a finger that slips as a click, and one that throws as a throw', () =>
    inHall(['Garden'], { width: 360 }, async ({ page, context, speak }) => {
      await speak('Garden')
      await crab(page, 'Garden').waitFor()
      await page.waitForTimeout(1500)
      const cdp = await context.newCDPSession(page)
      const finger = async (by: number) => {
        const { x, y } = await middleOf(page, 'Garden')
        const side = x < 180 ? 1 : -1
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] })
        for (let i = 1; i <= 6; i++)
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x: x + (side * by * i) / 6, y }],
          })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      }
      await finger(120)
      await page.waitForTimeout(2500)
      expect(await page.getByRole('dialog').count()).toBe(0)
      await finger(12)
      await story(page, 'Garden').waitFor()
    }))

  test('is carried and thrown, opens nothing then, and never takes the click of a button', () =>
    inHall(['Garden', 'Papers', 'Rest'], { width: 1280 }, async ({ page, speak }) => {
      for (const name of ['Garden', 'Papers', 'Rest']) await speak(name)
      await page.getByText('3 stories for you').waitFor()
      await ready(page)
      for (const name of ['Garden', 'Papers', 'Rest', 'Garden', 'Papers', 'Rest']) {
        await pointAt(page, name)
        await page.mouse.down()
        const away = { x: 420, y: 250 }
        await page.mouse.move(away.x, away.y, { steps: 12 })
        expect(await crab(page, name).getAttribute('data-mood')).toBe('carried')
        // Thrown at "Later", with the speed of the hand.
        const later = (await button(page, 'Later').boundingBox())!
        const to = { x: later.x + later.width / 2, y: later.y + later.height / 2 }
        for (let i = 1; i <= 6; i++)
          await page.mouse.move(
            away.x + ((to.x - away.x) * i) / 8,
            away.y + ((to.y - away.y) * i) / 8,
          )
        await page.mouse.up()
        for (let i = 0; i < 12; i++) {
          expect(await buttonsAreFree(page)).toBe(true)
          await page.waitForTimeout(40)
        }
        expect(await page.getByRole('dialog').count()).toBe(0)
      }
      await press(button(page, 'Later'))
      await pile(page).waitFor({ state: 'detached' })
    }))

  test('moves by itself in nothing for a person who asked for less motion', () =>
    inHall(['Garden', 'Papers'], { width: 1280, calm: true }, async ({ page, speak }) => {
      await speak('Garden')
      await speak('Papers')
      await page.getByText('2 stories for you').waitFor()
      await page.waitForTimeout(300)
      const places = async () => [await middleOf(page, 'Garden'), await middleOf(page, 'Papers')]
      const before = await places()
      expect(await plays(page)).toBe(false)
      expect(await places()).toEqual(before)
      // They still move it where they want, and it stays there.
      const [at] = before
      await page.mouse.move(at!.x, at!.y)
      await page.mouse.down()
      await page.mouse.move(420, 260, { steps: 10 })
      await page.waitForTimeout(600)
      await page.mouse.up()
      const put = await middleOf(page, 'Garden')
      expect(Math.hypot(put.x - 420, put.y - 260)).toBeLessThan(4)
      await page.waitForTimeout(500)
      expect(await middleOf(page, 'Garden')).toEqual(put)
      expect(await plays(page)).toBe(false)
    }))

  test('costs nothing while nobody sees it', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, speak }) => {
      await speak('Garden')
      await crab(page, 'Garden').waitFor()
      expect(await plays(page)).toBe(true)
      await press(button(page, 'Open it'))
      await story(page, 'Garden').waitFor()
      expect(await plays(page)).toBe(false)
    }))

  test('leaves the page of a phone to scroll, from anywhere but a crab', () =>
    inHall(['Garden'], { width: 360, height: 420 }, async ({ page, context, speak }) => {
      await speak('Garden')
      await crab(page, 'Garden').waitFor()
      const hall = page.locator('.wica-hall')
      const cdp = await context.newCDPSession(page)
      const swipe = async (x: number, from: number, to: number) => {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchStart',
          touchPoints: [{ x, y: from }],
        })
        for (let i = 1; i <= 8; i++)
          await cdp.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{ x, y: from + ((to - from) * i) / 8 }],
          })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await page.waitForTimeout(400)
      }
      await swipe(180, 330, 180)
      expect(await hall.evaluate((e) => e.scrollTop)).toBeGreaterThan(40)
      await hall.evaluate((e) => (e.scrollTop = 0))
      const at = await middleOf(page, 'Garden')
      await swipe(at.x, at.y, at.y + (at.y < 210 ? 90 : -90))
      expect(await hall.evaluate((e) => e.scrollTop)).toBe(0)
    }))
})

/** The middle of what is on the screen, to press there once something else is. */
const centreOf = async (target: ReturnType<typeof button>) => {
  const box = (await target.boundingBox())!
  return [box.x + box.width / 2, box.y + box.height / 2] as const
}
/** Whether the question still waits after a moment. */
const stillAsks = async (page: Page) => {
  await page.waitForTimeout(1200)
  expect(await page.getByRole('dialog').getByText('Which day suits you?').isVisible()).toBe(true)
}

// A person whose hand presses twice loses nothing and sends nothing: what they pressed was replaced
// before the second press, which was never meant for what came.
describe('a press meant for what was on the screen', () => {
  for (const gap of [120, 250, 400])
    test(`answers nothing in the story it opens, ${gap} ms later`, () =>
      inHall(['Garden'], { width: 1440 }, async ({ page, tell }) => {
        await tell('Garden', 'ask')
        await press(button(page, 'Open it'))
        const answer = await centreOf(button(page, /^Monday/u))
        await page.keyboard.press('Escape')
        await page.getByRole('dialog').waitFor({ state: 'detached' })
        await press(button(page, 'Open it'))
        await page.waitForTimeout(gap)
        await page.mouse.click(...answer)
        await stillAsks(page)
        // Pressed on purpose, it answers.
        await press(button(page, /^Monday/u))
        await page.getByRole('dialog').waitFor({ state: 'detached' })
      }))

  test('allows nothing for good on a request that shows a secret', () =>
    inHall(['Garden'], { width: 1440 }, async ({ page, tell }) => {
      await tell('Garden', 'vault')
      await press(button(page, 'Open it'))
      const always = await centreOf(button(page, /^Always allow/u))
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await press(button(page, 'Open it'))
      await page.waitForTimeout(250)
      await page.mouse.click(...always)
      await page.waitForTimeout(1200)
      expect(await button(page, /^Always allow/u).isVisible()).toBe(true)
    }))

  test('answers nothing from a crab pressed twice with a finger', () =>
    inHall(['Garden'], { width: 360 }, async ({ page, tell }) => {
      await tell('Garden', 'ask')
      await press(button(page, 'Open it'))
      const answer = await centreOf(button(page, /^Monday/u))
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await page.waitForTimeout(1200)
      const { x, y } = await middleOf(page, 'Garden')
      await page.touchscreen.tap(x, y)
      await story(page, 'Garden').waitFor()
      await page.touchscreen.tap(...answer)
      await stillAsks(page)
    }))

  test('opens nothing of the hall that comes back after "Later"', () =>
    inHall(['Garden'], { width: 360 }, async ({ page, speak }) => {
      await speak('Garden')
      await press(button(page, 'Later'))
      const make = button(page, 'New…')
      await make.waitFor()
      await page.touchscreen.tap(...(await centreOf(make)))
      await page.waitForTimeout(500)
      expect(new URL(page.url()).pathname).toBe('/')
      await makesWicamarade(page)
      await page.waitForURL((url) => url.pathname === '/new-wicamarade')
    }))

  for (const gap of [100, 600])
    test(`does not answer the story that follows an answer, ${gap} ms after it came`, () =>
      inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, tell }) => {
        await tell('Garden', 'ask')
        await tell('Papers', 'ask')
        await page.getByText('2 stories for you').waitFor()
        await press(button(page, 'Open them'))
        const answer = await centreOf(button(page, /^Monday/u))
        await press(button(page, /^Monday/u))
        await story(page, 'Papers').waitFor()
        await page.waitForTimeout(gap)
        await page.mouse.click(...answer)
        await stillAsks(page)
        expect(await story(page, 'Papers').isVisible()).toBe(true)
      }))

  test('skips no story from "Next", with a double click or a key held down', () =>
    inHall(['Garden', 'Papers', 'Rest'], { width: 1280 }, async ({ page, url, speak }) => {
      for (const name of ['Garden', 'Papers', 'Rest']) await speak(name)
      await page.getByText('3 stories for you').waitFor()
      await ready(page)
      await press(button(page, 'Open them'))
      const next = await centreOf(button(page, 'Next'))
      await ready(page)
      await page.mouse.click(...next)
      await page.waitForTimeout(250)
      await page.mouse.click(...next)
      await page.waitForTimeout(700)
      expect(await story(page, 'Papers').isVisible()).toBe(true)
      await page.keyboard.press('ArrowLeft')
      await ready(page)
      await button(page, 'Next').focus()
      await page.keyboard.press('ArrowLeft')
      await story(page, 'Garden').waitFor()
      await ready(page)
      // The keys a held key repeats, for longer than anything stays new.
      for (let i = 0; i < 60; i++) {
        await page.keyboard.down('Enter')
        await page.waitForTimeout(50)
      }
      await page.keyboard.up('Enter')
      expect(await story(page, 'Papers').isVisible()).toBe(true)
      // The one that never showed still waits.
      await page.goto(url)
      await page.getByText('1 story for you').waitFor()
    }))

  test('counts no news as read that did not stay in front of the person', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, speak }) => {
      await speak('Garden')
      await speak('Papers')
      await page.getByText('2 stories for you').waitFor()
      await press(button(page, 'Open them'))
      await story(page, 'Garden').waitFor()
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await page.waitForTimeout(1200)
      await page.getByText('2 stories for you').waitFor()
    }))

  test('shows that what came is not ready, and leaves no button dead under repeated presses', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, tell }) => {
      await tell('Garden', 'ask')
      await press(button(page, 'Open it'))
      const answer = button(page, /^Monday/u)
      await answer.waitFor()
      const seen = () => answer.evaluate((e) => Number(getComputedStyle(e).opacity))
      expect(await seen()).toBeLessThan(0.6)
      const began = Date.now()
      const where = await centreOf(answer)
      while (Date.now() - began < 4000 && (await answer.isVisible())) {
        await page.mouse.click(...where)
        await page.waitForTimeout(300)
      }
      await page.getByRole('dialog').waitFor({ state: 'detached' })
    }))
})

describe('what the person begins in a story', () => {
  test('stays in that story, in a channel and in the room of one Wicamarade', () =>
    inHall(['Gardener', 'Cook'], { width: 1280 }, async ({ page, ids, speak }) => {
      const channel = await page.evaluate(
        async (agents) => {
          const answer = await fetch('/api/channels', {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ name: 'House', agents }),
          })
          return (await answer.json()) as { id: string }
        },
        [ids.Gardener!, ids.Cook!],
      )
      await page.evaluate(async (id) => {
        await fetch(`/api/conversations/${id}/messages`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ parts: [{ type: 'text', text: '@Gardener @Cook ask' }] }),
        })
      }, channel.id)
      await page.getByText('2 stories for you').waitFor()
      await speak('Cook')
      await page.getByText('3 stories for you').waitFor()
      await ready(page)
      await press(button(page, 'Open them'))
      const name = async () =>
        (await page.locator('.wica-story-name').filter({ visible: true }).textContent())!
      const words = (who: string) => field(page, who).filter({ visible: true })
      const first = await name()
      await words(first).fill('Only for the first')
      for (let i = 0; i < 2; i++) {
        await press(button(page, 'Next'))
        expect(await words(await name()).inputValue()).toBe('')
      }
      await press(button(page, 'Back'))
      await press(button(page, 'Back'))
      expect(await words(first).inputValue()).toBe('Only for the first')
    }))

  test('is not lost when it is a form half filled in', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, url, ids, tell }) => {
      await tell('Garden', 'form')
      await tell('Papers', 'ask')
      // Once allowed, its tool asks for details.
      await page.goto(`${url}/a/${ids['Garden']}`)
      await press(button(page, 'Allow once'))
      await page.getByLabel('People').waitFor()
      await page.goto(url)
      await page.getByText('2 stories for you').waitFor()
      await openFrom(page, 'Garden')
      const people = page.getByRole('dialog').getByLabel('People')
      await people.waitFor()
      await people.fill('4')
      const [away, back] = (await button(page, 'Next').count())
        ? ['Next', 'Back']
        : ['Back', 'Next']
      await press(button(page, away!))
      await story(page, 'Papers').waitFor()
      await press(button(page, back!))
      await story(page, 'Garden').waitFor()
      expect(await people.inputValue()).toBe('4')
    }))

  test('is sent once on a slow network, whatever they do meanwhile', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, tell, speak }) => {
      await tell('Garden', 'tool')
      await speak('Papers')
      await page.getByText('2 stories for you').waitFor()
      let sent = 0
      await page.route('**/messages', async (route) => {
        if (route.request().method() === 'POST') sent++
        await Bun.sleep(6000)
        await route.continue()
      })
      await press(button(page, 'Open them'))
      await field(page, 'Garden').fill('Yes, do')
      await press(button(page, 'Send'))
      await press(button(page, 'Next'))
      await story(page, 'Papers').waitFor()
      await press(button(page, 'Back'))
      await story(page, 'Garden').waitFor()
      await ready(page)
      await field(page, 'Garden').press('Enter')
      // Closed and opened again, the field is a new one: it does not offer the words again.
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await openFrom(page, 'Garden')
      expect(await field(page, 'Garden').inputValue()).toBe('')
      await field(page, 'Garden').press('Enter')
      await page.waitForTimeout(4000)
      expect(sent).toBe(1)
    }))

  test('comes back into a new field when it could not be sent', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, tell }) => {
      await tell('Garden', 'ask')
      await tell('Papers', 'ask')
      await page.getByText('2 stories for you').waitFor()
      await page.route('**/api/**', async (route) => {
        if (route.request().method() === 'GET') return route.continue()
        await Bun.sleep(4000)
        await route.abort()
      })
      await press(button(page, 'Open them'))
      await field(page, 'Garden').fill('On Sunday')
      await press(button(page, 'Send'))
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await openFrom(page, 'Garden')
      expect(await field(page, 'Garden').inputValue()).toBe('')
      await page.waitForFunction(
        () =>
          [...document.querySelectorAll('textarea')].find((e) => e.checkVisibility())?.value ===
          'On Sunday',
      )
    }))
})

/** The field of the room the person is in. */
const words = (page: Page) => page.locator('.wica-room-body .wic-composer-field')

describe('what the person began in a story that is gone', () => {
  for (const width of [360, 1280])
    test(`goes to the field of its room, after what is there, at ${width} pixels`, () =>
      inHall(['Garden'], { width }, async ({ page, url, ids, speak }) => {
        await page.goto(`${url}/a/${ids['Garden']}`)
        await words(page).fill('Written before')
        await page.goto(url)
        await speak('Garden')
        await press(button(page, 'Open it'))
        await field(page, 'Garden').fill('Bring the tree')
        // Read, the news is no story any more once the person closes.
        await page.waitForTimeout(1200)
        await page.keyboard.press('Escape')
        await page.getByText('Your words for Garden are in the field of its room.').waitFor()
        await page.goto(`${url}/a/${ids['Garden']}`)
        await words(page).waitFor()
        expect(await words(page).inputValue()).toBe('Written before\n\nBring the tree')
      }))

  test('goes there too when it could not be sent after closing, at 360 pixels', () =>
    inHall(['Garden'], { width: 360 }, async ({ page, url, ids, speak }) => {
      await speak('Garden')
      await press(button(page, 'Open it'))
      await page.route('**/messages', async (route) => {
        if (route.request().method() === 'GET') return route.continue()
        await Bun.sleep(2500)
        await route.abort()
      })
      await field(page, 'Garden').fill('On Sunday')
      await page.waitForTimeout(1200)
      await press(button(page, 'Send'))
      await page.keyboard.press('Escape')
      await page.getByText('Your words for Garden are in the field of its room.').waitFor()
      await page.unroute('**/messages')
      await page.goto(`${url}/a/${ids['Garden']}`)
      await words(page).waitFor()
      expect(await words(page).inputValue()).toBe('On Sunday')
    }))

  test('stays when it is a form whose request still waits, though the stories closed', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, url, ids, tell }) => {
      await tell('Garden', 'form')
      await page.goto(`${url}/a/${ids['Garden']}`)
      await press(button(page, 'Allow once'))
      await page.getByLabel('People').waitFor()
      await page.goto(url)
      await pile(page).waitFor()
      await openFrom(page, 'Garden')
      const people = page.getByRole('dialog').getByLabel('People')
      await people.fill('4')
      await page.keyboard.press('Escape')
      await page.getByRole('dialog').waitFor({ state: 'detached' })
      await pile(page).waitFor()
      await openFrom(page, 'Garden')
      expect(await people.inputValue()).toBe('4')
      await page.goto(url)
      await pile(page).waitFor()
      await openFrom(page, 'Garden')
      expect(await people.inputValue()).toBe('4')
    }))
})

/** The room of a Wicamarade in another tab of the same browser, behind the one in front. */
async function roomBehind(context: BrowserContext, address: string, late = false) {
  const tab = await context.newPage()
  await tab.addInitScript((asleep) => {
    Object.defineProperty(document, 'hidden', { get: () => true })
    // A tab the browser put to sleep hears nothing of the others until the person is back in it.
    if (asleep) addEventListener('storage', (event) => event.stopImmediatePropagation(), true)
  }, late)
  await tab.goto(address)
  await words(tab).waitFor()
  return tab
}
/** Waits until the field of a room holds exactly this. */
const holds = async (tab: Page, text: string) => {
  for (let i = 0; i < 50 && (await words(tab).inputValue()) !== text; i++) await Bun.sleep(100)
  expect(await words(tab).inputValue()).toBe(text)
}

describe('words begun in a room open in two tabs', () => {
  for (const width of [360, 1440])
    for (const late of [false, true])
      test(`receive those of a closed story${late ? ', in a tab that slept' : ''}, at ${width} pixels`, () =>
        inHall(['Garden'], { width }, async ({ page, context, url, ids, speak }) => {
          const address = `${url}/a/${ids['Garden']}`
          const behind = await roomBehind(context, address, late)
          await words(behind).fill('Written before')
          await speak('Garden')
          await press(button(page, 'Open it'))
          await field(page, 'Garden').fill('Bring the tree')
          await page.waitForTimeout(1200)
          await page.keyboard.press('Escape')
          await page.getByText('Your words for Garden are in the field of its room.').waitFor()
          if (!late) {
            await holds(behind, 'Written before\n\nBring the tree')
            const cursor = await words(behind).evaluate(
              (e) => (e as HTMLTextAreaElement).selectionEnd,
            )
            expect(cursor).toBe('Written before'.length)
          }
          await words(behind).focus()
          await behind.keyboard.type(', twice')
          await holds(behind, 'Written before, twice\n\nBring the tree')
          await page.goto(address)
          await holds(page, 'Written before, twice\n\nBring the tree')
        }))

  for (const width of [360, 1440])
    test(`are typed in both without a loss, and leave both once sent, at ${width} pixels`, () =>
      inHall(['Garden'], { width }, async ({ page, context, url, ids }) => {
        const address = `${url}/a/${ids['Garden']}`
        const behind = await roomBehind(context, address)
        await page.goto(address)
        await words(page).focus()
        await page.keyboard.type('One')
        await holds(behind, 'One')
        await words(behind).press('End')
        await behind.keyboard.type(' two')
        await holds(page, 'One two')
        await words(page).press('Home')
        await page.keyboard.type('Zero ')
        await holds(behind, 'Zero One two')
        await words(page).press('Enter')
        for (const tab of [page, behind]) await holds(tab, '')
      }))

  test('wait for the word being dictated, which stays whole', () =>
    inHall(['Garden'], { width: 1440 }, async ({ page, context, url, ids }) => {
      const address = `${url}/a/${ids['Garden']}`
      const behind = await roomBehind(context, address)
      await page.goto(address)
      await words(page).focus()
      const hand = await context.newCDPSession(page)
      const compose = (text: string) =>
        hand.send('Input.imeSetComposition', {
          text,
          selectionStart: text.length,
          selectionEnd: text.length,
        })
      await compose('Bring')
      await holds(page, 'Bring')
      await words(behind).press('End')
      await behind.keyboard.type(' from the other tab')
      await page.waitForTimeout(300)
      await compose('Bring the tree')
      await holds(page, 'Bring the tree')
      await hand.send('Input.insertText', { text: 'Bring the tree in' })
      for (const tab of [page, behind]) await holds(tab, 'Bring the tree in from the other tab')
    }))
})

test('the pile comes back after the last story, though the focus went into the quick question', () =>
  inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, speak }) => {
    await speak('Garden')
    await press(button(page, 'Open it'))
    await story(page, 'Garden').waitFor()
    await page.waitForTimeout(1200)
    await press(button(page, 'Finish'))
    const ask = page.getByRole('textbox', { name: 'A quick question' })
    await ask.waitFor()
    // The page itself put the focus there.
    await page.waitForFunction(() => document.activeElement?.closest('.wica-hall-ask') !== null)
    await speak('Papers')
    await pile(page).waitFor()
  }))

const look = (e: Element) => {
  const { fontSize, fontWeight, color } = getComputedStyle(e)
  return [fontSize, fontWeight, color]
}

test('a story shows everything a Wicamarade said in the turn it woke by itself for', () =>
  inHall(['Garden'], { width: 1280 }, async ({ page, speak }) => {
    await speak('Garden', 'gas')
    await press(button(page, 'Open it'))
    const sheet = page.getByRole('dialog').locator('.wica-result')
    const leak = sheet.getByText('There is a gas leak: call the plumber at once.')
    const noted = sheet.getByText('Noted.', { exact: true })
    await leak.waitFor()
    expect(await noted.evaluate(look)).toEqual(await leak.evaluate(look))
  }))

describe('what was said before any device was open', () => {
  test('makes a story, and its reply counts beside the room', () =>
    inHall([], { width: 1280 }, async ({ page, context, url }) => {
      // No page of Wica is open while a Wicamarade is made and speaks.
      await page.goto('about:blank')
      const post = async (path: string, data: object) =>
        (await (await context.request.post(new URL(path, url).href, { data })).json()) as {
          id: string
          url: string
        }
      const { id } = await post('/api/agents', { name: 'Night' })
      const hook = await post(`/api/agents/${id}/webhook`, {})
      await fetch(new URL(hook.url, url), { method: 'POST', body: 'frost' })
      await Bun.sleep(1500)
      await page.goto(url)
      await press(button(page, 'Open it'))
      await page.getByRole('dialog').getByText('Night tells you', { exact: true }).waitFor()
    }))
})

test('a dictation that begins in an empty quick question keeps its field', () =>
  inHall(['Garden'], { width: 1280 }, async ({ page, speak }) => {
    const ask = page.getByRole('textbox', { name: 'A quick question' })
    await ask.click()
    await speak('Garden')
    await page.getByText('Something waits for you.').waitFor()
    await page.keyboard.insertText('Remind me to call mum')
    expect(await ask.inputValue()).toBe('Remind me to call mum')
    await ask.fill('')
    // A press on a door from there opens the door, and not nothing.
    await page
      .locator('.wica-doors')
      .getByRole('link', { name: /^Garden/u })
      .click()
    await page.locator('.wica-room-body').waitFor()
  }))

for (const width of [360, 1280])
  test(`a story is read whole in a window 400 px high, at ${width} pixels`, () =>
    inHall(['Garden'], { width, height: 400 }, async ({ page, tell }) => {
      await tell('Garden', 'ask')
      await press(button(page, 'Open it'))
      const question = page.getByRole('dialog').getByText('Which day suits you?')
      await question.waitFor()
      const seen = await question.evaluate((e) => {
        const { top, bottom, left } = e.getBoundingClientRect()
        const on = (y: number) => e.contains(document.elementFromPoint(left + 4, y))
        return on(top + 3) && on(bottom - 3) && bottom < innerHeight
      })
      expect(seen).toBe(true)
      // What scrolls under the question is most of the window.
      const room = await page.locator('.wica-stories').evaluate((e) => {
        const box = [...document.querySelectorAll('.wica-story, .wica-stories')].filter(
          (one) => /auto|scroll/u.test(getComputedStyle(one).overflowY) && one.checkVisibility(),
        )
        return (
          Math.max(...box.map((one) => one.clientHeight), 0) /
          e.ownerDocument.defaultView!.innerHeight
        )
      })
      expect(room).toBeGreaterThan(0.6)
      await button(page, 'Finish').scrollIntoViewIfNeeded()
      await press(button(page, 'Finish'))
      await page.getByRole('dialog').waitFor({ state: 'detached' })
    }))

const row = (page: Page, name: string) =>
  page.getByRole('link', { name: new RegExp(`^${name}`, 'u') }).first()
const unread = async (page: Page, name: string) =>
  /\d unread/u.test((await row(page, name).getAttribute('aria-label')) ?? '')

describe('what the person has seen, on two devices of one account', () => {
  test('is seen on the other one without a reload, and a request stays until it is answered', () =>
    inHall(
      ['Garden', 'Papers', 'Rest'],
      { width: 1280 },
      async ({ page, tell, another, speak }) => {
        const phone = await another()
        await tell('Garden', 'ask')
        await speak('Papers')
        for (const one of [page, phone]) await one.getByText('2 stories for you').waitFor()
        await press(button(page, 'Open them'))
        await story(page, 'Garden').waitFor()
        await press(button(page, 'Next'))
        await story(page, 'Papers').waitFor()
        // Seen, the news leaves the pile of the phone; the question, seen too, still waits there.
        await phone.getByText('1 story for you').waitFor()
        await phone.getByText('1 needs your answer').waitFor()
        await press(button(page, 'Back'))
        await press(button(page, /^Monday/u))
        await pile(phone).waitFor({ state: 'detached' })
      },
    ))

  test('shows the answer that was kept when both answer one question at the same moment', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, tell, another }) => {
      const phone = await another()
      await tell('Garden', 'ask')
      for (const one of [page, phone]) await press(button(one, 'Open it'))
      const answers = [
        [page, button(page, /^Monday/u)],
        [phone, button(phone, /^Friday/u)],
      ] as const
      const told = answers.map(([one]) =>
        one
          .getByRole('dialog')
          .getByText(/^Answered/u)
          .evaluate((e) => e.textContent),
      )
      for (const [one, answer] of answers) {
        await answer.waitFor()
        await ready(one)
      }
      // Pressed without the checks of a click, during which the answer of the other one could take
      // the buttons away.
      const buttons = await Promise.all(answers.map(([, answer]) => answer.elementHandle()))
      await Promise.all(buttons.map((it) => it?.evaluate((e) => (e as HTMLElement).click())))
      const [first, second] = await Promise.all(told)
      expect(first).toMatch(/^Answered: (Monday|Friday)/u)
      expect(second).toBe(first!)
    }))

  test('comes back from the one that was offline, and never becomes unseen', () =>
    inHall(['Garden', 'Papers'], { width: 1280 }, async ({ page, another, speak }) => {
      const phone = await another()
      await speak('Garden')
      await speak('Papers')
      for (const one of [page, phone]) await one.getByText('2 stories for you').waitFor()
      const lost = phone.context()
      await lost.setOffline(true)
      // Each reads one of the two while they cannot tell each other.
      await openFrom(phone, 'Garden')
      await phone.waitForTimeout(1200)
      await phone.keyboard.press('Escape')
      await phone.getByText('1 story for you').waitFor()
      await openFrom(page, 'Papers')
      await page.waitForTimeout(1200)
      await page.keyboard.press('Escape')
      await page.getByText('1 story for you').waitFor()
      await lost.setOffline(false)
      for (const one of [page, phone]) await pile(one).waitFor({ state: 'detached' })
      // Nor does a third browser, which never saw any of it.
      const third = await another(1280)
      await row(third, 'Garden').waitFor()
      await third.waitForTimeout(1500)
      expect(await pile(third).count()).toBe(0)
      expect(await unread(third, 'Garden')).toBe(false)
    }))

  test('keeps at the first opening what this browser had counted by itself', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, url, ids, speak }) => {
      await speak('Garden')
      await pile(page).waitFor()
      // As the browser was before the account kept it: one reply read, counted here alone.
      await page.evaluate((id) => localStorage.setItem(`wica:seen:${id}`, '1'), ids['Garden']!)
      await page.goto(url)
      await row(page, 'Garden').waitFor()
      await pile(page).waitFor({ state: 'detached' })
      expect(
        await page.evaluate((id) => localStorage.getItem(`wica:seen:${id}`), ids['Garden']!),
      ).toBe(null)
    }))

  test(
    'is not seen in a room left open with nobody there, and is at the next sign of them',
    () =>
      inHall(['Garden'], { width: 1280 }, async ({ page, url, ids, another, speak }) => {
        const phone = await another()
        await page.goto(`${url}/a/${ids['Garden']}`)
        await words(page).waitFor()
        // Nobody has touched that page for a while.
        await page.waitForTimeout(HERE_MS + 1000)
        await speak('Garden')
        await pile(phone).waitFor()
        await phone.waitForTimeout(2500)
        expect(await pile(phone).count()).toBe(1)
        // They read it without moving, then move: it is seen, everywhere.
        await page.mouse.move(300, 300)
        await page.mouse.move(320, 320)
        await pile(phone).waitFor({ state: 'detached' })
      }),
    120_000,
  )

  test('counts the unread replies of a channel beside it, for the account', () =>
    inHall(['Gardener', 'Cook'], { width: 1280 }, async ({ page, url, ids, another }) => {
      const post = (path: string, sent: object) =>
        page.evaluate(
          async ([to, what]) => {
            const answer = await fetch(to, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: what,
            })
            return (await answer.json()) as { id: string }
          },
          [path, JSON.stringify(sent)] as const,
        )
      const agents = [ids['Gardener'], ids['Cook']]
      const { id } = await post('/api/channels', { name: 'House', agents })
      await post(`/api/conversations/${id}/messages`, {
        parts: [{ type: 'text', text: '@Gardener @Cook ponder' }],
      })
      const both = page.getByRole('link', { name: /^House.*2 unread/u })
      await both.waitFor()
      // Opened only now, another device counts the same.
      const other = await another(1280)
      await other.getByRole('link', { name: /^House.*2 unread/u }).waitFor()
      expect(await pile(page).count()).toBe(0)
      await page.goto(`${url}/c/${id}`)
      await page.mouse.move(300, 300)
      // Who is in it stays in the name of its row; the count is gone.
      await other.getByRole('link', { name: /^House(?!.*unread)/u }).waitFor()
    }))
})

/** The passages the message of a room comments on. */
const papers = (page: Page) => page.locator('.wica-passages-written .wica-passage-open')

/** In the room at `address`, comments on the first of the two paragraphs of a text of its shelf. */
async function commentIn(page: Page, address: string, said: string) {
  const id = address.slice(address.lastIndexOf('/') + 1)
  await page.evaluate(async (room) => {
    await fetch(`/api/conversations/${room}/shelf`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'Letter', text: 'Come on Saturday.\n\nBring a chair.' }),
    })
  }, id)
  await page.goto(address)
  await words(page).waitFor()
  const tab = page.getByRole('tab', { name: /shelf/iu })
  if (!(await tab.isVisible())) await page.locator('[data-back-room]').click()
  await tab.waitFor()
  if (!(await page.locator('.wica-shelf').isVisible())) await tab.click()
  await page.locator('[data-thing]', { hasText: 'Letter' }).click()
  await page.locator('.wica-piece-row').first().hover()
  await page.getByRole('button', { name: 'Comment on “Come on Saturday.”' }).click()
  await page.keyboard.type(said)
  await holds(page, said)
  expect(await papers(page).count()).toBe(1)
}

/** Presses Enter in the field of the room: what each stretch of what is sent is about, and says. */
async function sentFrom(page: Page) {
  const sent = page.waitForRequest((it) => it.method() === 'POST' && it.url().includes('/api/'))
  await words(page).press('Enter')
  const body = (await sent).postDataJSON() as {
    readonly parts?: readonly { readonly text: string }[]
    readonly answer?: { readonly text: string }
  }
  const text = body.answer?.text ?? body.parts?.[0]?.text ?? ''
  return stretchesOf(text).map((it) => [it.about?.words ?? null, it.text])
}

describe('a passage commented on in the message of a room', () => {
  for (const width of [360, 1280])
    test(`stays apart from the words of a closed story, at ${width} pixels`, () =>
      inHall(['Garden'], { width }, async ({ page, url, ids, speak }) => {
        const address = `${url}/a/${ids['Garden']}`
        await commentIn(page, address, 'Shorter')
        await page.goto(url)
        await speak('Garden')
        await press(button(page, 'Open it'))
        await field(page, 'Garden').fill('Bring the tree')
        await page.waitForTimeout(1200)
        await page.keyboard.press('Escape')
        await page.getByText('Your words for Garden are in the field of its room.').waitFor()
        await page.goto(address)
        await papers(page).waitFor()
        await holds(page, 'Shorter')
        expect(await page.locator('.wica-passages-before textarea').inputValue()).toBe(
          'Bring the tree',
        )
        expect(await sentFrom(page)).toEqual([
          [null, 'Bring the tree'],
          ['Come on Saturday.', 'Shorter'],
        ])
        await page.locator('.wic-message-user .wica-passage').waitFor()
        await holds(page, '')
        expect(await papers(page).count()).toBe(0)
      }))

  test('answers the question of a story that waits, which then leaves the hall', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, url, ids, tell }) => {
      await tell('Garden', 'ask')
      await pile(page).waitFor()
      await commentIn(page, `${url}/a/${ids['Garden']}`, 'On this day')
      await page.locator('.wic-question').waitFor()
      expect(await sentFrom(page)).toEqual([['Come on Saturday.', 'On this day']])
      await page.locator('.wic-question').waitFor({ state: 'detached' })
      await holds(page, '')
      expect(await papers(page).count()).toBe(0)
      // Beside the question, what it was answered shows as the person reads it, without its marks.
      await page.getByText('“Come on Saturday.” (Letter) On this day').waitFor()
      await page.goto(url)
      await page.locator('.wica-hall').waitFor()
      await page.waitForTimeout(1000)
      expect(await pile(page).count()).toBe(0)
    }))

  for (const late of [false, true])
    test(`shows in another tab, and leaves both once sent${late ? ', though one slept' : ''}`, () =>
      inHall(['Garden'], { width: 1280 }, async ({ page, context, url, ids }) => {
        const address = `${url}/a/${ids['Garden']}`
        const behind = await roomBehind(context, address, late)
        await words(behind).fill('Hello')
        await commentIn(page, address, 'Shorter')
        // A tab that slept takes in what the others changed as soon as the person types there.
        await words(behind).press('End')
        await behind.keyboard.type(' please')
        await papers(behind).waitFor()
        await holds(page, 'Shorter please')
        expect(await sentFrom(page)).toEqual([
          [null, 'Hello'],
          ['Come on Saturday.', 'Shorter please'],
        ])
        await page.locator('.wic-message-user .wica-passage').waitFor()
        await holds(page, '')
        if (late) {
          await words(behind).press('End')
          await behind.keyboard.type('Again')
          await holds(behind, 'Again')
        } else await holds(behind, '')
        // Drawn just after the letter that brought the tab up to date.
        await papers(behind).waitFor({ state: 'detached', timeout: 2000 })
      }))

  test('comes back with its words into a new field when Wica refuses it', () =>
    inHall(['Garden'], { width: 1280 }, async ({ page, url, ids }) => {
      await commentIn(page, `${url}/a/${ids['Garden']}`, 'Shorter')
      await page.route('**/messages', async (route) => {
        if (route.request().method() === 'GET') return route.continue()
        await Bun.sleep(4000)
        await route.fulfill({ status: 403, json: { error: 'Forbidden' } })
      })
      await words(page).press('Enter')
      await page.getByRole('link', { name: 'Home' }).last().click()
      await page.locator('.wica-hall').waitFor()
      await page.locator(`a[href*="${ids['Garden']}"]`).first().click()
      await words(page).waitFor()
      // What is on its way is not offered again.
      expect(await words(page).inputValue()).toBe('')
      expect(await papers(page).count()).toBe(0)
      await papers(page).waitFor()
      await holds(page, 'Shorter')
    }))
})
