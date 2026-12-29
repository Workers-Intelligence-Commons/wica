// The making of a new Wicamarade in a real browser (ADR 0074), on a phone and on a wide screen,
// against the conversation written in advance of `newcomer-model.ts`: the white crab asks and says
// who it would be, nothing exists before the person accepts, one acceptance makes one, and the room
// becomes the new one's own. The form stays, and leads where no model can answer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { out } from '../../scripts/out.ts'
import { AGAIN, ANSWER, PROPOSED, QUESTION } from '../e2e/newcomer-model.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { installRules } from './rules.ts'
import { installMeasures } from '@workers-intelligence-commons/checks'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
const dist = out('index.html')

let browser: Browser
let home = ''

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('No web build: run `bun run build` in apps/web first.')
  home = await mkdtemp(join(tmpdir(), 'wica-newcomer-browser-'))
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: home },
  })
})
afterAll(async () => {
  await browser?.close()
  if (home) await rm(home, { recursive: true, force: true })
})

type Wica = Awaited<ReturnType<typeof startDemoWica>>

/** A person past setup, on Home. */
async function arrive(wica: Wica, width: number, reducedMotion: 'reduce' | 'no-preference') {
  const phone = width < 768
  const context = await browser.newContext({
    viewport: { width, height: 740 },
    locale: 'en-GB',
    reducedMotion,
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(installRules)
  await context.addInitScript(installMeasures)
  const page = await context.newPage()
  // The invented model speaks French, while the test reads the buttons in English.
  await page.route('**/api/agents/new/conversation', (route) =>
    route.request().method() === 'POST'
      ? route.continue({
          postData: JSON.stringify({ ...route.request().postDataJSON(), language: 'fr' }),
        })
      : route.continue(),
  )
  await page.goto(wica.launch)
  await page.getByRole('button', { name: 'Skip setup' }).click()
  await page.getByRole('heading', { level: 1, name: 'Home' }).waitFor()
  return { context, page }
}

const wicamarades = (page: Page) =>
  page.evaluate(async () => {
    const answer = (await (await fetch('/api/agents')).json()) as {
      agents: readonly { id: string; name: string }[]
    }
    return answer.agents.map(({ id, name }) => ({ id, name }))
  })
/** Sends what a page would send to Wica, to set the scene. */
const post = (page: Page, path: string, body: object) =>
  page.evaluate(
    async ([to, sent]) => {
      const answer = await fetch(to, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(sent),
      })
      if (!answer.ok) throw new Error(`${to}: ${answer.status}`)
    },
    [path, body] as const,
  )
const room = (page: Page, name: string) => page.getByRole('heading', { level: 1, name })
const accept = (page: Page) => page.getByRole('button', { name: 'Yes, make it' })

describe.each([360, 1440])('at %ipx', (width) => {
  let wica: Wica
  let context: BrowserContext
  let page: Page

  beforeAll(async () => {
    wica = await startDemoWica('single-person', 0, { delayMs: 5 })
    ;({ context, page } = await arrive(wica, width, 'no-preference'))
  })
  afterAll(async () => {
    await context?.close()
    await wica?.stop()
  })

  test('left before the end, it makes nothing and waits where it was', async () => {
    await page
      .getByRole('button', { name: /New Wicamarade|Make your first/u })
      .first()
      .click()
    await page.getByText('Je n’ai pas encore de nom').waitFor()
    await page.waitForTimeout(700)
    expect(await page.evaluate(() => globalThis.wicMeasures.all())).toEqual([])
    await page.getByRole('button', { name: 'M’aider dans mes papiers' }).click()
    await page.getByText(QUESTION).waitFor()
    await page.getByRole('link', { name: /Back to Home/u }).click()
    await room(page, 'Home').waitFor()
    expect(await wicamarades(page)).toEqual([])
    // Neither the hall nor its lists show the conversation.
    expect(await page.getByText(QUESTION).count()).toBe(0)
    await page
      .getByRole('button', { name: /New Wicamarade|Make your first/u })
      .first()
      .click()
    await page.getByText(QUESTION).waitFor()
  })

  test('its proposal is whole on the screen, with what accepts it', async () => {
    await page.getByRole('button', { name: 'Un peu tout' }).click()
    await accept(page).waitFor()
    await page.waitForTimeout(400)
    const [wall, words, button, field] = await Promise.all([
      page.locator('.wica-wall').boundingBox(),
      page.locator('.wic-question-text').boundingBox(),
      accept(page).boundingBox(),
      page.locator('.wica-composer').boundingBox(),
    ])
    expect(words!.y).toBeGreaterThanOrEqual(wall!.y + wall!.height)
    expect(button!.y + button!.height).toBeLessThanOrEqual(field!.y)
    // `once` counts Send too, which the stylesheet turns to ink while something waits.
    for (const measure of ['sideways', 'targets'] as const)
      expect(await page.evaluate((name) => globalThis.wicMeasures[name](), measure)).toEqual([])
    expect(await page.evaluate(() => globalThis.wicaRules.reachable())).toEqual([])
  })

  test('refused by a button, it asks what to change, then follows words', async () => {
    await page.getByRole('button', { name: 'Not quite' }).click()
    await page.getByRole('button', { name: 'Le nom' }).click()
    const name = page.getByRole('textbox', { name: 'Name', exact: true })
    await page.getByText(`plutôt ${PROPOSED[1]}`).waitFor()
    expect(await name.inputValue()).toBe(PROPOSED[1])
    await page.locator('.wic-composer-field').fill('Appelle-toi plutôt Brioche')
    await page.getByRole('button', { name: 'Send' }).click()
    await page
      .getByText('plutôt Brioche. Est-ce')
      .or(page.getByText('plutôt Brioche, et'))
      .waitFor()
    expect(await name.inputValue()).toBe('Brioche')
    expect(await wicamarades(page)).toEqual([])
  })

  test('a question, then asking to see the sheet again, makes nothing', async () => {
    const write = async (text: string) => {
      await page.locator('.wic-composer-field').fill(text)
      await page.getByRole('button', { name: 'Send' }).click()
    }
    const name = page.getByRole('textbox', { name: 'Name', exact: true })
    await write('Ça coûte combien ?')
    await page.getByText(ANSWER).waitFor()
    await accept(page).waitFor()
    await write('Oui, remontre-la, je veux changer ton nom')
    await page.getByText(AGAIN).waitFor()
    await accept(page).waitFor()
    expect(await name.inputValue()).toBe('Brioche')
    expect(await wicamarades(page)).toEqual([])
  })

  test('a name written on the sheet stays after Home and after a reload', async () => {
    const name = page.getByRole('textbox', { name: 'Name', exact: true })
    await name.fill('Miche')
    await page.getByRole('link', { name: /Back to Home/u }).click()
    await room(page, 'Home').waitFor()
    await page
      .getByRole('button', { name: /New Wicamarade|Make your first/u })
      .first()
      .click()
    await name.waitFor()
    expect(await name.inputValue()).toBe('Miche')
    await page.reload()
    await name.waitFor()
    expect(await name.inputValue()).toBe('Miche')
  })

  test('accepted twice at once under the name the person wrote, it is born once, in place', async () => {
    const other = await context.newPage()
    await other.goto(page.url())
    await accept(other).waitFor()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Miche')
    await accept(page).dblclick()
    await page.locator('.wica-born').waitFor()
    // The room is ready while the crab takes its colours.
    await page.locator('.wic-composer-field').fill('Bonjour')
    await room(page, 'Miche').waitFor()
    // The page open elsewhere follows.
    await room(other, 'Miche').waitFor()
    await other.close()
    const made = await wicamarades(page)
    expect(made.map(({ name }) => name)).toEqual(['Miche'])
    expect(new URL(page.url())).toMatchObject({ pathname: `/local/${made[0]!.id}`, search: '' })
    await page.locator('.wica-born').waitFor({ state: 'detached' })
    // The crab on the wall is the one it keeps everywhere.
    const colours = (where: string) =>
      page
        .locator(where)
        .first()
        .evaluate((crab) =>
          [...crab.querySelectorAll('.wica-crab-hat')].map((s) => s.getAttribute('fill')),
        )
    const wall = await colours('.wica-wall .wica-crab')
    expect(wall.length).toBeGreaterThan(0)
    expect(await colours('[data-turn] .wica-crab')).toEqual(wall)
  })

  test('the next one is a fresh conversation, which the form can replace', async () => {
    await page.goto(`${wica.url}/new-wicamarade`)
    await page.getByRole('button', { name: 'Suivre mes rendez-vous' }).waitFor()
    await page.getByRole('button', { name: 'Use a form instead' }).click()
    const form = page.getByRole('dialog')
    await form.getByRole('textbox', { name: 'Name' }).fill('Levain')
    await form.getByRole('button', { name: 'Make the Wicamarade' }).click()
    await room(page, 'Levain').waitFor()
    expect((await wicamarades(page)).map(({ name }) => name).toSorted()).toEqual([
      'Levain',
      'Miche',
    ])
  })
})

test('by the keyboard alone, and without movement for a person who asked for none', async () => {
  const wica = await startDemoWica('single-person', 0, { delayMs: 5 })
  const { context, page } = await arrive(wica, 1280, 'reduce')
  const press = async (name: string, tabs: number) => {
    const button = page.getByRole('button', { name })
    await button.waitFor()
    // What was just asked holds the focus once it is drawn.
    await page.waitForTimeout(300)
    for (let i = 0; i < tabs; i++) {
      if (await button.evaluate((element) => element === document.activeElement)) break
      await page.keyboard.press('Tab')
    }
    expect(await button.evaluate((element) => element === document.activeElement)).toBe(true)
    await page.keyboard.press('Enter')
  }
  try {
    await page
      .getByRole('button', { name: /New Wicamarade|Make your first/u })
      .first()
      .focus()
    await page.keyboard.press('Enter')
    await press('Réfléchir avec moi', 5)
    await press('Un peu tout', 4)
    // Its name, then the button.
    await press('Yes, make it', 2)
    await page.locator('.wica-born').waitFor()
    const moving = await page.evaluate(() =>
      document
        .getAnimations()
        .filter((a) => (a.effect as KeyframeEffect).target?.closest('.wica-wall'))
        .flatMap((a) => (a.effect as KeyframeEffect).getKeyframes())
        .some((frame) => 'transform' in frame || 'clipPath' in frame),
    )
    expect(moving).toBe(false)
    await room(page, PROPOSED[0]).waitFor()
  } finally {
    await context.close()
    await wica.stop()
  }
})

test('on a short phone, for someone in an organization, the question and then the button are in sight', async () => {
  const wica = await startDemoWica('single-person', 0, { delayMs: 5 })
  const { context, page } = await arrive(wica, 360, 'reduce')
  try {
    await page.setViewportSize({ width: 360, height: 640 })
    await post(page, '/api/admin/organizations', { id: 'coop', name: 'Coop' })
    await page.goto(`${wica.url}/new-wicamarade`)
    await page.getByRole('radio', { name: 'Coop' }).waitFor()
    await page.waitForTimeout(500)
    const wall = (await page.locator('.wica-wall').boundingBox())!
    const question = (await page.getByText('Je n’ai pas encore de nom').boundingBox())!
    expect(question.y).toBeGreaterThanOrEqual(wall.y + wall.height)
    await page.getByRole('button', { name: 'M’aider dans mes papiers' }).click()
    await page.getByRole('button', { name: 'Un peu tout' }).click()
    await accept(page).waitFor()
    await page.waitForTimeout(500)
    const [words, button, field] = await Promise.all([
      page.locator('.wic-question-text').boundingBox(),
      accept(page).boundingBox(),
      page.locator('.wica-composer').boundingBox(),
    ])
    expect(words!.y).toBeGreaterThanOrEqual(wall.y + wall.height)
    expect(button!.y + button!.height).toBeLessThanOrEqual(field!.y)
  } finally {
    await context.close()
    await wica.stop()
  }
})

test('a name another Wicamarade of the person has, in whatever place, is said before the button', async () => {
  const wica = await startDemoWica('single-person', 0, { delayMs: 5 })
  const { context, page } = await arrive(wica, 1280, 'reduce')
  try {
    await post(page, '/api/admin/organizations', { id: 'coop', name: 'Coop' })
    await post(page, '/api/agents', { name: PROPOSED[0], organizationId: 'coop' })
    await page.goto(`${wica.url}/new-wicamarade`)
    await page.getByRole('button', { name: 'M’aider dans mes papiers' }).click()
    await page.getByRole('button', { name: 'Un peu tout' }).click()
    await page.getByText('You already have a Wicamarade named').waitFor()
    expect(await accept(page).isDisabled()).toBe(true)
  } finally {
    await context.close()
    await wica.stop()
  }
})

test('what the person changes on the sheet holds, whether they press the button or agree with a sentence', async () => {
  const wica = await startDemoWica('single-person', 0, { delayMs: 5 })
  const { context, page } = await arrive(wica, 1280, 'reduce')
  const propose = async () => {
    await page.goto(`${wica.url}/new-wicamarade`)
    await page.getByRole('button', { name: 'M’aider dans mes papiers' }).click()
    await page.getByRole('button', { name: 'Un peu tout' }).click()
    await page.getByText('It goes in the folder Maison').waitFor()
  }
  const made = () =>
    page.evaluate(async () => {
      const { agents } = (await (await fetch('/api/agents')).json()) as {
        agents: readonly { name: string; folder?: string | null }[]
      }
      return Object.fromEntries(agents.map(({ name, folder }) => [name, folder ?? null]))
    })
  try {
    await post(page, '/api/agents', { name: 'Potager', folder: 'Maison' })
    // Taken out of the folder the crab chose.
    await propose()
    await page.getByRole('button', { name: 'See its details' }).click()
    await page.getByRole('radiogroup', { name: 'Folder' }).getByText('None').click()
    await accept(page).click()
    await room(page, PROPOSED[0]).waitFor()
    // Renamed, then agreed to by a sentence, as someone who dictates does.
    await propose()
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('Miche')
    await page.locator('.wic-composer-field').fill('Oui, vas-y')
    await page.getByRole('button', { name: 'Send' }).click()
    await room(page, 'Miche').waitFor()
    expect(await made()).toEqual({ Potager: 'Maison', [PROPOSED[0]]: null, Miche: 'Maison' })
  } finally {
    await context.close()
    await wica.stop()
  }
})

const done = async (change: Promise<{ readonly ok: boolean }>) => {
  if (!(await change).ok) throw new Error('the scene could not be set')
}
/** An organization the person is in and another one owns, so that their role in it can change. */
function coop(wica: Wica) {
  const role = (as: 'member' | 'viewer') =>
    done(wica.orgs.setMember('coop', { personId: 'local', role: as }))
  return { role, leave: () => done(wica.orgs.removeMember('coop', 'local')) }
}

describe.each([360, 1440])('for an organization, at %ipx', (width) => {
  let wica: Wica
  let context: BrowserContext
  let page: Page

  beforeEach(async () => {
    wica = await startDemoWica('single-person', 0, { delayMs: 5 })
    ;({ context, page } = await arrive(wica, width, 'reduce'))
    await post(page, '/api/admin/organizations', { id: 'coop', name: 'Coop' })
    const { role } = coop(wica)
    await done(wica.auth.people.create({ id: 'someone', name: 'Someone', at: new Date() }))
    await done(wica.orgs.setMember('coop', { personId: 'someone', role: 'owner' }))
    await role('member')
    // An administrator of Wica may act for every organization, whatever their role in it.
    await done(wica.orgs.setInstanceAdmin('someone', true))
    await done(wica.orgs.setInstanceAdmin('local', false))
    await page.goto(`${wica.url}/new-wicamarade`)
  })
  afterEach(async () => {
    await context?.close()
    await wica?.stop()
  })
  const propose = async (first: string | null) => {
    if (first !== null) await page.getByRole('radio', { name: first }).click()
    await page.getByRole('button', { name: 'M’aider dans mes papiers' }).click()
    await page.getByRole('button', { name: 'Un peu tout' }).click()
    await accept(page).waitFor()
  }
  const payers = () =>
    page.evaluate(async () => {
      const { agents } = (await (await fetch('/api/agents')).json()) as {
        agents: readonly { organizationId: string | null }[]
      }
      return agents.map(({ organizationId }) => organizationId)
    })

  test('the sheet follows who pays, and a yes to what it no longer says makes nothing', async () => {
    await propose(null)
    await page.getByText('It works for you').waitFor()
    const other = await context.newPage()
    await other.goto(page.url())
    await accept(other).waitFor()
    // The yes leaves this page before the choice made in the other, and arrives after it.
    const held = Promise.withResolvers<void>()
    const left = Promise.withResolvers<void>()
    await page.route('**/api/**', async (route) => {
      if (route.request().postData()?.includes('"allow"')) {
        left.resolve()
        await held.promise
      }
      await route.continue()
    })
    await accept(page).click()
    await left.promise
    await other.getByRole('button', { name: 'See its details' }).click()
    await other.getByRole('radio', { name: 'Coop' }).click()
    await other.getByText('It works for Coop').waitFor()
    // It shows here too, without a reload.
    await page.getByText('It works for Coop').waitFor()
    held.resolve()
    await page.getByText('What this shows has changed').first().waitFor()
    expect(await payers()).toEqual([])
    await page.unroute('**/api/**')
    await accept(page).click()
    await room(page, PROPOSED[0]).waitFor()
    expect(await payers()).toEqual(['coop'])
  })

  test.each(['viewer', 'gone'] as const)(
    'once %s there, the person makes theirs all the same, and reads why',
    async (how) => {
      await propose('Coop')
      await page.getByText('It works for Coop').waitFor()
      const { role, leave } = coop(wica)
      await (how === 'viewer' ? role('viewer') : leave())
      // Refused where they are, the page comes back to them by itself.
      await accept(page).click()
      await page.getByText('You can no longer make a Wicamarade for Coop').waitFor()
      expect(await payers()).toEqual([])
      // The reason stands in place of a bare refusal, and the button stays in sight over it.
      expect(await page.locator('.wica-toast').count()).toBe(0)
      await page.waitForTimeout(300)
      const [button, note] = await Promise.all([
        accept(page).boundingBox(),
        page.locator('.wica-led-note').boundingBox(),
      ])
      expect(button!.y + button!.height).toBeLessThanOrEqual(note!.y)
      await page.getByRole('button', { name: 'Use a form instead' }).click()
      const form = page.getByRole('dialog')
      await form.getByRole('textbox', { name: 'Name' }).fill('Levain')
      await form.getByRole('button', { name: 'Make the Wicamarade' }).click()
      await room(page, 'Levain').waitFor()
      await page.goto(`${wica.url}/new-wicamarade`)
      await accept(page).click()
      await room(page, PROPOSED[0]).waitFor()
      expect(await payers()).toEqual([null, null])
    },
  )

  test('come back after they lost their role, the conversation is theirs and says so', async () => {
    await propose('Coop')
    await coop(wica).role('viewer')
    await page.goto(`${wica.url}/new-wicamarade`)
    await page.getByText('You can no longer make a Wicamarade for Coop').waitFor()
    await page.waitForTimeout(400)
    for (const measure of ['sideways', 'targets'] as const)
      expect(await page.evaluate((name) => globalThis.wicMeasures[name](), measure)).toEqual([])
    await accept(page).click()
    await room(page, PROPOSED[0]).waitFor()
    expect(await payers()).toEqual([null])
  })
})

test('where no model can answer, the page says so and the form makes one', async () => {
  const wica = await startDemoWica('single-person', 0, { mute: true })
  const { context, page } = await arrive(wica, 360, 'reduce')
  try {
    await page.goto(`${wica.url}/new-wicamarade`)
    await page.getByText('No model can answer yet').waitFor()
    await page.getByRole('group', { name: 'OpenRouter' }).waitFor()
    await page.getByRole('button', { name: 'Use the form' }).click()
    await page.getByRole('textbox', { name: 'Name' }).fill('Miche')
    await page.getByRole('button', { name: 'Make the Wicamarade' }).click()
    await room(page, 'Miche').waitFor()
  } finally {
    await context.close()
    await wica.stop()
  }
})
