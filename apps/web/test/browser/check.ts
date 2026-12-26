// The browser checks of the interface, which `bun run ready` runs: the rules of the wica-interface
// skill that only a drawn page can show. It builds the web export, starts the local server from
// code with its files in a temporary folder, opens the interface in Chromium at 360, 768, 1280 and
// 1920 pixels, and checks setup, the hall, the pile of stories and a story, a room with its dock
// closed and open, a room while a reply in Markdown streams, every page of Settings, and the page a
// model provider sends the browser back to:
//
// - scrolling is vertical only, and nothing in a reply reaches past its edges;
// - every element a person can click is at least 44 by 44 pixels, and can be scrolled to;
// - the person's menu and every other popover lie inside the window, and nothing covers what they
//   hold;
// - nothing that floats is measured from a block of the page, so each opens where it is meant to;
// - a toast covers nothing a person can click;
// - the page names the icons of Wica, and the local server serves each of them.
//
// It runs the Chromium or Google Chrome installed on the computer, found on the PATH, or the one
// `WICA_CHROMIUM` names. It prints every problem it finds, and fails when it finds one.
//
//   bun test/browser/check.ts             # in apps/web
//   bun test/browser/check.ts --no-build  # with the export already in dist/
//   SHOTS=/some/folder bun test/browser/check.ts   # and a screenshot of each place

import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import { type Browser, chromium, type Page } from 'playwright-core'
import { installRules, type Rules } from './rules.ts'
import { installMeasures, type Measures } from '@workers-intelligence-commons/checks'
import { out } from '../../scripts/out.ts'
import { startCheckServer } from './server.ts'
import { press, ready } from './ready.ts'

const WIDTHS = [360, 768, 1280, 1920] as const
/** The height of the window at each width: a phone's, then a laptop's. */
const heightAt = (width: number) => (width < 768 ? 740 : 900)

const web = join(import.meta.dir, '../..')
const dist = out()

/** The names Chromium and Google Chrome install under. */
const BROWSERS = [
  'chromium',
  'chromium-browser',
  'google-chrome-stable',
  'google-chrome',
  'chrome',
] as const

/** The browser the checks run: the one `WICA_CHROMIUM` names, or one found on the PATH. */
export function findChromium(env: Record<string, string | undefined> = process.env): string {
  const named = env['WICA_CHROMIUM']
  if (named !== undefined && named !== '') {
    if (existsSync(named)) return named
    throw new Error(`WICA_CHROMIUM names ${named}, which does not exist.`)
  }
  for (const folder of (env['PATH'] ?? '').split(delimiter).filter(Boolean))
    for (const name of BROWSERS) {
      const path = join(folder, name)
      if (existsSync(path)) return path
    }
  throw new Error(
    `The browser checks found no Chromium. Install Chromium or Google Chrome, or set WICA_CHROMIUM to the path of its program (one of ${BROWSERS.join(', ')} is looked for on the PATH).`,
  )
}

/** Problems found, each with the place and width it was found at. */
const problems: string[] = []
let place = ''

/** Keeps the problems found at the place checked now; one found again there is kept once. */
function report(found: readonly string[]) {
  for (const problem of found) {
    const told = `${place}: ${problem}`
    if (!problems.includes(told)) problems.push(told)
  }
}

/** A rule of Wica's own, or one of the design system's measures, run on the page as drawn. */
const rule = (page: Page, name: keyof Rules | Exclude<keyof Measures, 'all'>) =>
  page.evaluate(
    (which) =>
      which in globalThis.wicaRules
        ? globalThis.wicaRules[which as keyof Rules]()
        : globalThis.wicMeasures[which as Exclude<keyof Measures, 'all'>]().map(
            (p) => `${which}: ${p}`,
          ),
    name,
  )

/** Every measure of the design system, then Wica's own rules. */
async function measured(page: Page) {
  report(await page.evaluate(() => globalThis.wicMeasures.all()))
  report(await rule(page, 'replies'))
}

