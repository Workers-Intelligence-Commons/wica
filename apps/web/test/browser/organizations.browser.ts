// An organization in a real browser, as each of its roles: what a viewer is offered, leaving it,
// changing one's own role, and the pages that a person alone never sees, at the width of a phone
// and of a computer. The people are real accounts of the demonstration Wica (test/e2e/wica.ts), so
// every refusal comes from the server.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then the browser tests

import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { apiPaths } from '@workers-intelligence-commons/wica-client/api'
import { PRETEND_REPLY, startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press } from './ready.ts'

setDefaultTimeout(30_000)
const STEP_MS = 8_000
const NAME = 'The bakery cooperative'
const PEOPLE = ['owner', 'admin', 'member', 'viewer', 'leaver', 'lowered', 'newcomer'] as const
type Person = (typeof PEOPLE)[number]

let wica: Awaited<ReturnType<typeof startDemoWica>>
let browser: Browser
let folder = ''
const sessions = new Map<Person, Awaited<ReturnType<BrowserContext['storageState']>>>()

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

/** Wica in the organization, as `person`, at `path`. */
async function open(person: Person, width: number, path = '/', height = 800) {
  const phone = width < 768
  const context = await browser.newContext({
    storageState: sessions.get(person)!,
    viewport: { width, height },
    ...(phone ? { hasTouch: true, isMobile: true } : {}),
  })
  context.setDefaultTimeout(STEP_MS)
  await context.addInitScript(() => {
    if (localStorage.getItem('wica:organization') === null)
      localStorage.setItem('wica:organization', 'coop')
  })
  const page = await context.newPage()
  await page.goto(`${wica.url}${path}`)
  return { context, page }
}

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'wica-organizations-browser-'))
  const file = join(folder, 'wica.db')
  wica = await startDemoWica('accounts', 0, { file })
  browser = await chromium.launch({
    executablePath: findChromium(),
    env: { ...process.env, HOME: folder, XDG_CONFIG_HOME: folder, XDG_CACHE_HOME: folder },
  })
  const db = new Database(file)
  const ids: Partial<Record<Person, string>> = {}
  for (const person of PEOPLE) {
    const email = `${person}@example.org`
    db.query('insert into sign_up_invitations values (?, ?, ?)').run(
      email,
      'test',
      Math.floor(Date.now() / 1000),
    )
    const context = await browser.newContext()
    const page = await context.newPage()
    await page.goto(`${wica.url}/sign-in`)
    const made = await api(page, 'POST', '/auth/wica/password/create', {
      name: person,
      email,
      password: 'paper boats on a river',
    })
    expect(made.status).toBe(204)
    ids[person] = (await api(page, 'GET', '/api/me')).body.id
    // Setup is still to come for the one who just arrived.
    if (person !== 'newcomer')
      expect((await api(page, 'POST', '/api/me/setup', {})).status).toBe(200)
    sessions.set(person, await context.storageState())
    await context.close()
  }
  db.query('insert into instance_admins values (?)').run(ids.owner!)
  db.close()
  const { context, page } = await open('owner', 1280)
  await api(page, 'POST', '/api/admin/organizations', { id: 'coop', name: NAME })
  for (const person of PEOPLE) {
    const role =
      person === 'leaver' || person === 'newcomer'
        ? 'member'
        : person === 'lowered'
          ? 'admin'
          : person
    const put = await api(page, 'PUT', `/api/admin/organizations/coop/members/${ids[person]}`, {
      role,
    })
    expect(put.status).toBeLessThan(300)
  }
  await context.close()
}, 60_000)

afterAll(async () => {
  await browser?.close()
  await wica?.stop()
  if (folder !== '') await rm(folder, { recursive: true, force: true })
})

describe('a viewer', () => {
  for (const width of [1280, 360])
    test(`is offered nothing Wica would refuse, and told why, at ${width} pixels`, async () => {
      const { context, page } = await open('viewer', width)
      await page.getByText(`Your role in ${NAME} lets you read`).waitFor()
      for (const name of ['New Wicamarade', 'Make your first Wicamarade'])
        expect(await page.getByRole('button', { name }).count()).toBe(0)
      expect(await page.locator('.wic-composer').count()).toBe(0)
      // Just me is the place where they may start something.
      await page.getByRole('button', { name: 'Go to Just me' }).click()
      await page.getByRole('button', { name: 'New Wicamarade' }).first().waitFor()
      await context.close()
    })
})

