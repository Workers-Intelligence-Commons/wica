// The paper calendar on a Wicamarade's wall in a real browser: it hangs while something is planned,
// and its window postpones, stops and puts back by clicks and by keyboard, while what fires, what
// is added and what is stopped elsewhere shows by itself, from a phone to a wide screen.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { installMeasures } from '@workers-intelligence-commons/checks'
import { type Browser, chromium, type Page } from 'playwright-core'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press as pressOnceReady, ready } from './ready.ts'
import { installRules } from './rules.ts'

setDefaultTimeout(40_000)
const STEP_MS = 8_000

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let home = ''
/** How far the clock of the server is ahead, so that a check looks again without waiting for it. */
let ahead = 0
const MINUTES = 60_000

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

type Wake = { readonly note: string; readonly inMinutes: number; readonly everyMinutes?: number }

/** How many rooms were made, because no two Wicamarades of a person share a name. */
let rooms = 0

/** The room of a new Wicamarade that has `wakes` planned. */
async function room(width: number, wakes: readonly Wake[], called = 'Garden') {
  const name = `${called} ${++rooms}`
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: phone ? 740 : 900 },
    reducedMotion: 'reduce',
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  const page = await context.newPage()
  await page.goto(wica.launch)
  await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
  const { id } = (await api(page, 'POST', '/api/agents', { name })).body
  const plan = async (wake: Wake): Promise<string> =>
    (await api(page, 'POST', `/api/agents/${id}/timers`, wake)).body.id
  const ids: string[] = []
  for (const wake of wakes) ids.push(await plan(wake))
  await page.goto(`${wica.url}/a/${id}`)
  await page.getByRole('heading', { level: 1, name }).waitFor()
  const timers = async (): Promise<{ id: string; nextAt: string; movedFrom: string | null }[]> =>
    (await api(page, 'GET', `/api/agents/${id}/timers`)).body.timers
  /** Has the Wicamarade watch for `note` with `script`, and waits until its first look is over. */
  const watch = async (note: string, script: string): Promise<string> => {
    const text = `use set_check ${JSON.stringify({ note, script, every_minutes: 5 })}`
    await api(page, 'POST', `/api/conversations/${id}/messages`, { text })
    for (let i = 0; i < 80; i++) {
      const { checks } = (await api(page, 'GET', `/api/agents/${id}/timers`)).body
      const check = checks.find((one: { note: string }) => one.note === note)
      if (check !== undefined && check.state !== 'running') return check.id
      await Bun.sleep(100)
    }
    throw new Error(`no check looks for ${note}`)
  }
  return { context, page, name, id: id as string, ids, plan, timers, watch }
}

const calendar = (page: Page) => page.locator('.wica-planned')
const line = (page: Page, note: string) => page.getByRole('listitem').filter({ hasText: note })
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const held = (page: Page) =>
  page.evaluate(
    () => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.tagName,
  )

const DAY = 1440
const MAIL: Wake = { note: 'Check the mail', inMinutes: 3 * DAY }
const SEEDS: Wake = { note: 'Water the seeds', inMinutes: 4 * DAY, everyMinutes: DAY }

beforeAll(async () => {
  home = await mkdtemp(join(tmpdir(), 'wica-planned-browser-'))
  wica = await startDemoWica('single-person', 0, { now: () => new Date(Date.now() + ahead) })
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home, XDG_CONFIG_HOME: home, XDG_CACHE_HOME: home },
  })
  const page = await browser.newPage()
  await page.goto(wica.launch)
  await api(page, 'POST', '/api/me/setup', {})
  await page.close()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (home !== '') await rm(home, { recursive: true, force: true })
})