/** Waits until the page has drawn and nothing moves: fonts loaded, no animation running. */
async function settled(page: Page) {
  await page.waitForLoadState('load')
  await page.evaluate(async () => {
    await document.fonts.ready
    // An animation that never ends, such as a working crab's, or that follows the scrolling, such as
    // a step leaving under a line, is not waited for.
    const ending = document
      .getAnimations()
      .filter((a) => a.timeline instanceof DocumentTimeline)
      .filter((a) => a.effect?.getComputedTiming().endTime !== Infinity)
    await Promise.all(ending.map((a) => a.finished.catch(() => undefined)))
  })
  await page.waitForTimeout(150)
}

async function shoot(page: Page, name: string) {
  const folder = process.env['SHOTS']
  if (folder) await page.screenshot({ path: join(folder, `${name}.png`) })
}

/** The checks of the place shown: the design system's measures, Wica's own rules, the popovers. */
async function checkPlace(page: Page, name: string, width: number, rail = true) {
  place = `${name} at ${width}px`
  await settled(page)
  await shoot(page, `${name.replaceAll(/\W+/gu, '-')}-${width}`)
  await measured(page)
  report(await rule(page, 'reachable'))
  report(await rule(page, 'silent'))
  report(await rule(page, 'cut'))
  report(await rule(page, 'floats'))
  await checkPopovers(page, name, width, rail)
}

/** The toast shown covers nothing, and its own buttons keep the size and the column's width. */
async function checkToast(page: Page) {
  report(await rule(page, 'toast'))
  report(await rule(page, 'targets'))
  report(await rule(page, 'sideways'))
}

/** Opens each popover of the place in turn, checks it, and closes it. */
async function checkPopovers(page: Page, name: string, width: number, rail: boolean) {
  const triggers = page.locator('.wic-pop-anchor > :first-child')
  const count = await triggers.count()
  let menu = false
  for (let i = 0; i < count; i++) {
    const trigger = triggers.nth(i)
    // A button under a view that slides over the room, as the dock does on a tablet, is not
    // reached until the view closes.
    const reachable = await trigger.evaluate((button) => {
      const box = button.getBoundingClientRect()
      if (box.width === 0 || box.height === 0) return false
      const found = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
      return found !== null && (found === button || button.contains(found))
    })
    if (!reachable) continue
    const label = (await trigger.getAttribute('aria-label')) ?? `popover ${i + 1}`
    menu ||= label.startsWith('Me:')
    place = `${name} at ${width}px, ${label}`
    await trigger.click()
    await page.locator('.wic-pop').waitFor()
    await settled(page)
    await shoot(page, `${name.replaceAll(/\W+/gu, '-')}-${width}-popover-${i + 1}`)
    report(await rule(page, 'popover'))
    report(await rule(page, 'floats'))
    await page.keyboard.press('Escape')
    await page.locator('.wic-pop').waitFor({ state: 'detached' })
  }
  place = `${name} at ${width}px`
  // Setup is full screen, without the rail that holds the person's menu.
  if (rail && !menu) report(["the person's menu is not on the screen"])
}

/**
 * Opens the dock of the room shown on its first view: from its tabs, or on a phone from the wall's
 * button, which opens it as a sheet.
 */
async function openDock(page: Page) {
  const button = page.getByRole('button', { name: 'Open the back room' })
  if (await button.isVisible()) await button.click()
  else await page.getByRole('tab').first().click()
  await page.getByRole('tabpanel').waitFor()
}

/** Runs one step of the checks; a step that throws is a problem, and the next steps still run. */
async function step(name: string, body: () => Promise<void>) {
  try {
    await body()
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    problems.push(`${name}: ${message.split('\n').slice(0, 4).join(' ')}`)
  }
}

/** Plans a moment when the Wicamarade of the room at `room` wakes. */
const plan = (page: Page, room: string, body: object) =>
  page.evaluate(
    async ([path, sent]) => {
      const headers = { 'content-type': 'application/json' }
      const answer = await fetch(path!, { method: 'POST', headers, body: sent! })
      if (!answer.ok) throw new Error(`nothing could be planned: ${answer.status}`)
    },
    [`/api/agents/${room.split('/').at(-1)}/timers`, JSON.stringify(body)],
  )