describe('a viewer in the room of the Wicamarade they made for the organization', () => {
  for (const width of [1280, 360])
    test(`reads it, is offered no writing, and is told why, at ${width} pixels`, async () => {
      const member = await open('member', width)
      const name = `Ops ${width}`
      const made = await api(member.page, 'POST', '/api/agents', { name, organizationId: 'coop' })
      expect(made.status).toBeLessThan(300)
      const planned = await api(member.page, 'POST', `/api/agents/${made.body.id}/timers`, {
        note: 'Count the flour',
        inMinutes: 3000,
      })
      expect(planned.status).toBeLessThan(300)
      const owner = await open('owner', 1280)
      const members = (await api(owner.page, 'GET', '/api/admin/organizations/coop')).body.members
      const id = members.find((m: { name: string }) => m.name === 'member').personId
      const role = (to: string) =>
        api(owner.page, 'PUT', `/api/admin/organizations/coop/members/${id}`, { role: to })
      expect((await role('viewer')).status).toBeLessThan(300)
      try {
        await member.page.goto(`${wica.url}/a/${made.body.id}`)
        await member.page
          .getByText(
            `Your role in ${NAME} lets you read ${name}. An admin of it can change your role.`,
          )
          .waitFor()
        // Nothing here invites what Wica would refuse.
        expect(await member.page.locator('.wic-composer').count()).toBe(0)
        expect(await member.page.getByRole('textbox', { name: 'Message' }).count()).toBe(0)
        expect(await member.page.getByRole('button', { name: `Actions for ${name}` }).count()).toBe(
          0,
        )
        expect(await member.page.getByText('Say hello below').count()).toBe(0)
        expect(await member.page.getByText('You may not do this.').count()).toBe(0)
        // What it planned can be read, with nothing to change it.
        await member.page.getByRole('button', { name: /^Next: / }).click()
        const plans = member.page.getByRole('dialog', { name: `What ${name} has planned` })
        await plans.getByText('Count the flour').waitFor()
        await plans.getByText(`Your role in ${NAME} lets you read this`).waitFor()
        expect(await plans.getByRole('button').allTextContents()).toEqual(['Close'])
        await plans.getByRole('button', { name: 'Close' }).click()
        // The way past the lists leads where there is something to reach: no field, so the
        // conversation.
        expect(
          await member.page.getByRole('button', { name: 'Go to the message field' }).count(),
        ).toBe(0)
        await member.page.getByRole('button', { name: 'Go to the conversation' }).focus()
        await member.page.keyboard.press('Enter')
        await member.page.waitForFunction(
          () => document.activeElement?.getAttribute('aria-label') === 'Conversation',
        )
      } finally {
        expect((await role('member')).status).toBeLessThan(300)
        await owner.context.close()
        await member.context.close()
      }
    })
})

