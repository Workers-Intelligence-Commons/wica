// The model used by default in a real browser (ADR 0065, the wica-interface skill, "Shown or
// hidden"): the composer's model button shows the provider's logo, the model and the thinking
// level without hovering, at a desk and on a phone; choosing there sets the Wicamarade's model;
// and Settings sets the person's own. It serves the web build with the demonstration Wica
// (test/e2e/wica.ts), which stays on this computer and calls no provider, and drives a headless
// Chromium.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then this file

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { out } from '../../scripts/out.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { atField } from './ready.ts'

setDefaultTimeout(30_000)
const STEP_MS = 5_000

const dist = out('index.html')

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''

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

/** What `read` gives once `done` holds of it, or after a few seconds, whatever it gives then. */
async function until<A>(read: () => Promise<A>, done: (value: A) => boolean): Promise<A> {
  const end = Date.now() + STEP_MS
  for (;;) {
    const value = await read()
    if (done(value) || Date.now() > end) return value
    await Bun.sleep(100)
  }
}

/** Picks the model whose name holds `words` in the open list, then closes it. */
async function pick(page: Page, words: string) {
  await page.getByRole('combobox', { name: 'Filter the models' }).fill(words)
  await page.getByRole('combobox', { name: 'Filter the models' }).press('Enter')
}

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('No web build: run `bun run build` in apps/web first.')
  wica = await startDemoWica('single-person')
  home = await mkdtemp(join(tmpdir(), 'wica-models-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

describe("the composer's model button", () => {
  for (const width of [1440, 360]) {
    test(`shows the provider, the model and the level without hovering, at ${width} pixels, and a choice there stays the Wicamarade's`, async () => {
      const { context, page } = await open(width)
      const made = await api(page, 'POST', '/api/agents', { name: `Seeds ${width}` })
      await page.goto(`${wica.url}/a/${made.body.id}`)
      await atField(page)
      const button = page.locator('.wica-model-button')
      // Until the models are read, the button says that they load.
      await page.locator('.wica-model-button-words', { hasNotText: 'Loading' }).waitFor()
      // The instance's own model answers a Wicamarade nobody chose one for: its provider's mark,
      // then its name and its level, in sight with nothing hovered.
      await expect(button.locator('.wica-model-button-words').innerText()).resolves.toBe(
        'Demo · Default',
      )
      await expect(button.locator('[aria-hidden="true"]').count()).resolves.toBe(1)
      await expect(button.getAttribute('aria-label')).resolves.toBe(
        'Demo · Default, through Wica. Change the model.',
      )
      const field = (await page.locator('.wic-composer-field').boundingBox())!
      const box = (await button.boundingBox())!
      expect(box.y).toBeGreaterThanOrEqual(field.y + field.height)
      expect(box.x).toBeGreaterThanOrEqual(0)
      expect(box.x + box.width).toBeLessThanOrEqual(width)
      expect(box.height).toBeGreaterThanOrEqual(44)

      await button.click()
      // This Wica's own model and the Test provider are no company: each has its own plain icon.
      const marks = await Promise.all(
        ['Wica', 'Test'].map((name) =>
          page
            .locator('.wica-model-list .wica-model-provider, .wica-model-tab')
            .filter({ hasText: name })
            .first()
            .locator('.wic-icon path')
            .getAttribute('d'),
        ),
      )
      expect(new Set(marks).size).toBe(2)
      await pick(page, 'replies')
      await page.getByRole('radio', { name: 'High' }).click()
      await page.keyboard.press('Escape')
      await expect(button.locator('.wica-model-button-words').innerText()).resolves.toBe(
        'Replies written in advance · High',
      )
      // The choice is the Wicamarade's from now on, kept by Wica, before any message.
      const kept = await until(
        async () => (await api(page, 'GET', `/api/agents/${made.body.id}`)).body,
        (agent) => agent.reasoning === 'high',
      )
      expect(kept).toMatchObject({ model: 'test/replies', reasoning: 'high' })
      await page.reload()
      await atField(page)
      // Until the models are read, the button says that they load.
      await page.locator('.wica-model-button-words', { hasNotText: 'Loading' }).waitFor()
      await expect(page.locator('.wica-model-button-words').innerText()).resolves.toBe(
        'Replies written in advance · High',
      )
      // On a phone, its words stay whole: they wrap rather than leave the window.
      const after = (await page.locator('.wica-model-button').boundingBox())!
      expect(after.x + after.width).toBeLessThanOrEqual(width)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width,
      )
      await context.close()
    })
  }
})

describe('the model used by default in Settings', () => {
  test("sets the person's own, which a Wicamarade without a model of its own then uses", async () => {
    const { context, page } = await open(1440)
    await page.goto(`${wica.url}/settings/models`)
    await page.getByRole('heading', { name: 'Model used by default' }).waitFor()
    const button = page.locator('.wica-model-button')
    await expect(button.locator('.wica-model-button-words').innerText()).resolves.toBe(
      'Demo · Default',
    )
    await page
      .getByText('Nobody chose one, so the first model you or this Wica reach answers.')
      .waitFor()
    await button.click()
    await pick(page, 'calls a tool')
    await page.getByRole('radio', { name: 'Low' }).click()
    await page.keyboard.press('Escape')
    const own = async () => (await api(page, 'GET', '/api/models/access/person/default')).body.own
    expect(await until(own, (set) => set?.reasoning === 'low')).toEqual({
      model: 'test/tools',
      reasoning: 'low',
    })
    await expect(button.locator('.wica-model-button-words').innerText()).resolves.toBe(
      'Calls a tool · Low',
    )

    const made = await api(page, 'POST', '/api/agents', { name: 'Default follower' })
    await page.goto(`${wica.url}/a/${made.body.id}`)
    const follows = page.locator('.wica-model-button-words')
    // It says that it loads the models until it knows them.
    await follows.filter({ hasNotText: 'Loading the models' }).waitFor()
    await expect(follows.innerText()).resolves.toBe('Calls a tool · Low')

    // Back to what this Wica chooses.
    await page.goto(`${wica.url}/settings/models`)
    await page.getByRole('button', { name: 'Let Wica choose' }).click()
    expect(await until(own, (set) => set === null)).toBeNull()
    await context.close()
  })
})