/** Makes a Wicamarade from the hall, and gives the address of its room. */
async function makeWicamarade(page: Page, name: string): Promise<string> {
  await page.getByRole('button', { name: 'New Wicamarade' }).first().click()
  await page.getByRole('button', { name: 'Use a form instead' }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill(name)
  await page.getByRole('button', { name: 'Make the Wicamarade' }).click()
  await page.getByRole('heading', { level: 1, name }).waitFor()
  return new URL(page.url()).pathname
}

/**
 * Sends `message` in the room shown and checks that nothing scrolls sideways at each step of the
 * reply as it streams, then once it ends.
 */
async function streamReply(page: Page, message: string, width: number) {
  place = `a reply streaming at ${width}px`
  const composer = page.getByRole('textbox', { name: 'Message' })
  await composer.fill(message)
  await composer.press('Enter')
  const working = page.getByRole('status').filter({ hasText: 'Writing its reply' })
  await working.waitFor()
  while (await working.isVisible()) {
    report(await rule(page, 'sideways'))
    await page.waitForTimeout(100)
  }
  await settled(page)
  report(await rule(page, 'sideways'))
}

/** The icons the page names for a browser tab and a home screen, with the type each must have. */
const ICONS = {
  '/favicon.svg': 'image/svg+xml',
  '/favicon-32.png': 'image/png',
  '/apple-touch-icon.png': 'image/png',
} as const

/** Checks that the page names each icon of Wica, and that the server serves it. */
async function checkIcons(url: string) {
  const page = await (await fetch(url)).text()
  for (const [path, type] of Object.entries(ICONS)) {
    if (!page.includes(`href="${path}"`)) problems.push(`the page names no icon ${path}`)
    const served = await fetch(new URL(path, url))
    const got = served.headers.get('content-type') ?? ''
    if (!served.ok || !got.startsWith(type))
      problems.push(`the icon ${path} is served with ${served.status} ${got}, not as ${type}`)
  }
}

async function run(browser: Browser, url: string, launch: string) {
  await checkIcons(url)
  const context = await browser.newContext({
    viewport: { width: 1280, height: heightAt(1280) },
    reducedMotion: 'reduce',
  })
  await context.addInitScript(installRules)
  // The design system's measures; a reply written in Markdown is running text (README, Focus and states).
  await context.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  const page = await context.newPage()
  page.on('pageerror', (error) => problems.push(`the page failed: ${error.message}`))
  // The policy the build carries allows everything the page loads (ADR 0042).
  page.on('console', (message) => {
    if (/refused to/iu.test(message.text()))
      problems.push(`the page was refused: ${message.text()}`)
  })
  await page.goto(launch)
  // A new person meets setup first: the house crab's welcome, with the providers under it, is
  // checked at every width, then skipped.
  await step('setup', async () => {
    await page.locator('.wica-house-turn').first().waitFor()
    await page.locator('.wica-setup-providers').waitFor()
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: heightAt(width) })
      await checkPlace(page, 'setup', width, false)
    }
    await page.getByRole('button', { name: 'Skip setup' }).click()
  })
  await page.setViewportSize({ width: 1280, height: heightAt(1280) })
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  const garden = await makeWicamarade(page, 'Garden')
  await page.goto(url)
  const paperwork = await makeWicamarade(page, 'Paperwork')

  // The paper calendar of a room, and its window with everything open in it.
  await step('something planned', async () => {
    await plan(page, paperwork, {
      note: 'Look whether the town hall has answered.',
      inMinutes: 1500,
    })
    await plan(page, paperwork, {
      note: 'Sort the letters of the day.',
      inMinutes: 4000,
      everyMinutes: 1440,
    })
  })
  for (const scheme of ['light', 'dark'] as const)
    for (const width of scheme === 'light' ? WIDTHS : ([360, 1280] as const))
      await step(`the calendar of a room, ${scheme}, at ${width}px`, async () => {
        await page.emulateMedia({ colorScheme: scheme })
        await page.setViewportSize({ width, height: heightAt(width) })
        await page.goto(new URL(paperwork, url).href)
        await page.locator('.wica-planned').waitFor()
        await checkPlace(page, `a room with a calendar, ${scheme}`, width, width >= 768)
        await page.locator('.wica-planned').click()
        await page
          .getByRole('button', { name: /^Postpone/u })
          .last()
          .click()
        await page.getByRole('button', { name: /^Another date/u }).click()
        place = `what is planned, ${scheme} at ${width}px`
        await settled(page)
        await shoot(page, `what-is-planned-${scheme}-${width}`)
        await measured(page)
        for (const name of ['reachable', 'silent', 'floats'] as const)
          report(await rule(page, name))
      })
  await page.emulateMedia({ colorScheme: 'light' })

  for (const width of WIDTHS)
    await step(`a reply streaming at ${width}px`, async () => {
      await page.setViewportSize({ width, height: heightAt(width) })
      await page.goto(new URL(garden, url).href)
      await streamReply(page, 'markdown', width)
      await streamReply(page, 'wide', width)
    })

  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: heightAt(width) })
    await step(`the hall at ${width}px`, async () => {
      await page.goto(url)
      await checkPlace(page, 'the hall', width)
      await page.goto(new URL('/new-wicamarade', url).href)
      await page.getByRole('group', { name: 'Answers' }).waitFor()
      await checkPlace(page, 'a new Wicamarade', width, width >= 768)
    })
    await step(`a room at ${width}px`, async () => {
      await page.goto(new URL(garden, url).href)
      // On a phone a room takes the whole screen, like a messaging app's, without the top bar.
      const rail = width >= 768
      await checkPlace(page, 'a room, dock closed', width, rail)
      await openDock(page)
      await checkPlace(page, 'a room, dock open', width, rail)
    })
    // A room with words in its composer: an empty one keeps Send off, and the judge of a
    // screenshot must see the red Send the person actually uses.
    await step(`a room, a message written at ${width}px`, async () => {
      await page.goto(new URL(garden, url).href)
      await page.locator('.wic-composer-field').fill('Tea for the greenhouse, please.')
      await settled(page)
      await shoot(page, `a-room-ready-${width}`)
    })
    let sections: string[] = []
    await step(`Settings at ${width}px`, async () => {
      await page.goto(new URL('/settings', url).href)
      await checkPlace(page, 'Settings', width)
      sections = await page
        .locator('a[href^="/settings/"]')
        .evaluateAll((links) => [...new Set(links.map((a) => a.getAttribute('href')!))])
    })
    for (const section of sections)
      await step(`Settings ${section} at ${width}px`, async () => {
        await page.goto(new URL(section, url).href)
        await checkPlace(page, `Settings ${section}`, width)
      })
    // The theme follows the system (the wica-interface skill, "Theme"), so a phone and a laptop
    // in the dark are photographed too: the rules hold there as well, and a reviewer who sees
    // only light screens cannot judge the theme at all.
    if (width !== 360 && width !== 1280) continue
    await page.emulateMedia({ colorScheme: 'dark' })
    await step(`the dark theme at ${width}px`, async () => {
      if (width === 1280) {
        await page.goto(new URL('/settings', url).href)
        await checkPlace(page, 'Settings', width)
      }
      await page.goto(url)
      await checkPlace(page, 'the hall, dark', width)
      await page.goto(new URL(garden, url).href)
      await checkPlace(page, 'a room, dark', width, width >= 768)
      await page.locator('.wic-composer-field').fill('Tea for the greenhouse, please.')
      await settled(page)
      await shoot(page, `a-room-ready-${width}-dark`)
    })
    await page.emulateMedia({ colorScheme: 'light' })
  }

  // A question that waits puts the pile in the hall, until it is answered in its story.
  await step('a question in the hall', async () => {
    await page.goto(new URL(paperwork, url).href)
    await page.locator('.wic-composer-field').fill('ask')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByText('Which day suits you?').waitFor()
  })
  for (const width of WIDTHS)
    for (const colorScheme of ['light', 'dark'] as const)
      await step(`the stories, ${colorScheme}, at ${width}px`, async () => {
        await page.setViewportSize({ width, height: heightAt(width) })
        await page.emulateMedia({ colorScheme })
        await page.goto(url)
        await page.locator('.wica-pile').waitFor()
        await ready(page)
        await checkPlace(page, `the pile, ${colorScheme}`, width)
        await press(page.getByRole('button', { name: 'Open it' }))
        await page.locator('.wica-story').waitFor()
        await ready(page)
        await checkPlace(page, `a story, ${colorScheme}`, width, false)
        // An answer that fails is told in the story, over nothing the person needs.
        await page.route('**/api/**', (route) =>
          route.request().method() === 'GET' ? route.continue() : route.abort(),
        )
        await page.getByRole('button', { name: /^Monday/u }).click()
        await page.locator('.wica-stories .wica-toast').waitFor()
        place = `a story with a toast, ${colorScheme}, at ${width}px`
        await settled(page)
        await shoot(page, `toast-story-${width}-${colorScheme}`)
        await checkToast(page)
        await page.unroute('**/api/**')
      })
  await page.emulateMedia({ colorScheme: 'light' })
  await step('the answer in a story', async () => {
    await page.getByRole('button', { name: /^Monday/u }).click()
    await page.locator('.wica-stories').waitFor({ state: 'detached' })
  })

  // A toast with an Undo stays until the person acts, so one toast is checked at every width, in
  // the hall where it shows first, then in a room the person moves to.
  await page.setViewportSize({ width: 1280, height: heightAt(1280) })
  await page.goto(new URL(paperwork, url).href)
  await page.getByRole('button', { name: 'Actions for Paperwork' }).click()
  await page.getByRole('button', { name: 'Put it in the trash' }).click()
  await page.locator('.wica-toast').waitFor()
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: heightAt(width) })
    place = `the hall with a toast at ${width}px`
    await settled(page)
    await shoot(page, `toast-hall-${width}`)
    await checkToast(page)
  }
  // The room is reached by a link of the page, so the toast stays.
  await page
    .getByRole('link', { name: /^Garden/u })
    .first()
    .click()
  await page.getByRole('heading', { level: 1, name: 'Garden' }).waitFor()
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: heightAt(width) })
    place = `a room with a toast at ${width}px`
    await settled(page)
    await shoot(page, `toast-room-${width}`)
    await checkToast(page)
  }
  await context.close()

  // The page a model provider sends the browser back to, which comes without the session, here
  // with the state of no sign-in.
  const away = await browser.newContext({ reducedMotion: 'reduce' })
  await away.addInitScript(installRules)
  await away.addInitScript(`(${installMeasures.toString()})({ prose: '.wica-markdown' })`)
  const back = await away.newPage()
  back.on('pageerror', (error) => problems.push(`the page failed: ${error.message}`))
  for (const width of WIDTHS)
    await step(`the page back from a provider at ${width}px`, async () => {
      await back.setViewportSize({ width, height: heightAt(width) })
      await back.goto(new URL('/sign-in/model?state=gone.nothing', url).href)
      await back.getByRole('heading', { name: 'This sign-in has ended' }).waitFor()
      await checkPlace(back, 'the page back from a provider', width, false)
    })
  await away.close()
}

