// The one closed frame (ADR 0059) in a real Chrome, on a phone and on a wide screen: a page that a
// Connector's call brings and a page a Wicamarade writes both show in the frame, where Chrome first
// shows them without their scripts, since it cannot close direct connections; let run, a page reads
// neither Wica's cookies nor what Wica keeps in the browser nor the interface; its call that needs
// the person waits for their agreement, asked outside the frame, then reaches its server; and its
// message reaches its Wicamarade. The demonstration Wica (test/e2e/wica.ts) and its pretend calendar
// stay on this computer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { out } from '../../scripts/out.ts'
import { CALENDAR_URL } from '../../../../packages/core/test/connectors/apps-server.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'

setDefaultTimeout(90_000)
const STEP_MS = 15_000
const dist = out('index.html')
/** Where to keep a picture of each step, to look at them; none when absent. */
const pictures = process.env['WICA_PICTURES']

let browser: Browser
let home = ''

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('No web build: run `bun run build` in apps/web first.')
  home = await mkdtemp(join(tmpdir(), 'wica-pages-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home) await rm(home, { recursive: true, force: true })
})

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

/** The value `read` gives once it is `wanted`, or the last one it gave after `STEP_MS`. */
async function settledOn<T>(read: () => Promise<T>, wanted: (value: T) => boolean): Promise<T> {
  const until = Date.now() + STEP_MS
  let value = await read()
  while (!wanted(value) && Date.now() < until) {
    await Bun.sleep(100)
    value = await read()
  }
  return value
}

const say = async (page: Page, words: string) => {
  await page.locator('.wic-composer-field').fill(words)
  await page.locator('.wic-composer-field').press('Enter')
}

