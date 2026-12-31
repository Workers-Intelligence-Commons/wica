// The turns of a conversation in a real browser (the wica-interface skill, "The whole
// conversation, in the order it happened"): the steps as they come, what folds and what stays
// open, the same view after a reload, the failure seen without opening anything, the requests that
// never fold, the keyboard alone, and a long work on a phone. The demonstration model plays the
// turns (test/e2e/demo-model.ts).
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, chromium, type Page } from 'playwright-core'
import { VAULT_SECRET } from '../e2e/demo-model.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press, ready } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 15_000

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''

beforeAll(async () => {
  wica = await startDemoWica('single-person', 0, { delayMs: 25 })
  // The browser's home is a temporary folder, so it writes nothing in the person's.
  home = await mkdtemp(join(tmpdir(), 'wica-turns-browser-'))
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

/** The room of a new Wicamarade. */
async function room(name: string, width = 1280, dark = false) {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 860 },
    colorScheme: dark ? 'dark' : 'light',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  const page = await context.newPage()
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
  return { context, page }
}

const say = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.keyboard.press('Enter')
}

const line = (page: Page) => page.locator('button.wic-work-line').last()
const steps = (page: Page) => page.locator('.wic-step')
const reply = (page: Page, text: string) =>
  page.locator('.wic-message-assistant', { hasText: text })
const expanded = (page: Page) => line(page).getAttribute('aria-expanded')

/** The words of each step, in the order of the page. */
const told = (page: Page) =>
  page
    .locator('.wic-step, .wic-step-text')
    .evaluateAll((all) =>
      all.map((e) => (e.querySelector('.wic-step-line, .wica-markdown') ?? e).textContent!.trim()),
    )

/** What a finished turn says closed, then open. */
const read = async (at: Page) => {
  await line(at).waitFor()
  const closed = await line(at).textContent()
  await line(at).click()
  return { closed, steps: await told(at) }
}

async function finished(page: Page) {
  await reply(page, 'is missing.').waitFor()
  await page.locator('button.wic-work-line', { hasText: 'Worked' }).waitFor()
}