describe('a request that waits in a room the person may only read', () => {
  for (const width of [1280, 360])
    test(`shows as something to read, offers no answer, and does not count for a Viewer, at ${width} pixels`, async () => {
      const member = await open('member', width)
      const name = `Asks ${width}`
      const made = await api(member.page, 'POST', '/api/agents', { name, organizationId: 'coop' })
      expect(made.status).toBeLessThan(300)
      const owner = await open('owner', 1280)
      const members = (await api(owner.page, 'GET', '/api/admin/organizations/coop')).body.members
      const id = members.find((m: { name: string }) => m.name === 'member').personId
      const role = (to: string) =>
        api(owner.page, 'PUT', `/api/admin/organizations/coop/members/${id}`, { role: to })
      try {
        await member.page.goto(`${wica.url}/a/${made.body.id}`)
        await member.page
          .getByRole('textbox', { name: 'Message' })
          .fill('Write this down with the tool: flour on Monday')
        await member.page.keyboard.press('Enter')
        // While they may answer, the request offers Allow and counts for them.
        await member.page.getByRole('button', { name: 'Allow once', exact: true }).waitFor()
        expect((await role('viewer')).status).toBeLessThan(300)
        await member.page.goto(`${wica.url}/a/${made.body.id}`)
        await member.page.getByText(`${name} waits for an admin of ${NAME}.`).waitFor()
        await member.page.getByText('May it use the tool “Write note”?').waitFor()
        for (const button of [
          'Allow once',
          'Refuse once',
          'Always allow',
          'Always refuse',
          'Refuse and say why',
        ])
          expect(
            await member.page.getByRole('button', { name: new RegExp(`^${button}`) }).count(),
          ).toBe(0)
        // Nothing waits for them: no count on Home, no request leading the hall.
        expect(await member.page.locator('[aria-label^="Home: one thing waits"]').count()).toBe(0)
        await member.page.goto(`${wica.url}/`)
        await member.page.getByText(`Your role in ${NAME} lets you read`).waitFor()
        expect(await member.page.getByText(`${name} asks you`).count()).toBe(0)
        expect(await member.page.locator('[aria-label^="Home: one thing waits"]').count()).toBe(0)
        expect(
          await member.page.getByRole('button', { name: 'Allow once', exact: true }).count(),
        ).toBe(0)
      } finally {
        expect((await role('member')).status).toBeLessThan(300)
        // What it asked and said does not stay for the tests that follow.
        await api(member.page, 'DELETE', `/api/conversations/${made.body.id}`)
        await owner.context.close()
        await member.context.close()
      }
    })
})

const wicamarade = async (page: Page, name: string): Promise<string> =>
  (await api(page, 'POST', '/api/agents', { name, organizationId: 'coop' })).body.id
const say = async (page: Page, text: string) => {
  await page.getByRole('textbox', { name: 'Message' }).fill(text)
  await page.keyboard.press('Enter')
}