describe.each([360, 1440])('at %ipx', (width) => {
  let wica: Awaited<ReturnType<typeof startDemoWica>>
  let context: BrowserContext
  let page: Page

  /** The design system's measures that a page in a turn must keep: no sideways scrolling, targets of 44px. */
  const measured = async (name: string) => {
    if (pictures) await page.screenshot({ path: join(pictures, `pages-${width}-${name}.png`) })
    const found = await page.evaluate(() => [
      ...globalThis.wicMeasures.sideways(),
      ...globalThis.wicMeasures.targets(),
    ])
    expect(found).toEqual([])
    const box = await page.locator('.wica-page-frame').first().boundingBox()
    expect(box).not.toBeNull()
    expect((box?.x ?? -1) >= 0 && (box?.x ?? 0) + (box?.width ?? 0) <= width).toBe(true)
  }

  beforeAll(async () => {
    wica = await startDemoWica('single-person')
    const phone = width < 768
    context = await browser.newContext({
      viewport: { width, height: 900 },
      colorScheme: 'light',
      ...(phone ? { hasTouch: true, isMobile: true } : {}),
    })
    context.setDefaultTimeout(STEP_MS)
    await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
    page = await context.newPage()
    await page.goto(wica.launch)
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
    await api(page, 'POST', '/api/me/setup', {})
    // Something Wica keeps in the browser, which no page may read.
    await page.evaluate(() => localStorage.setItem('wica-kept', 'not for pages'))
  })
  afterAll(async () => {
    await context?.close()
    await wica?.stop()
  })

  test("a Connector's page shows in the closed frame, reaches nothing of Wica, and its call waits for the person", async () => {
    const added = await api(page, 'POST', '/api/connectors', {
      name: 'calendar',
      url: CALENDAR_URL,
    })
    expect(added.status).toBe(201)
    const made = await api(page, 'POST', '/api/agents', { name: 'Diary' })
    const room = made.body.id as string
    await api(page, 'PUT', `/api/agents/${room}/grants`, { connectors: [added.body.id] })
    // The week passes without asking; what the page adds is left to the person.
    await api(page, 'PUT', '/api/settings/permissions', {
      service: added.body.id,
      action: 'show_week',
      answer: 'yolo',
    })
    await page.goto(`${wica.interface}/a/${room}`)
    await say(page, 'Show my calendar')

    const sheet = page.locator('.wica-page').first()
    await sheet.getByText('Page from calendar').waitFor()
    const frame = page.frameLocator('iframe.wica-page-frame').first()
    await frame.getByRole('heading', { name: 'This week' }).waitFor()
    // Chrome cannot close direct connections, so the page shows without its scripts at first.
    expect(await frame.locator('#reach').textContent()).toBe('')
    await measured('connector-still')

    // The person sees the button before pressing it; a press while the room still scrolls is lost.
    await sheet.getByRole('button', { name: 'Let it run' }).scrollIntoViewIfNeeded()
    await sheet.getByRole('button', { name: 'Let it run' }).click()
    const reach = frame.locator('#reach')
    await expect(
      await settledOn(
        () => reach.textContent(),
        (v) => v === 'cookie refused | storage refused | parent refused',
      ),
    ).toBe('cookie refused | storage refused | parent refused')
    // Its policy holds once it runs: Wica's own server, which it did not declare, is out of reach.
    expect(
      await settledOn(
        () => frame.locator('#away').textContent(),
        (v) => v !== '',
      ),
    ).toBe('blocked')
    // It received the data of its call, which only the page reads.
    await frame.getByText('Dentist at nine').waitFor()
    // The frame has no address of its own.
    const inner = page.frames().find((one) => one !== page.mainFrame())
    expect(await inner?.evaluate(() => origin)).toBe('null')

    await frame.getByRole('button', { name: 'Add a swim' }).click()
    const asked = page.locator('.wic-question', { hasText: 'The page from calendar asks' })
    await asked.waitFor()
    await measured('connector-asks')
    // Nothing reached the server while the person had not agreed.
    expect(wica.appsCalls('calendar')).toEqual(['show_week'])
    // The room still settles as the question appears, and a pointer press that lands as it moves is
    // lost: the keyboard presses the button wherever it is.
    const allow = asked.getByRole('button', { name: 'Allow once', exact: true })
    await allow.focus()
    await page.keyboard.press('Enter')
    await expect(
      await settledOn(
        () => frame.locator('#said').textContent(),
        (v) => v === 'Added Swim.',
      ),
    ).toBe('Added Swim.')
    expect(wica.appsCalls('calendar')).toEqual(['show_week', 'add_event'])

    // A tool its server does not offer to pages is refused at once, though the rules leave the
    // call to the person: nobody is asked about a call that could not run, and nothing reaches it.
    await frame.getByRole('button', { name: 'Send mail' }).click()
    await expect(
      await settledOn(
        () => frame.locator('#said').textContent(),
        (v) => (v ?? '').startsWith('Refused:'),
      ),
    ).toStartWith('Refused:')
    expect(await asked.count()).toBe(0)
    expect(wica.appsCalls('mail')).toEqual([])

    // Its message reaches its Wicamarade as the page's, once for the person's click.
    await frame.getByRole('button', { name: 'Tell my Wicamarade' }).click()
    await expect(
      await settledOn(
        () => frame.locator('#said').textContent(),
        (v) => v === 'Told.',
      ),
    ).toBe('Told.')
    await page.getByText('The page sent: The week is fine.').first().waitFor()
    await measured('connector-done')

    // The person let it run once: coming back to the room, and opening Wica again, does not ask.
    await page.goto(`${wica.interface}/`)
    await page.goto(`${wica.interface}/a/${room}`)
    await page.locator('.wica-page').first().getByText('Page from calendar').waitFor()
    const again = page.frameLocator('iframe.wica-page-frame').first()
    await again.getByRole('heading', { name: 'This week' }).waitFor()
    await expect(
      await settledOn(
        () => again.locator('#reach').textContent(),
        (v) => v === 'cookie refused | storage refused | parent refused',
      ),
    ).toBe('cookie refused | storage refused | parent refused')
    expect(await page.getByRole('button', { name: 'Let it run' }).count()).toBe(0)
  })

  test('a browser that finds no way to connect just then still asks before a page runs', async () => {
    const found = await api(page, 'GET', '/api/agents')
    const room = (found.body.agents as { id: string; name: string }[]).find(
      ({ name }) => name === 'Diary',
    )!.id
    const other = await context.newPage()
    // It has direct connections, and offers none, as without a network.
    await other.addInitScript(() => {
      Object.assign(globalThis, {
        RTCPeerConnection: class {
          onicecandidate: ((event: { candidate: null }) => void) | null = null
          createDataChannel() {}
          createOffer = async () => ({})
          setLocalDescription = async () => this.onicecandidate?.({ candidate: null })
        },
      })
      try {
        // What the person let run before is not asked again.
        for (const key of Object.keys(localStorage))
          if (key.includes('run')) localStorage.removeItem(key)
      } catch {
        // A closed frame keeps nothing.
      }
    })
    await other.goto(`${wica.interface}/a/${room}`)
    await other.getByRole('button', { name: 'Let it run' }).first().waitFor()
    await other.close()
  })

  test("the frame's own document shows nothing where it would carry Wica's identity", async () => {
    // Framed by the interface without the closed frame's sandbox, it has Wica's address as origin.
    const ran = await page.evaluate(async (address) => {
      const frame = document.createElement('iframe')
      const loaded = new Promise((resolve) =>
        frame.addEventListener('load', resolve, { once: true }),
      )
      frame.src = address
      document.body.append(frame)
      await loaded
      frame.contentWindow?.postMessage({ wicaPage: '<p id="ran">ran</p>' }, '*')
      await new Promise((resolve) => setTimeout(resolve, 500))
      const found = frame.contentDocument?.getElementById('ran') !== null
      frame.remove()
      return found
    }, `${wica.interface}/page-frame.html`)
    expect(ran).toBe(false)
  })

  test('a page the Wicamarade wrote shows in the same frame, with its data, and sends what the person ticked', async () => {
    // A phone's height, where the frame is taller than what the room shows.
    await page.setViewportSize({ width, height: 740 })
    const made = await api(page, 'POST', '/api/agents', { name: 'Lists' })
    await page.goto(`${wica.interface}/a/${made.body.id}`)
    await say(page, 'Show me a page')
    const sheet = page.locator('.wica-page').first()
    await sheet.getByText('Page made by Lists').waitFor()
    // A page that arrives shows who made it and "Let it run" as it is drawn, with no scrolling up
    // to find them above the empty end of the frame.
    const run = sheet.getByRole('button', { name: 'Let it run' })
    await run.waitFor()
    const reachable = () =>
      run.evaluate((button) => {
        const { x, y, width: wide, height: high } = button.getBoundingClientRect()
        const hit = document.elementFromPoint(x + wide / 2, y + high / 2)
        return y >= 0 && y + high <= innerHeight && hit !== null && button.contains(hit)
      })
    expect(await settledOn(reachable, (v) => v)).toBe(true)
    // While its Wicamarade still writes, the end of the conversation leads and the page moves up with
    // it; once it is done, nothing moves the page: neither the words over it, which leave with the
    // press, nor its own arrival. A press then lands where it was aimed.
    await page.getByRole('button', { name: 'Stop Lists' }).waitFor({ state: 'detached' })
    const top = async () => (await page.locator('.wica-page-holder').first().boundingBox())!.y
    let before = await top()
    await settledOn(
      async () => {
        await page.waitForTimeout(300)
        const [was, now] = [before, await top()]
        before = now
        return was === now
      },
      (still) => still,
    )
    await run.click()
    const frame = page.frameLocator('iframe.wica-page-frame').first()
    await frame.getByLabel('bread').waitFor()
    for (let look = 0; look < 10; look++) {
      expect(Math.abs((await top()) - before)).toBeLessThanOrEqual(2)
      await page.waitForTimeout(60)
    }
    await frame.getByLabel('bread').check()
    await frame.getByRole('button', { name: 'Send what is ticked' }).click()
    await expect(
      await settledOn(
        () => frame.locator('#said').textContent(),
        (v) => v === 'Sent.',
      ),
    ).toBe('Sent.')
    await page.getByText('The page sent: Ticked: bread').first().waitFor()
    await measured('agent-page')
  })
})