describe('the calendar', () => {
  test('hangs only while something is planned, and follows what the Wicamarade adds and stops', async () => {
    const { context, page, name, id, plan } = await room(1280, [])
    await page.getByText('Say hello below').waitFor()
    expect(await calendar(page).count()).toBe(0)
    // Planned from elsewhere, it comes up without a reload.
    const late = await plan(MAIL)
    await calendar(page).waitFor()
    const soon = await plan({ note: 'Look at the frost', inMinutes: 90 })
    await page.waitForFunction(() =>
      /today|tomorrow/u.test(document.querySelector('.wica-planned')?.textContent ?? ''),
    )
    await calendar(page).click()
    await line(page, 'Look at the frost').waitFor()
    await api(page, 'DELETE', `/api/agents/${id}/timers/${soon}`)
    await line(page, 'Look at the frost').waitFor({ state: 'detached' })
    await api(page, 'DELETE', `/api/agents/${id}/timers/${late}`)
    await page.getByText(`${name} has nothing planned any more.`).waitFor()
    await button(page, 'Close').click()
    await page.waitForFunction(() => document.querySelector('.wica-planned') === null)
    await page.waitForFunction(() => document.activeElement !== document.body)
    await context.close()
  })

  test('drops from the open window what fires, and moves on what repeats', async () => {
    const { context, page } = await room(1280, [
      { note: 'Now or never', inMinutes: 0 },
      { note: 'Every so often', inMinutes: 0, everyMinutes: 60 },
    ])
    await calendar(page).click()
    await wica.tick()
    await line(page, 'Now or never').waitFor({ state: 'detached' })
    await line(page, 'Every so often')
      .getByText(/^(Today|Tomorrow), /iu)
      .first()
      .waitFor()
    await context.close()
  })
})

