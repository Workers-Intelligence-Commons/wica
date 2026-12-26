// Commenting on a passage of a text of the shelf (ADR 0073) in a real browser: one press puts the
// passage in the message, with the cursor after it, whatever the width; the message shows it as a
// piece of paper and never as marks; the Wicamarade receives enough to change that place and no
// other; and a press on it leads to the passage, to what it became, or says that it is gone.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import {
  afterAll,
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
import { placeWritten, stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
const pictures = process.env['WICA_PICTURES']
const LETTER = `# Fête

Venez samedi avec une chaise et un plat à partager.

Venez samedi avec une chaise et un plat à partager.

${Array.from({ length: 30 }, (_, i) => `Le voisin ${i + 1} apporte ce qu’il aime **bien** manger.`).join('\n\n')}

À samedi`
const TWICE = 'Venez samedi avec une chaise et un plat à partager.'

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''
let rooms = 0
/** The words of the last message the model received. */
let received = ''

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-comments-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home },
  })
  wica = await startDemoWica('single-person', 0, {
    delayMs: 10,
    script: (request) => {
      const from = request.view.findLastIndex((entry) => entry.kind === 'message')
      const message = request.view[from]
      if (message === undefined || !('parts' in message)) return null
      received = message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
      const asked = stretchesOf(received).filter(({ text }) => text.startsWith('Mets '))
      const done = request.view.slice(from).filter(({ kind }) => kind === 'tool_result').length
      const next = asked[done]
      if (next === undefined || next.about === null) return [{ type: 'text', text: 'Entendu.' }]
      return [
        {
          type: 'tool_call',
          callId: crypto.randomUUID(),
          tool: 'edit_on_shelf',
          input: {
            thing: next.about.thing,
            place: placeWritten(next.about),
            old: next.about.words,
            new: next.text.slice(5),
          },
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

const highlighted = (page: Page) =>
  page.evaluate(() =>
    [...(CSS.highlights.get('wica-passage') ?? [])].map((range) => (range as Range).toString()),
  )

describe.each([360, 768, 1280, 1440])('at %ipx', (width) => {
  let context: BrowserContext
  let page: Page
  let room = ''
  let letter = ''
  const errors: string[] = []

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
  beforeEach(async () => {
    room = (await api<{ id: string }>(page, 'POST', '/api/agents', { name: `Ida ${++rooms}` })).id
    letter = (
      await api(page, 'POST', `/api/conversations/${room}/shelf`, { name: 'Lettre', text: LETTER })
    ).id
    await page.goto(`${wica.url}/`)
    await page.locator(`a[href*="${room}"]`).first().click()
    await field().waitFor()
    if (width < 768) await page.locator('[data-back-room]').click()
    await page.getByRole('tab', { name: /shelf/iu }).waitFor()
    if (!(await page.locator('.wica-shelf').isVisible()))
      await page.getByRole('tab', { name: /shelf/iu }).click()
    await page.locator('[data-thing]', { hasText: 'Lettre' }).click()
    await page.locator('.wica-piece').first().waitFor()
  })

  const field = () => page.locator('.wica-room .wic-composer-field')
  const row = (nth: number) => page.locator('.wica-piece-row').nth(nth)
  const comment = async (nth: number) => {
    await row(nth).scrollIntoViewIfNeeded()
    if (width >= 768) await row(nth).hover()
    await row(nth).getByRole('button', { name: 'Comment' }).click()
  }
  const focused = () =>
    page.evaluate(() => document.activeElement?.classList.contains('wic-composer-field') === true)
  /** Under 1280 pixels, the open text lies over the messages: closes it to reach them. */
  const uncover = async () => {
    if (width >= 1280) return
    await page.getByRole('button', { name: 'Back to the shelf' }).click()
    if (width < 768) await page.keyboard.press('Escape')
    else await page.getByRole('tab', { name: /shelf/iu }).click()
    await page.locator('.wica-shelf').waitFor({ state: 'detached' })
  }
  const papers = () => page.locator('.wica-passages-written .wica-passage-open')
  const textNow = async () =>
    (await api<{ text: string }>(page, 'GET', `/api/shelf/${letter}`)).text
  const measured = async (name: string) => {
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      if (pictures)
        await page.screenshot({ path: join(pictures, `comment-${width}-${scheme}-${name}.png`) })
      const found = await page.evaluate(() => [
        ...globalThis.wicMeasures.sideways(),
        ...globalThis.wicMeasures.targets(),
        ...globalThis.wicaRules.cut(),
        ...globalThis.wicaRules.silent(),
      ])
      expect(found).toEqual([])
    }
  }

  if (width >= 768)
    test('the words of its button cover no word of the paragraph, and show whole', async () => {
      for (const nth of [0, 1, 2, 12]) {
        await row(nth).scrollIntoViewIfNeeded()
        await row(nth).hover()
        await row(nth).getByRole('button', { name: 'Comment' }).hover()
        const tip = row(nth).locator('.wic-tip')
        await tip.waitFor()
        const { covered, whole } = await tip.evaluate((element) => {
          const box = element.getBoundingClientRect()
          const words = document.createRange()
          words.selectNodeContents(
            element.closest('.wica-piece-row')!.querySelector('.wica-piece')!,
          )
          const lines = [...words.getClientRects()].filter(({ width: wide }) => wide > 0)
          // What clips the tooltip leaves its corners unpainted, a point just inside is enough.
          const paints = (x: number, y: number) => {
            element.style.pointerEvents = 'auto'
            const top = document.elementFromPoint(x, y)
            element.style.pointerEvents = ''
            return top === element
          }
          return {
            covered: lines.filter(
              (line) =>
                line.left < box.right &&
                line.right > box.left &&
                line.top < box.bottom &&
                line.bottom > box.top,
            ).length,
            whole:
              paints(box.left + 8, box.top + 4) &&
              paints(box.right - 8, box.top + 4) &&
              paints(box.left + 8, box.bottom - 4) &&
              paints(box.right - 8, box.bottom - 4),
          }
        })
        expect([nth, covered, whole]).toEqual([nth, 0, true])
        await page.mouse.move(2, 2)
      }
    })

  test('one press puts the paragraph in the message, and the Wicamarade changes that place only', async () => {
    await field().fill('Bonjour')
    const before = await row(2).boundingBox()
    // A screen reader tells the button of each paragraph from the others.
    const names = await page
      .locator('.wica-piece-comment button')
      .evaluateAll((all) => all.map((it) => it.getAttribute('aria-label')))
    expect(names).toContain('Comment on 2, “Venez samedi avec…”')
    expect(names).toContain('Comment on “Le voisin 8 apporte…”')
    expect(new Set(names).size).toBe(names.length)
    await comment(2)
    expect(await focused()).toBe(true)
    expect(await field().inputValue()).toBe('')
    expect(await papers().allInnerTexts()).toEqual([expect.stringContaining('Venez samedi')])
    // On the text itself, nothing moved.
    expect((await row(2).boundingBox())!.x).toBe(before!.x)
    await page.keyboard.type('Mets Venez dimanche.')
    await comment(10)
    expect(await focused()).toBe(true)
    await page.keyboard.type('Pourquoi lui ?')
    await measured('writing')
    // The passage the field is about is in sight, whatever was written before it.
    const last = (await papers().last().boundingBox())!
    expect(last.y + last.height).toBeLessThanOrEqual((await field().boundingBox())!.y + 1)
    expect(await field().isVisible()).toBe(true)
    await page.keyboard.press('Enter')
    await page.locator('.wic-message-user .wica-passage').nth(1).waitFor()
    expect(await papers().count()).toBe(0)
    const said = await page.locator('.wic-message-user').last().innerText()
    for (const words of ['Bonjour', 'Lettre', 'Mets Venez dimanche.', 'Pourquoi lui ?'])
      expect(said).toContain(words)
    expect(said).not.toMatch(/passage|place=/u)
    expect(said).not.toContain(letter)
    const now = await settledOn(textNow, (text) => text.includes('dimanche'))
    expect(now).toBe(LETTER.replace(`${TWICE}\n\n${TWICE}`, `${TWICE}\n\nVenez dimanche.`))
    expect(stretchesOf(received).map(({ about, text }) => [about?.words, text])).toEqual([
      [undefined, 'Bonjour'],
      [TWICE, 'Mets Venez dimanche.'],
      ['Le voisin 8 apporte ce qu’il aime **bien** manger.', 'Pourquoi lui ?'],
    ])

    // The message leads to what the passage became, and to the other one as it is.
    await page.reload()
    await page.locator('.wic-message-user .wica-passage-open').first().click()
    await page.getByText('These words changed since the comment').waitFor()
    expect(
      await settledOn(
        () => highlighted(page),
        (it) => it.length > 0,
      ),
    ).toEqual(['Venez dimanche.'])
    await measured('changed')
    await uncover()
    await page.locator('.wic-message-user .wica-passage-open').nth(1).click()
    expect(
      await settledOn(
        () => highlighted(page),
        (it) => it[0]?.includes('voisin 8') === true,
      ),
    ).toEqual(['Le voisin 8 apporte ce qu’il aime bien manger.'])
    expect(await page.getByText('These words changed since the comment').count()).toBe(0)
    const box = (await row(10).boundingBox())!
    const view = (await page.locator('.wica-text-scroll').boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(view.y - 1)
    expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height + 1)
    await measured('found')

    // Once the words are gone, then the text, the words commented on are still there to read.
    const all = await textNow()
    await api(page, 'PUT', `/api/shelf/${letter}/text`, {
      was: all,
      text: all.replace('Le voisin 8 apporte ce qu’il aime **bien** manger.\n\n', ''),
      action: crypto.randomUUID(),
    })
    await page.getByText('These words are not in the text any more').waitFor()
    expect(await page.locator('.wica-text-foot').innerText()).toContain('Le voisin 8 apporte')
    await api(page, 'PUT', `/api/shelf/${letter}/off`, {})
    await api(page, 'DELETE', `/api/shelf/${letter}`)
    await page.reload()
    await page.locator('.wic-message-user .wica-passage-open').nth(1).click()
    await page.getByText('This text is not on the shelf any more').waitFor()
    expect(await page.locator('.wica-passage-whole').innerText()).toBe(
      'Le voisin 8 apporte ce qu’il aime bien manger.',
    )
    await measured('gone')
  })

  test('chosen words are the passage, and removing it leaves what was written', async () => {
    // The words drawn bold are chosen in the text as it reads.
    await row(5).scrollIntoViewIfNeeded()
    await row(5)
      .locator('.wica-piece')
      .evaluate((it) => {
        const words = document.createTreeWalker(it, NodeFilter.SHOW_TEXT)
        for (let node = words.nextNode(); node !== null; node = words.nextNode())
          if (node.textContent === 'bien') getSelection()!.selectAllChildren(node.parentElement!)
      })
    await comment(5)
    expect(await papers().innerText()).toContain('bien')
    expect(await papers().innerText()).not.toContain('voisin')
    await page.keyboard.type('Trop')
    // A reload keeps the message begun.
    await page.reload()
    await papers().waitFor()
    expect(await field().inputValue()).toBe('Trop')
    await page.getByRole('button', { name: 'Remove this passage' }).click()
    expect(await papers().count()).toBe(0)
    expect(await field().inputValue()).toBe('Trop')
  })

  test('the piece being written can be commented, by keyboard too, and is not changed', async () => {
    await page.locator('.wica-piece').nth(4).click()
    const writing = page.locator('.wica-writing textarea')
    await writing.evaluate((it: HTMLTextAreaElement) => it.setSelectionRange(3, 9))
    await page.locator('.wica-writing').getByRole('button', { name: 'Comment' }).focus()
    await page.keyboard.press('Enter')
    expect(await focused()).toBe(true)
    expect(await papers().innerText()).toContain('voisin')
    expect(await papers().innerText()).not.toContain('apporte')
    // The text gives its place back to the conversation, and still shows the passage.
    await writing.waitFor({ state: 'detached' })
    const box = (await row(4).boundingBox())!
    const view = (await page.locator('.wica-text-scroll').boundingBox())!
    expect(box.y).toBeGreaterThanOrEqual(view.y - 1)
    expect(box.y + box.height).toBeLessThanOrEqual(view.y + view.height + 1)
    const at = (await field().boundingBox())!
    expect(at.y).toBeGreaterThan(view.y + (width < 1280 ? view.height : 0))
    expect(at.y + at.height).toBeLessThanOrEqual(width < 768 ? 740 : 900)
    await Bun.sleep(1000)
    expect(await textNow()).toBe(LETTER)
  })
})