async function build() {
  const built = Bun.spawnSync(['bun', 'run', 'build'], { cwd: web, stdout: 'pipe', stderr: 'pipe' })
  if (built.exitCode !== 0) {
    process.stderr.write(built.stdout)
    process.stderr.write(built.stderr)
    throw new Error('The web export failed to build.')
  }
}

if (import.meta.main) {
  const executablePath = findChromium()
  if (!process.argv.includes('--no-build')) await build()
  const folder = await mkdtemp(join(tmpdir(), 'wica-browser-checks-'))
  const server = startCheckServer(folder, dist)
  // The browser's home is the temporary folder too, so it writes nothing in the person's.
  const home = join(folder, 'home')
  const browser = await chromium.launch({
    executablePath,
    env: {
      ...process.env,
      HOME: home,
      XDG_CONFIG_HOME: join(home, '.config'),
      XDG_CACHE_HOME: join(home, '.cache'),
    },
  })
  try {
    await run(browser, server.url, server.launch)
  } finally {
    await browser.close()
    await server.stop()
    await rm(folder, { recursive: true, force: true })
  }
  if (problems.length > 0) {
    console.error(`The browser checks found ${problems.length} problems:`)
    for (const problem of problems) console.error(`- ${problem}`)
    process.exit(1)
  }
  console.log(`The browser checks found no problem, with ${executablePath}.`)
}