describe('the window', () => {
  for (const width of [360, 1280])
    test(`postpones, stops and puts back in clicks, at ${width} pixels`, async () => {
      const { context, page, ids, timers } = await room(width, [MAIL, SEEDS])
      const [mail, seeds] = ids
      const [planned] = await timers()
      const at = Date.parse(planned!.nextAt)
      await calendar(page).click()
      // One time of what repeats moves alone, says so, and goes back.
      const usual = (await timers()).find((t) => t.id === seeds)!.nextAt
      const water = async () => (await timers()).find((t) => t.id === seeds)!
      await button(page, 'Postpone: Water the seeds').click()
      await page.getByText('Only this time moves.').waitFor()
      expect(await page.getByRole('button', { name: /^One week later/u }).count()).toBe(0)
      await page.getByRole('button', { name: /^One hour later/u }).click()
      await line(page, 'Water the seeds').getByText('every day, moved this once from').waitFor()
      expect(await water()).toMatchObject({
        nextAt: new Date(Date.parse(usual) + 3_600_000).toISOString(),
        movedFrom: usual,
      })
      await button(page, 'Postpone: Water the seeds').click()
      // The field shows the next one's minute without its seconds, and means that same moment.
      await page.getByRole('button', { name: /^Another date/u }).click()
      await page.getByLabel('The day and the time').fill(
        await page.evaluate(
          (next) => {
            const moment = new Date(next)
            return new Date(moment.getTime() - moment.getTimezoneOffset() * 60_000)
              .toISOString()
              .slice(0, 16)
          },
          Date.parse(usual) + DAY * 60_000,
        ),
      )
      await button(page, 'Move it there').click()
      await page.getByRole('group', { name: 'Postpone it to' }).waitFor({ state: 'detached' })
      expect(await water()).toMatchObject({
        nextAt: new Date(Date.parse(usual) + DAY * 60_000).toISOString(),
        movedFrom: usual,
      })
      await button(page, 'Postpone: Water the seeds').click()
      // Past the next time, its own date is refused in words, and nothing moves.
      await page.getByRole('button', { name: /^Another date/u }).click()
      await page.getByLabel('The day and the time').fill('2099-03-04T08:05')
      await button(page, 'Move it there').click()
      await page.getByText(/^✕?The next one comes .* Pick a moment before it\.$/u).waitFor()
      await page.getByRole('button', { name: /^As it was before/u }).click()
      await page.getByRole('group', { name: 'Postpone it to' }).waitFor({ state: 'detached' })
      expect(await water()).toMatchObject({ nextAt: usual, movedFrom: null })

      await button(page, 'Postpone: Check the mail').click()
      await page.getByRole('button', { name: /^One hour later/u }).click()
      await page.getByRole('group', { name: 'Postpone it to' }).waitFor({ state: 'detached' })
      const moved = (await timers()).find((t) => t.id === mail)
      expect(Date.parse(moved!.nextAt)).toBe(at + 3_600_000)
      expect(await held(page)).toBe('Postpone: Check the mail')
      // A slip of the hand is taken back the same way.
      await button(page, 'Postpone: Check the mail').click()
      await page.getByRole('button', { name: /^As it was before/u }).click()
      await page.getByRole('group', { name: 'Postpone it to' }).waitFor({ state: 'detached' })
      expect(Date.parse((await timers()).find((t) => t.id === mail)!.nextAt)).toBe(at)

      // A double click on Stop stops once, and undoes nothing.
      await button(page, 'Stop: Water the seeds').dblclick()
      await button(page, 'Put back: Water the seeds').waitFor()
      await page.waitForFunction(
        () => document.activeElement?.getAttribute('aria-label') === 'Put back: Water the seeds',
      )
      expect((await timers()).map((t) => t.id)).toEqual([mail!])
      await button(page, 'Put back: Water the seeds').click()
      await button(page, 'Stop: Water the seeds').waitFor()
      expect((await timers()).map((t) => t.id)).toEqual([mail!, seeds!])
      expect(await held(page)).toBe('Postpone: Water the seeds')
      await context.close()
    })

  for (const own of [true, false])
    test(`moves nothing when it fires while ${own ? 'a date of one’s own' : 'a ready choice'} is being picked`, async () => {
      const { context, page, timers } = await room(1280, [
        { note: 'Water the seeds', inMinutes: 0.05, everyMinutes: DAY },
      ])
      const [seen] = await timers()
      await calendar(page).click()
      await button(page, 'Postpone: Water the seeds').click()
      if (own) {
        await page.getByRole('button', { name: /^Another date/u }).click()
        // Today, two hours from now, or as near to it as the day allows.
        const soon = await page.evaluate(() => {
          const at = new Date(Date.now() + 7_200_000)
          return new Date(at.getTime() - at.getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
        })
        await page.getByLabel('The day and the time').fill(soon)
      }
      while (Date.now() <= Date.parse(seen!.nextAt)) await Bun.sleep(100)
      await wica.tick()
      const next = new Date(Date.parse(seen!.nextAt) + DAY * 60_000).toISOString()
      // The line shows the time it waits for now, while the person still picks.
      await line(page, 'Water the seeds')
        .getByText(/^tomorrow, /iu)
        .first()
        .waitFor()
      await page.getByRole('button', { name: own ? 'Move it there' : /^One hour later/u }).click()
      await page
        .getByText(/^✕?It did not move: its time has just changed, to tomorrow, /u)
        .waitFor()
      expect(await timers()).toMatchObject([{ nextAt: next, movedFrom: null }])
      expect(await held(page)).toBe('Postpone: Water the seeds')
      // Asked again, it is about the time shown now.
      await button(page, 'Postpone: Water the seeds').click()
      await page.getByRole('button', { name: /^One hour later/u }).click()
      await line(page, 'Water the seeds').getByText('moved this once from tomorrow').waitFor()
      await context.close()
    })

  test('moves a line twice in a row while the list that shows it is late', async () => {
    const { context, page, id, ids, timers } = await room(1280, [MAIL, SEEDS])
    let slow = false
    const late: (() => void)[] = []
    await page.routeWebSocket(/\/api\/streams\//u, (socket) => {
      const server = socket.connectToServer()
      server.onMessage((message) =>
        slow ? void late.push(() => socket.send(message)) : socket.send(message),
      )
    })
    await page.reload()
    await calendar(page).click()
    const before = await timers()
    slow = true
    for (const note of ['Check the mail', 'Water the seeds'])
      for (let i = 0; i < 2; i++) {
        await button(page, `Postpone: ${note}`).click()
        await page.getByRole('button', { name: /^One hour later/u }).click()
        await page.getByRole('group', { name: 'Postpone it to' }).waitFor({ state: 'detached' })
        expect(await page.getByText('It did not move').count()).toBe(0)
      }
    const later = (timer: string) =>
      new Date(Date.parse(before.find((t) => t.id === timer)!.nextAt) + 7_200_000).toISOString()
    expect((await timers()).map((t) => t.nextAt)).toEqual(ids.map(later))
    const said = () => page.getByRole('dialog').getByRole('listitem').allTextContents()
    const shown = await said()
    // Once the list has caught up it says the same, and what others do shows again.
    expect(late.length).toBeGreaterThan(0)
    slow = false
    for (const send of late) send()
    await page.waitForTimeout(500)
    expect(await said()).toEqual(shown)
    await api(page, 'PATCH', `/api/agents/${id}/timers/${ids[0]}`, {
      from: later(ids[0]!),
      at: '2099-03-04T08:05:00Z',
    })
    await line(page, 'Check the mail').getByText('2099').waitFor()
    await context.close()
  })

  test('gives back what was stopped once it is closed, and with the last one the calendar', async () => {
    const { context, page, ids, timers } = await room(1280, [MAIL])
    await calendar(page).click()
    await button(page, 'Stop: Check the mail').click()
    await button(page, 'Put back: Check the mail').waitFor()
    await button(page, 'Close').click()
    await calendar(page).waitFor({ state: 'detached' })
    await page.waitForFunction(() => document.activeElement !== document.body)
    await button(page, 'Put it back').click()
    await calendar(page).waitFor()
    expect((await timers()).map((t) => t.id)).toEqual(ids)
    await context.close()
  })

  test('gives back what was stopped when the person leaves the room by the browser’s way back', async () => {
    const { context, page, id, ids, timers } = await room(360, [MAIL])
    await page.goto(wica.url)
    // Woken while Home is open, it has a story, so that Home always holds the pile here.
    const { url } = (await api(page, 'POST', `/api/agents/${id}/webhook`, {})).body
    expect((await fetch(new URL(url, wica.url), { method: 'POST', body: 'ponder' })).ok).toBe(true)
    await pressOnceReady(button(page, 'Later'))
    await ready(page)
    await page.locator(`a[href$="/${id}"]`).filter({ visible: true }).first().click()
    await calendar(page).click()
    await button(page, 'Stop: Check the mail').click()
    await button(page, 'Put back: Check the mail').waitFor()
    await page.goBack()
    await pressOnceReady(button(page, 'Put it back'))
    await page.locator('.wica-toast').waitFor({ state: 'detached' })
    expect((await timers()).map((t) => t.id)).toEqual(ids)
    await context.close()
  })

  test('says what became of a stop the person did not wait for', async () => {
    const { context, page, ids, timers } = await room(1280, [MAIL])
    let answers = false
    await page.route('**/api/agents/*/timers/*', async (route) => {
      await Bun.sleep(600)
      return answers ? route.continue() : route.abort()
    })
    const stopAndLeave = async () => {
      await calendar(page).click()
      await button(page, 'Stop: Check the mail').click()
      await page.keyboard.press('Escape')
      await page.locator('.wica-toast').waitFor()
    }
    await stopAndLeave()
    // It failed: it says so, never that something stopped, and what is planned still hangs there.
    expect(await page.locator('.wica-toast').textContent()).not.toContain('Stopped')
    expect(await button(page, 'Put it back').count()).toBe(0)
    expect((await timers()).map((t) => t.id)).toEqual(ids)
    await page.locator('.wica-toast').getByRole('button').last().click()
    await page.locator('.wica-toast').waitFor({ state: 'detached' })
    answers = true
    await stopAndLeave()
    await button(page, 'Put it back').waitFor()
    expect(await timers()).toEqual([])
    await context.close()
  })

  test('is used by keyboard alone, a date of one’s own included', async () => {
    const { context, page, timers } = await room(1280, [MAIL])
    // It comes after the page: Tab would pass its place before it hangs there.
    await calendar(page).waitFor()
    const press = async (name: string) => {
      for (let i = 0; i < 40; i++) {
        if ((await held(page))?.startsWith(name)) break
        await page.keyboard.press('Tab')
      }
      expect(await held(page)).toStartWith(name)
      await page.keyboard.press('Enter')
    }
    await press('Next: ')
    await press('Postpone: Check the mail')
    const other = page.getByRole('button', { name: /^Another date/u })
    await other.focus()
    await page.keyboard.press('Enter')
    const field = page.getByLabel('The day and the time')
    await page.waitForFunction(() => document.activeElement?.matches('input[type=datetime-local]'))
    // A moment that has passed is told, and changes nothing.
    await field.fill('2020-01-01T08:00')
    await page.keyboard.press('Enter')
    await page.getByText('This moment has passed. Pick a later one.').waitFor()
    await field.fill('2099-03-04T08:05')
    await page.keyboard.press('Enter')
    await line(page, 'Check the mail').getByText('4 March 2099, 8:05').waitFor()
    const at = await page.evaluate(() => new Date(2099, 2, 4, 8, 5).toISOString())
    expect((await timers())[0]?.nextAt).toBe(at)
    await press('Stop: Check the mail')
    await page.waitForFunction(
      () => document.activeElement?.getAttribute('aria-label') === 'Put back: Check the mail',
    )
    await page.keyboard.press('Enter')
    await button(page, 'Stop: Check the mail').waitFor()
    await page.keyboard.press('Escape')
    await page.waitForFunction(() => document.activeElement?.matches('.wica-planned'))
    await context.close()
  })
})