describe('a turn of several steps', () => {
  test('folds once answered, shows its failure closed, and opens on every step in order', async () => {
    const { context, page } = await room('Order')
    await say(page, 'Put my receipts in order')
    await finished(page)
    expect(await expanded(page)).toBe('false')
    // The steps leave the page once they have folded.
    await steps(page).first().waitFor({ state: 'detached' })
    expect(await page.getByText('1 step failed').isVisible()).toBe(true)
    await line(page).click()
    const shown = await told(page)
    const begins = [
      'Thought',
      'I will look in Notion first.',
      'Searched Notion for “greenhouse receipts”',
      'Thought',
      'Searched Notion for “greenhouse March”',
      'Searched Mail for “greenhouse March”',
      'Thought',
      'Wrote “Receipts 2026” in Notion',
    ]
    expect(shown).toHaveLength(begins.length)
    for (const [i, words] of begins.entries()) expect(shown[i]).toStartWith(words)
    await context.close()
  })

  test('reads the same after a reload and on another device', async () => {
    const { context, page } = await room('Same')
    await say(page, 'Put my receipts in order')
    await finished(page)
    const live = await read(page)
    await page.reload()
    expect(await read(page)).toEqual(live)
    const other = await context.browser()!.newContext()
    const second = await other.newPage()
    await second.goto(wica.launch)
    await second.waitForURL((url) => !url.pathname.startsWith('/auth'))
    await second.goto(page.url())
    expect(await read(second)).toEqual(live)
    await other.close()
    await context.close()
  })

  test('shows an image a tool returned as an image only, and gives its other files to download', async () => {
    const { context, page } = await room('Plans')
    await say(page, 'Make me a drawing')
    await reply(page, 'Here is the plan.').waitFor()
    await page.locator('button.wic-work-line', { hasText: 'Worked' }).waitFor()
    await line(page).click()
    await steps(page).first().locator('button').first().click()
    const image = page.getByRole('img', { name: 'An image' })
    await image.waitFor()
    // The picture is the one the store keeps, drawn whole, and its script did not run.
    const widths = await page
      .locator('.wic-step img')
      .evaluateAll((all) => all.map((it) => (it as HTMLImageElement).naturalWidth))
    expect(widths).toEqual([320])
    expect(await page.title()).not.toBe('the picture ran')
    const link = page.getByRole('link', { name: 'File application/pdf' })
    const address = await link.getAttribute('href')
    expect(address).toContain('/api/files/')
    const downloading = page.waitForEvent('download')
    await link.click()
    expect((await downloading).suggestedFilename()).toBe('file.pdf')
    await context.close()
  })

  test('writes a thought in front of the person, then folds it when the next step begins', async () => {
    const { context, page } = await room('Live')
    await say(page, 'Put my receipts in order')
    const first = steps(page).first()
    await first.locator('.wic-thought[aria-busy="true"]').waitFor()
    expect(await expanded(page)).toBe('true')
    await page.locator('.wic-step', { hasText: 'Notion for' }).first().waitFor()
    expect(await first.locator('button').first().getAttribute('aria-expanded')).toBe('false')
    await finished(page)
    await context.close()
  })

  test('keeps what the person opened and closed by hand, whatever the work does next', async () => {
    const { context, page } = await room('Hand')
    await say(page, 'Put my receipts in order')
    const search = page.locator('.wic-step', { hasText: 'greenhouse receipts' }).first()
    await search.locator('button').first().click()
    // Closed, then opened again by hand, the work stays open when the answer comes.
    await line(page).click()
    expect(await expanded(page)).toBe('false')
    await line(page).click()
    await finished(page)
    expect(await expanded(page)).toBe('true')
    expect(await search.locator('button').first().getAttribute('aria-expanded')).toBe('true')
    await context.close()
  })

  test('keeps a step the person opened open when the answer comes, whatever the line of the work does', async () => {
    const { context, page } = await room('Opened')
    // A window tall enough that nothing scrolls, so that only the opening of the step speaks.
    await page.setViewportSize({ width: 1280, height: 2400 })
    await say(page, 'Put my receipts in order')
    const search = page.locator('.wic-step', { hasText: 'greenhouse receipts' }).first()
    await search.locator('button').first().click()
    await finished(page)
    // The line of the work was never touched: it stays open around the step, which still shows.
    expect(await expanded(page)).toBe('true')
    expect(await search.locator('button').first().getAttribute('aria-expanded')).toBe('true')
    expect(await search.locator('.wica-line').count()).toBeGreaterThan(0)
    // Folded by hand, the work goes, and what was opened comes back with it.
    await line(page).click()
    await steps(page).first().waitFor({ state: 'detached' })
    await line(page).click()
    expect(await search.locator('button').first().getAttribute('aria-expanded')).toBe('true')
    await context.close()
  })

  test('shows what was sent and received, without the secret in it', async () => {
    const { context, page } = await room('Secret')
    await say(page, 'Put my receipts in order')
    await finished(page)
    await line(page).click()
    const mail = page.locator('.wic-step', { hasText: 'Searched Mail' })
    await mail.locator('button').first().click()
    const open = (await mail.textContent())!
    expect(open).toContain('Query: greenhouse March')
    expect(open).toContain('The mail did not answer.')
    expect(open).toContain('hidden by Wica')
    expect(await page.content()).not.toContain('demo-secret-42')
    // What came back is said in lines, and its exact text is one step deeper.
    const notion = page.locator('.wic-step', { hasText: 'greenhouse receipts' }).first()
    await notion.locator('button').first().click()
    const said = (await notion.locator('.wica-said').last().textContent())!
    expect(said).toContain('Glass panes')
    expect(said).not.toMatch(/[{}[\]"]/u)
    await notion.getByRole('button', { name: 'Show the exact text' }).last().click()
    expect(await notion.locator('.wica-exchanged').last().textContent()).toContain('"page"')
    await context.close()
  })

  test('opens by itself on the words the person looks for', async () => {
    const { context, page } = await room('Sought')
    await say(page, 'Put my receipts in order')
    await finished(page)
    await page.keyboard.press('Control+f')
    await page.keyboard.type('named it last week')
    await page.locator('.wic-thought', { hasText: 'named it last week' }).waitFor()
    await page.keyboard.press('Escape')
    await steps(page).first().waitFor({ state: 'detached' })
    await context.close()
  })
})

describe('a turn that only speaks', () => {
  test('shows the message and the answer, and a screen reader hears who speaks', async () => {
    const { context, page } = await room('Plain')
    await say(page, 'Hello')
    const answer = reply(page, 'You said: Hello')
    await answer.waitFor()
    await page.locator('.wic-work').waitFor({ state: 'detached' })
    const unseen = async (selector: string) =>
      page.locator(`${selector} .wic-unseen`).first().textContent()
    expect(await unseen('.wic-message-assistant')).toBe('Plain')
    expect(await unseen('.wic-message-user')).not.toBe('')
    await context.close()
  })
})

describe('a request in the middle of the work', () => {
  for (const width of [1280, 360])
    test(`stays in sight with the work open, then becomes a step, at ${width} pixels`, async () => {
      const { context, page } = await room(`Careful${width}`, width)
      await say(page, 'Be careful')
      const question = page.locator('.wic-question', { hasText: 'Which day suits you?' })
      await question.waitFor()
      expect(await expanded(page)).toBe('true')
      // Folding the work by hand never takes the request away.
      await line(page).click()
      expect(await question.isVisible()).toBe(true)
      expect(await question.evaluate((e) => e.closest('.wic-work') === null)).toBe(true)
      await question.getByText('Monday').click()
      const approval = page.locator('.wic-question', { hasText: 'May it use the tool' })
      await approval.waitFor()
      expect(await approval.evaluate((e) => e.closest('.wic-work') === null)).toBe(true)
      await page.getByRole('button', { name: 'Refuse once', exact: true }).click()
      await reply(page, 'It is settled').waitFor()
      await line(page).click()
      const shown = await told(page)
      expect(shown.some((s) => /^Asked you: Which day suits you\?.*Monday/u.test(s))).toBe(true)
      expect(shown.some((s) => s.includes('you refused it'))).toBe(true)
      expect(await page.getByText('step failed').count()).toBe(0)
      await context.close()
    })
})

describe('a request that holds a secret', () => {
  test('hides it in the room and in the hall, and shows it only when the person asks', async () => {
    const { context, page } = await room('Vault')
    await say(page, 'Use the vault')
    const sheet = page.locator('.wic-question', { hasText: 'May it use the tool' })
    await sheet.waitFor()
    expect(await sheet.textContent()).toContain('hidden by Wica')
    expect(await page.content()).not.toContain(VAULT_SECRET)
    // The same request in the hall, where it is answered too.
    await page.goto(wica.url)
    await press(page.getByRole('button', { name: /^Open/ }))
    await ready(page)
    const inHall = page.locator('.wica-stories .wic-question', { hasText: 'May it use the tool' })
    await inHall.waitFor()
    expect(await page.content()).not.toContain(VAULT_SECRET)
    await inHall.getByRole('button', { name: 'Show what Wica hides' }).click()
    await page.getByText(VAULT_SECRET).waitFor()
    await inHall.getByRole('button', { name: 'Hide it again' }).click()
    await page.getByText(VAULT_SECRET).waitFor({ state: 'detached' })
    await inHall.getByRole('button', { name: 'Refuse once', exact: true }).click()
    // Answered, it is a step like the others: hidden, with no button to show it.
    await page.goBack()
    await page.getByRole('textbox', { name: 'Message' }).waitFor()
    // The reply to the refusal lands first: the turn is drawn again when it does.
    await page.getByText('Done. The tool answered: Permission denied').waitFor({ timeout: 15_000 })
    await page.locator('button.wic-work-line').last().click()
    await steps(page).first().locator('button').first().click()
    expect(await page.content()).not.toContain(VAULT_SECRET)
    await context.close()
  })
})

describe('a request out of sight', () => {
  for (const width of [1280, 360])
    test(`is reached with one press, at ${width} pixels`, async () => {
      const { context, page } = await room(`Pointer${width}`, width)
      await say(page, 'Sort the dozens')
      await reply(page, 'All thirty boxes').waitFor({ timeout: 45_000 })
      // A long conversation: the sixty steps are open, as a person who looked left them.
      await line(page).click()
      await steps(page).nth(59).waitFor()
      await say(page, 'Be careful')
      // The person goes up to read, as a hand does, before the question comes.
      const list = page.locator('.wic-messages')
      const box = (await list.boundingBox())!
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
      await page.mouse.wheel(0, -4000)
      const question = page.locator('.wic-question', { hasText: 'Which day suits you?' })
      await question.waitFor()
      const seen = () =>
        question.evaluate((e) => {
          const at = e.getBoundingClientRect()
          const view = e.closest('.wic-messages')!.getBoundingClientRect()
          return Math.min(at.bottom, view.bottom) - Math.max(at.top, view.top) >= 96
        })
      const go = page.getByRole('button', { name: 'Go to the request' })
      await go.waitFor()
      expect(await seen()).toBe(false)
      await go.click()
      expect(await seen()).toBe(true)
      expect(await question.evaluate((e) => e.contains(document.activeElement))).toBe(true)
      // Nothing to point at once the request is in sight.
      await go.waitFor({ state: 'detached' })
      await context.close()
    })
})

describe('what the person reads while the work goes on', () => {
  test('stays open when the answer comes, and the work above it does not move away', async () => {
    const { context, page } = await room('Reading')
    await say(page, 'Sort the dozens')
    await steps(page).nth(12).waitFor()
    const list = page.locator('.wic-messages')
    const box = (await list.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.mouse.wheel(0, -300)
    await reply(page, 'All thirty boxes').waitFor({ timeout: 45_000 })
    await page.locator('button.wic-work-line', { hasText: 'Worked' }).waitFor()
    expect(await expanded(page)).toBe('true')
    expect(await steps(page).count()).toBeGreaterThan(40)
    await context.close()
  })

  test('folds as approved when nobody read it', async () => {
    const { context, page } = await room('Unread')
    await say(page, 'Sort the dozens')
    await reply(page, 'All thirty boxes').waitFor({ timeout: 45_000 })
    await page.locator('button.wic-work-line', { hasText: 'Worked' }).waitFor()
    expect(await expanded(page)).toBe('false')
    await context.close()
  })
})

describe('a short window', () => {
  test('keeps the conversation enough room to read at 200 % zoom on a 1280 by 800 window', async () => {
    const { context, page } = await room('Zoomed', 640)
    await say(page, 'Put my receipts in order')
    await finished(page)
    await page.setViewportSize({ width: 640, height: 400 })
    const height = await page.locator('.wic-messages').evaluate((e) => e.clientHeight)
    // Four lines of text and what leads them.
    expect(height).toBeGreaterThanOrEqual(200)
    await context.close()
  })
})

describe('the crab of a Wicamarade', () => {
  test('is in the same state in its room, on its wall and in the list of rooms', async () => {
    const { context, page } = await room('States')
    const states = () =>
      page.evaluate(() =>
        ['.wic-turn-figure', '.wica-wall', '.wica-side'].map((place) =>
          [...document.querySelectorAll(`${place} .wica-crab[data-state]`)]
            .filter(
              (crab) =>
                place !== '.wica-side' || crab.closest('a')?.textContent?.includes('States'),
            )
            .at(-1)
            ?.getAttribute('data-state'),
        ),
      )
    await say(page, 'Be careful')
    await page.locator('.wic-question').waitFor()
    expect(await states()).toEqual(['waiting', 'waiting', 'waiting'])
    await page.getByText('Monday').click()
    await page.getByRole('button', { name: 'Allow once', exact: true }).click()
    await reply(page, 'It is settled').waitFor()
    await page.locator('.wic-turn-figure [data-state="done"]').waitFor()
    expect(await states()).toEqual(['done', 'done', 'done'])
    await context.close()
  })
})

describe('the keyboard alone', () => {
  test('opens the work, then a step, and keeps its place when the work folds', async () => {
    const { context, page } = await room('Keyboard')
    await say(page, 'Put my receipts in order')
    await finished(page)
    await line(page).focus()
    await page.keyboard.press('Enter')
    await steps(page).first().waitFor()
    await page.keyboard.press('Tab')
    await page.keyboard.press('Space')
    await page.locator('.wic-thought').waitFor()
    const focused = () =>
      page.evaluate(() => document.activeElement?.className.toString().split(' ')[0])
    expect(await focused()).toBe('wic-step-line')
    await page.keyboard.press('Shift+Tab')
    expect(await focused()).toBe('wic-work-line')
    await page.keyboard.press('Enter')
    expect(await expanded(page)).toBe('false')
    await context.close()
  })
})

describe('a work of sixty steps', () => {
  test('keeps its line and its Stop button in sight on a phone, and folds from anywhere', async () => {
    const { context, page } = await room('Pinned', 360)
    const inView = (selector: string) =>
      page
        .locator(selector)
        .last()
        .evaluate((e) => {
          const box = e.getBoundingClientRect()
          return (
            document
              .elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
              ?.closest('button') === e
          )
        })
    await say(page, 'Sort the dozens')
    await steps(page).nth(24).waitFor()
    expect(await inView('.wic-work-head button:not(.wic-work-line)')).toBe(true)
    await reply(page, 'All thirty boxes').waitFor({ timeout: 45_000 })
    await page.locator('button.wic-work-line', { hasText: 'Worked' }).waitFor()
    await steps(page).first().waitFor({ state: 'detached' })
    await line(page).click()
    await steps(page).nth(40).locator('button').first().scrollIntoViewIfNeeded()
    expect(await inView('button.wic-work-line')).toBe(true)
    // Nothing shows between the top of the conversation and the line kept there.
    const gap = await page
      .locator('.wic-work-head')
      .last()
      .evaluate(
        (e) =>
          e.getBoundingClientRect().top - e.closest('.wic-messages')!.getBoundingClientRect().top,
      )
    expect(Math.abs(gap)).toBeLessThan(1)
    await line(page).click()
    await steps(page).first().waitFor({ state: 'detached' })
    expect(await inView('button.wic-work-line')).toBe(true)
    await context.close()
  })

  for (const [width, dark] of [
    [360, false],
    [360, true],
    [1280, false],
  ] as const)
    test(`opens at once and keeps every rule at ${width} pixels${dark ? ', dark' : ''}`, async () => {
      const { context, page } = await room(`Dozens${width}${dark}`, width, dark)
      await say(page, 'Sort the dozens')
      await reply(page, 'All thirty boxes').waitFor({ timeout: 45_000 })
      await page.locator('button.wic-work-line', { hasText: 'Worked' }).waitFor()
      expect(await line(page).textContent()).toContain('30 searches')
      const opening = await line(page).evaluate(async (button) => {
        const from = performance.now()
        ;(button as HTMLElement).click()
        await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve)))
        return performance.now() - from
      })
      expect(await steps(page).count()).toBe(60)
      // A press is answered before the person wonders whether it was heard.
      expect(opening).toBeLessThan(500)
      await steps(page).nth(1).locator('button').first().click()
      const problems = await page.evaluate(() => [
        ...globalThis.wicMeasures.sideways(),
        ...globalThis.wicMeasures.targets(),
        ...globalThis.wicMeasures.contrast(),
      ])
      expect(problems).toEqual([])
      await context.close()
    })
})