describe('a room of the organization, once its person may only read it', () => {
  /** What Wica would refuse a Viewer, by the name of its button. */
  const ACTS =
    /^(Stop|Resume it|Resume|Try again|Let them go on|Allow|Refuse|Edit this message|Answer again|Show the version|Actions for|Friday|Monday)/u

  /** `make` as the member, then `read` the same page as a Viewer. */
  async function asViewer(
    width: number,
    make: (page: Page) => Promise<{ readonly path: string; readonly erase: readonly string[] }>,
    read: (page: Page) => Promise<void>,
  ) {
    const member = await open('member', width)
    const owner = await open('owner', 1280)
    const members = (await api(owner.page, 'GET', '/api/admin/organizations/coop')).body.members
    const id = members.find((m: { name: string }) => m.name === 'member').personId
    const role = (to: string) =>
      api(owner.page, 'PUT', `/api/admin/organizations/coop/members/${id}`, { role: to })
    let erase: readonly string[] = []
    try {
      const made = await make(member.page)
      erase = made.erase
      expect((await role('viewer')).status).toBeLessThan(300)
      await member.page.goto(`${wica.url}${made.path}`)
      await member.page.getByText('An admin of it can change your role.').waitFor()
      await read(member.page)
      expect(await member.page.getByRole('button', { name: ACTS }).count()).toBe(0)
      expect(await member.page.locator('.wic-composer').count()).toBe(0)
      // Nothing of it leads the hall or counts for them.
      await member.page.goto(wica.url)
      await member.page.getByText(`Your role in ${NAME} lets you read`).waitFor()
      expect(await member.page.getByRole('button', { name: ACTS }).count()).toBe(0)
      expect(await member.page.locator('[aria-label^="Home: "]').count()).toBe(0)
    } finally {
      expect((await role('member')).status).toBeLessThan(300)
      for (const one of erase) await api(member.page, 'DELETE', `/api/conversations/${one}`)
      await owner.context.close()
      await member.context.close()
    }
  }

  for (const width of [1280, 360]) {
    test(`shows the work that goes on, without the button that stops it, at ${width} pixels`, () =>
      asViewer(
        width,
        async (page) => {
          const id = await wicamarade(page, `Works ${width}`)
          await page.goto(`${wica.url}/a/${id}`)
          await say(page, 'Sort the dozens of boxes')
          await page.getByRole('button', { name: `Stop Works ${width}` }).waitFor()
          return { path: `/a/${id}`, erase: [id] }
        },
        async (page) => {
          // It still works while the Viewer looks.
          await page
            .locator('.wic-work-title', { hasText: /^(Searching|Thinking)/ })
            .first()
            .waitFor()
        },
      ))

    test(`shows the question that waits, for an admin to answer, at ${width} pixels`, () =>
      asViewer(
        width,
        async (page) => {
          const id = await wicamarade(page, `Wonders ${width}`)
          await page.goto(`${wica.url}/a/${id}`)
          await say(page, 'Ask me about the day')
          await page.getByText('Which day suits you?').first().waitFor()
          return { path: `/a/${id}`, erase: [id] }
        },
        async (page) => {
          await page.getByText('It asks: Which day suits you?').waitFor()
          expect(await page.getByText(/waits for you/iu).count()).toBe(0)
        },
      ))

    test(`says it is on a break, which an admin ends, at ${width} pixels`, () =>
      asViewer(
        width,
        async (page) => {
          const id = await wicamarade(page, `Rests ${width}`)
          const paused = await api(page, 'PATCH', `/api/agents/${id}`, { stopped: true })
          expect(paused.status).toBe(200)
          return { path: `/a/${id}`, erase: [id] }
        },
        (page) => page.getByText(`An admin of ${NAME} can resume it.`).waitFor(),
      ))

    test(`shows a channel, what one asks there and what holds them, to read, at ${width} pixels`, () =>
      asViewer(
        width,
        async (page) => {
          const names = [`Oven ${width}`, `Till ${width}`] as const
          const ids = [await wicamarade(page, names[0]), await wicamarade(page, names[1])]
          const made = await api(page, 'POST', '/api/channels', { name: 'Shop', agents: ids })
          expect(made.status).toBeLessThan(300)
          await page.goto(`${wica.url}/c/${made.body.id}`)
          await say(page, `@Till-${width} write this down with the tool: rye on Friday`)
          await page
            .getByRole('button', { name: /^Allow/ })
            .first()
            .waitFor()
          return { path: `/c/${made.body.id}`, erase: [made.body.id, ...ids] }
        },
        async (page) => {
          await page.getByText(`Till ${width} waits for an admin of ${NAME}.`).waitFor()
          await page.getByText('May it use the tool “Write note”?').waitFor()
        },
      ))
  }
})

describe('a message Wica refuses', () => {
  test('stays in its field, and the page says why', async () => {
    const { context, page } = await open('member', 1280)
    const field = page.getByRole('textbox', { name: 'A quick question' })
    await field.fill('What flour do we need?')
    // The role changes while the page is open, as when an admin lowers it.
    const admin = await open('admin', 1280)
    const members = (await api(admin.page, 'GET', '/api/admin/organizations/coop')).body.members
    const id = members.find((m: { name: string }) => m.name === 'member').personId
    const role = (to: string) =>
      api(admin.page, 'PUT', `/api/admin/organizations/coop/members/${id}`, { role: to })
    expect((await role('viewer')).status).toBeLessThan(300)
    await page.getByRole('button', { name: 'Send' }).click()
    await page.locator('.wica-toast', { hasText: 'Your role in this organization' }).waitFor()
    expect(await field.inputValue()).toBe('What flour do we need?')
    expect((await role('member')).status).toBeLessThan(300)
    await admin.context.close()
    await context.close()
  })
})