describe('what is watched for with a script', () => {
  const QUIET = 'return { wake: false }'

  test('shows on the paper only while nothing has a date, and is stopped and put back like the rest', async () => {
    const { context, page, id, plan, watch } = await room(1280, [])
    const check = await watch('A letter from the town hall', QUIET)
    await calendar(page).getByText('watching').waitFor()
    await calendar(page).click()
    const letter = line(page, 'A letter from the town hall')
    await letter.getByText('looks every 5 minutes').waitFor()
    await letter.getByText(/^Last looked today, \d+:\d\d: nothing new\.$/u).waitFor()
    expect(await button(page, 'Postpone: A letter from the town hall').count()).toBe(0)
    // What has a date comes first, and takes the paper.
    await plan(MAIL)
    await line(page, 'Check the mail').waitFor()
    expect(await page.getByRole('dialog').getByRole('listitem').first().textContent()).toContain(
      'Check the mail',
    )
    expect(await calendar(page).textContent()).not.toContain('watching')

    const checks = async (): Promise<{ id: string }[]> =>
      (await api(page, 'GET', `/api/agents/${id}/timers`)).body.checks
    await button(page, 'Stop: A letter from the town hall').click()
    await button(page, 'Put back: A letter from the town hall').waitFor()
    expect(await checks()).toEqual([])
    await button(page, 'Put back: A letter from the town hall').click()
    await button(page, 'Stop: A letter from the town hall').waitFor()
    expect((await checks()).map((one) => one.id)).toEqual([check])
    expect(await held(page)).toBe('Stop: A letter from the town hall')
    await context.close()
  })

  test('says in plain words that it failed and who repairs it, its exact text one press further', async () => {
    const { context, page, name, watch } = await room(360, [])
    // Its first look works; each one after it ends with an error of the script.
    const script = 'if (!remembered) return { wake: false, remember: 1 }\nreturn remembered.x.y'
    await watch('Bread', script)
    await calendar(page).click()
    const bread = line(page, 'Bread')
    await bread.getByText('nothing new').waitFor()
    ahead += 6 * MINUTES
    await wica.tick()
    await page.reload()
    await calendar(page).click()
    await bread.getByText('and that failed. It will look again.').waitFor()
    for (let i = 0; i < 2; i++) {
      ahead += 6 * MINUTES
      await wica.tick()
      await Bun.sleep(300)
    }
    await bread.getByText(`It has stopped, and ${name} was woken to repair it.`).waitFor()
    expect(await bread.textContent()).not.toContain('TypeError')
    await button(page, 'What went wrong: Bread').click()
    await bread.getByText('TypeError').waitFor()
    await button(page, 'What went wrong: Bread').click()
    await bread.getByText('TypeError').waitFor({ state: 'detached' })
    ahead = 0
    await context.close()
  })

  test('says that there are too many to put one back, and does it once one is stopped', async () => {
    const { context, page, name, id, watch } = await room(1280, [])
    await watch('Bread', QUIET)
    await calendar(page).click()
    await button(page, 'Stop: Bread').click()
    await button(page, 'Put back: Bread').waitFor()
    for (let i = 0; i < 10; i++) await watch(`Thing ${i}`, QUIET)
    await button(page, 'Put back: Bread').click()
    const full = `${name} already watches for as many things as it can. Stop one of them, then put this one back.`
    await line(page, 'Bread').getByText(full).waitFor()
    // Out of sight, it is offered again after each refusal.
    await button(page, 'Close').click()
    await button(page, 'Put it back').click()
    await page.locator('.wica-toast').getByText(full).waitFor()
    await calendar(page).click()
    await button(page, 'Stop: Thing 4').click()
    await button(page, 'Put back: Thing 4').waitFor()
    await page.keyboard.press('Escape')
    await button(page, 'Put it back').click()
    await calendar(page).click()
    await line(page, 'Bread').getByText('looks every 5 minutes').waitFor()
    const { checks } = (await api(page, 'GET', `/api/agents/${id}/timers`)).body
    expect(checks.map((one: { note: string }) => one.note)).toContain('Bread')
    await context.close()
  })

  test('says that it waits for the person, and leads to where they answer', async () => {
    // What has a date does not hide it.
    const { context, page, name, watch } = await room(360, [MAIL])
    await watch('Bread', "await tools.write_note({ text: 'Bread' })\nreturn { wake: false }")
    await calendar(page).getByText('waits for you').waitFor()
    await calendar(page).click()
    await line(page, 'Bread').getByText('waiting for your agreement').waitFor()
    await page.getByRole('link', { name: 'Answer' }).click()
    await pressOnceReady(page.getByRole('button', { name: /^Open (it|them)$/u }))
    await ready(page)
    await page.getByText(`${name} asks you, to check: Bread`, { exact: true }).waitFor()
    await context.close()
  })
})