describe('the members page', () => {
  test('lets a member leave the organization', async () => {
    const { context, page } = await open('leaver', 1280, '/settings/organizations/coop/members')
    await page.getByRole('button', { name: 'Leave this organization' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Leave', exact: true }).click()
    await page.waitForURL(/\/settings\/profile$/u)
    const account = (await api(page, 'GET', '/api/me')).body
    expect(account.organizations).toEqual([])
    await context.close()
  })

  test("asks before it changes the person's own role, and offers to remove only the others", async () => {
    const { context, page } = await open('lowered', 1280, '/settings/organizations/coop/members')
    const own = page.getByRole('listitem').filter({ hasText: 'lowered (you)' })
    await own.getByRole('radio', { name: 'Viewer' }).waitFor()
    expect(await own.getByRole('button', { name: 'Remove' }).count()).toBe(0)
    await own.getByRole('radio', { name: 'Viewer' }).click()
    const dialog = page.getByRole('dialog')
    await dialog.getByText(`Become Viewer of ${NAME}?`).waitFor()
    expect((await api(page, 'GET', '/api/me')).body.organizations[0].role).toBe('admin')
    await dialog.getByRole('button', { name: 'Change my role' }).click()
    await page.getByText('Your role: Viewer.').waitFor()
    await context.close()
  })
})

describe('the places an organization changes', () => {
  test('keep every button of the bar of a phone whole', async () => {
    const { context, page } = await open('member', 360, '/', 740)
    const last = page.getByRole('button', { name: /profile, trash and sign out/ })
    const box = (await last.boundingBox())!
    expect(box.x + box.width).toBeLessThanOrEqual(360)
    await context.close()
  })

  for (const [width, height] of [
    [1920, 1080],
    [360, 740],
  ] as const)
    test(`line up who a new question works for with its field, the card whole, at ${width} pixels`, async () => {
      const { context, page } = await open('member', width, '/new', height)
      // The earlier address gives way to the organization's, whose page is drawn anew.
      await page.waitForURL((url) => url.pathname === '/coop/new')
      const works = page.getByRole('radiogroup', { name: 'Works for' })
      const left = (await works.boundingBox())!.x
      const field = (await page.locator('.wic-composer-box').boundingBox())!.x
      expect(Math.abs(left - field)).toBeLessThanOrEqual(1)
      await page.waitForTimeout(600)
      const card = (await page.locator('.wica-house-card').boundingBox())!
      const wall = (await page.locator('.wica-wall').boundingBox())!
      expect(card.y).toBeGreaterThanOrEqual(wall.y + wall.height)
      await context.close()
    })

  test('keep the section shown in sight in the list of the settings', async () => {
    const path = '/settings/organizations/coop/permissions'
    const { context, page } = await open('admin', 1280, path, 720)
    const line = page.getByRole('navigation', { name: 'Settings' }).locator('[aria-current="page"]')
    await line.waitFor()
    await page.waitForTimeout(300)
    const box = (await line.boundingBox())!
    expect(box.y + box.height).toBeLessThanOrEqual(720)
    await context.close()
  })

  test('name the organization on the wall of a section, on a phone', async () => {
    const { context, page } = await open('admin', 360, '/settings/organizations/coop/usage-limits')
    await page.locator('.wica-wall-about', { hasText: NAME }).waitFor()
    for (const chip of await page.locator('.wica-chip').all()) {
      const box = (await chip.boundingBox())!
      expect(box.x + box.width).toBeLessThanOrEqual(360)
    }
    await context.close()
  })
})

describe('setup for a member of an organization that pays for a model', () => {
  test('is led by its model at once, asks for no provider, and arrives among its rooms', async () => {
    const owner = await open('owner', 1280)
    const key = apiPaths.modelKey('openrouter', { kind: 'organization', id: 'coop' })
    const paid = await api(owner.page, 'PUT', key, { key: 'pretend-openrouter-key' })
    expect(paid.status).toBeLessThan(300)
    const { context, page } = await open('newcomer', 1280)
    await page
      .getByRole('group', { name: 'Languages' })
      .getByRole('button', { name: 'Français' })
      .click()
    await page.locator('.wica-house-turn', { hasText: PRETEND_REPLY.slice(0, 40) }).waitFor()
    await page.getByText(`${NAME} pays for this conversation`).waitFor()
    expect(await page.getByText('Welcome to Wica!').count()).toBe(0)
    expect(await page.getByRole('group', { name: 'OpenRouter' }).count()).toBe(0)
    // The composer offers what the organization pays for, and not this Wica's own model.
    const field = page.getByRole('textbox')
    await field.fill('I bake at night.')
    await field.press('Enter')
    await page
      .locator('.wica-house-turn', { hasText: PRETEND_REPLY.slice(0, 40) })
      .nth(1)
      .waitFor()
    await page.getByRole('button', { name: 'Finish setup' }).click()
    await page
      .getByRole('navigation', { name: `Rooms of ${NAME}` })
      .first()
      .waitFor()
    await context.close()
    await owner.context.close()
  })
})

/** Opens Home as `person` with one story in it, from a Wicamarade they made for the organization. */
const withStory = async (person: Person, width: number) => {
  const { context, page } = await open(person, width)
  const made = await api(page, 'POST', '/api/agents', {
    name: `News of ${person}`,
    organizationId: 'coop',
  })
  expect(made.status).toBeLessThan(300)
  await page.goto(wica.url)
  const db = new Database(join(folder, 'wica.db'), { readonly: true })
  const counted = db.query('select 1 from seen_marks where journal = ?')
  for (let i = 0; counted.get(made.body.id) === null && i < 80; i++) await Bun.sleep(100)
  db.close()
  // It speaks by itself, woken by a program that knows its address.
  const hook = await api(page, 'POST', `/api/agents/${made.body.id}/webhook`, {})
  await fetch(new URL(hook.body.url, wica.url), { method: 'POST', body: 'ponder' })
  await page.getByText(/^\d+ stor(y|ies) for you$/u).waitFor()
  return { context, page }
}

test('what one person of the organization has seen changes nothing for another one', async () => {
  const mine = await withStory('admin', 1280)
  const theirs = await withStory('owner', 360)
  await press(mine.page.getByRole('button', { name: /^Open/ }))
  await mine.page.waitForTimeout(1500)
  await mine.page.keyboard.press('Escape')
  await mine.page.locator('.wica-pile').waitFor({ state: 'detached' })
  for (const reload of [false, true]) {
    if (reload) await theirs.page.goto(wica.url)
    await theirs.page.waitForTimeout(1000)
    await theirs.page.getByText('1 story for you').waitFor()
  }
  await mine.context.close()
  await theirs.context.close()
})

test('who can use a service or a skill is chosen on the screen, and is its accesses', async () => {
  const { context, page } = await open('admin', 1280)
  const accesses = async (kind: string, id: string) =>
    (await api(page, 'GET', `/api/access/${kind}/${id}`)).body.access.map(
      ({ with: other, level }: { with: object; level: string }) => ({ with: other, level }),
    )
  const coop = [{ with: { kind: 'organization', id: 'coop' }, level: 'use' }]
  const members = page.getByText(`Members of ${NAME}`, { exact: true })
  const onlyYou = page.getByText('Only you', { exact: true })

  const added = await api(page, 'POST', '/api/connectors', {
    name: 'orders',
    url: 'https://orders.example/mcp',
  })
  expect(added.status).toBe(201)
  await page.goto(`${wica.url}/settings/connectors`)
  for (const [choice, held] of [
    [members, coop],
    [onlyYou, []],
  ] as const) {
    await press(page.getByRole('button', { name: 'More for orders' }))
    await press(page.getByText('Who can use it', { exact: true }))
    await press(page.getByRole('dialog').locator(choice))
    await press(page.getByRole('dialog').getByRole('button', { name: 'Save' }))
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    expect(await accesses('connector', added.body.id)).toEqual(held)
  }

  await page.goto(`${wica.url}/settings/skills`)
  await press(page.getByRole('button', { name: 'New skill' }))
  await page.getByLabel('Name', { exact: true }).fill('orders')
  await page.getByLabel('When to use it').fill('When someone orders bread.')
  await page.getByLabel('Instructions').fill('Write the order down.')
  await press(members)
  // The skill is saved, then sharing it fails once: saving again shares it, and makes no other.
  await page.route('**/api/access/**', (route) => route.abort(), { times: 1 })
  const save = page.getByRole('button', { name: 'Save the skill' })
  await press(save)
  await page.getByRole('alert').first().waitFor()
  await press(save)
  await save.waitFor({ state: 'detached' })
  const mine = (await api(page, 'GET', '/api/skills')).body.skills.filter(
    ({ name }: { name: string }) => name === 'orders',
  )
  expect(mine).toHaveLength(1)
  expect(await accesses('skill', mine[0].id)).toEqual(coop)
  await context.close()
})