for (const width of [360, 768, 1280, 1920])
  test(`everything stays in its place and large enough to click, at ${width} pixels`, async () => {
    const { context, page, watch } = await room(
      width,
      [
        MAIL,
        SEEDS,
        {
          note: `Read https://example.org/${'a-very-long-address-'.repeat(8)} and sum it up. `.repeat(
            3,
          ),
          inMinutes: 200 * DAY,
        },
      ],
      'The correspondence with the town hall',
    )
    const problems = async (inWindow = false) => [
      ...(await page.evaluate(() => globalThis.wicMeasures.all())),
      ...(await page.evaluate(
        (open) => [
          ...globalThis.wicaRules.reachable(),
          ...globalThis.wicaRules.silent(),
          // `cut` measures a window from the boxes of the page around it, which do not clip it.
          ...(open ? [] : globalThis.wicaRules.cut()),
        ],
        inWindow,
      )),
    ]
    /** The calendar covers neither the name nor a button of the wall. */
    const over = () =>
      page.evaluate(() => {
        const sheet = document.querySelector('.wica-planned')!.getBoundingClientRect()
        return [
          ...document.querySelectorAll(
            '.wica-wall-name, .wica-back a, .wica-wall-actions button, .wica-wall-actions [role=button], .wica-wall .wica-toast',
          ),
        ]
          .filter((e) => {
            const box = e.getBoundingClientRect()
            return (
              box.width > 0 &&
              box.left < sheet.right - 1 &&
              box.right > sheet.left + 1 &&
              box.top < sheet.bottom - 1 &&
              box.bottom > sheet.top + 1
            )
          })
          .map((e) => e.className)
      })
    await watch(
      `An answer at https://example.org/${'a-very-long-address-'.repeat(6)}`,
      `return { wake: true, prompt: '${'a-word-that-never-ends-'.repeat(12)}' }`,
    )
    await watch('Bread', "await tools.write_note({ text: 'Bread' })\nreturn { wake: false }")
    await calendar(page).waitFor()
    await page.waitForTimeout(300)
    expect(await problems()).toEqual([])
    expect(await over()).toEqual([])
    await calendar(page).click()
    await button(page, 'Postpone: Check the mail').click()
    await page.getByRole('button', { name: /^Another date/u }).click()
    // The longest one, so that the toast that gives it back quotes an address nothing breaks.
    await page.getByRole('button', { name: /^Stop: Read https/u }).click()
    await page.getByRole('button', { name: /^Put back: Read https/u }).waitFor()
    await page.waitForTimeout(400)
    expect(await problems(true)).toEqual([])
    await button(page, 'Close').click()
    // With the toast that gives it back, and with the search open.
    await page.locator('.wica-toast').waitFor()
    await page.waitForTimeout(300)
    expect(await over()).toEqual([])
    await page.getByRole('button', { name: /^Find in this conversation/u }).click()
    expect(await over()).toEqual([])
    await context.close()
  })
