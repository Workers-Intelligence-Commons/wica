// What a person can do, their Wicamarade does when asked (ADR 0056), in a real browser and on a
// phone as on a wide screen: "connect notion" goes from the sentence to the sign-in and back, the
// theme changes for the person, a key is proposed, accepted and shown once, and a program's request
// is answered in the hall. The demonstration Wica (test/e2e/wica.ts) stays on this computer.
//
//   bun run browser            # in apps/web: builds dist/, runs check.ts, then these files

import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type Browser, type BrowserContext, chromium, type Page } from 'playwright-core'
import { out } from '../../scripts/out.ts'
import { startDemoWica } from '../e2e/wica.ts'
import { findChromium } from './check.ts'
import { press, ready } from './ready.ts'

setDefaultTimeout(60_000)
const STEP_MS = 10_000
const dist = out('index.html')
/** Where to keep a picture of each step, to look at them; none when absent. */
const pictures = process.env['WICA_PICTURES']

let browser: Browser
let home = ''

beforeAll(async () => {
  if (!existsSync(dist)) throw new Error('No web build: run `bun run build` in apps/web first.')
  home = await mkdtemp(join(tmpdir(), 'wica-tools-browser-'))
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

const pressed = (page: Page, name: string) =>
  page.getByRole('button', { name, exact: true }).first().click()

const say = async (page: Page, words: string) => {
  await page.locator('.wic-composer-field').fill(words)
  await page.locator('.wic-composer-field').press('Enter')
}

const sideways = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

describe.each([360, 1440])('at %ipx', (width) => {
  let wica: Awaited<ReturnType<typeof startDemoWica>>
  let context: BrowserContext
  let page: Page
  let room = ''

  /** The button can be pressed where it stands: nothing, such as the composer, is over it. */
  const reachable = (name: string) =>
    page.getByRole('button', { name, exact: true }).click({ trial: true })
  const picture = async (name: string) => {
    await page.evaluate(() =>
      Promise.all(
        document
          .getAnimations()
          // An animation that follows the scrolling, as a step leaving under a line does, has no end.
          .filter((it) => it.timeline instanceof DocumentTimeline)
          .filter((it) => it.effect?.getTiming().iterations !== Infinity)
          .map((it) => it.finished.catch(() => undefined)),
      ),
    )
    if (pictures) await page.screenshot({ path: join(pictures, `${width}-${name}.png`) })
    // Nothing a Wicamarade asks may widen the page.
    expect(await sideways(page)).toBeLessThanOrEqual(0)
  }

  beforeAll(async () => {
    wica = await startDemoWica('single-person')
    const phone = width < 768
    context = await browser.newContext({
      viewport: { width, height: 860 },
      colorScheme: 'light',
      ...(phone ? { hasTouch: true, isMobile: true } : {}),
    })
    context.setDefaultTimeout(STEP_MS)
    page = await context.newPage()
    await page.goto(wica.launch)
    await page.waitForURL((url) => !url.pathname.startsWith('/auth'))
    await api(page, 'POST', '/api/me/setup', {})
    const made = await api(page, 'POST', '/api/agents', { name: 'Vie perso' })
    room = made.body.id
    await api(page, 'PUT', `/api/agents/${room}/grants`, { connectors: [] })
    await page.goto(`${wica.interface}/a/${room}`)
    await page.locator('.wic-composer-field').waitFor()
  })
  afterAll(async () => {
    await context?.close()
    await wica?.stop()
  })

  test('"connect notion" connects it, gives it, and comes back to the room', async () => {
    await say(page, 'connect notion')
    await page.locator('.wic-btn-primary', { hasText: 'give' }).waitFor()
    // Only one other way remains, so it is a quiet button on a phone too, never a menu of one row.
    await reachable('Refuse and say why')
    const sheet = page.locator('.wic-question')
    expect(await sheet.getByRole('button', { name: 'More ways to answer' }).count()).toBe(0)
    expect(
      await sheet
        .getByRole('button', { name: 'Refuse and say why', exact: true })
        .getAttribute('class'),
    ).toContain('wic-btn-quiet')
    // The service is named in words, and the sheet has one red button, one ink and the rest quiet.
    expect(await sheet.locator('.wica-sent').textContent()).toBe('Notion')
    expect(await sheet.locator('.wic-btn-primary').count()).toBe(1)
    expect(await sheet.locator('.wic-btn-ink').count()).toBe(1)
    expect(
      await sheet.getByRole('button', { name: 'Connect Notion only' }).getAttribute('class'),
    ).toContain('wic-btn-quiet')
    await picture('1-agreement')
    await page.locator('.wic-btn-primary', { hasText: 'give' }).click()
    await page.getByRole('button', { name: 'Sign in' }).waitFor()
    await picture('2-sign-in')
    await pressed(page, 'Sign in')
    await page.getByRole('link', { name: 'Allow' }).click()
    await page.getByText('The tool answered', { exact: false }).waitFor()
    await picture('3-connected')
    const agent = await api(page, 'GET', `/api/agents/${room}`)
    const { connectors } = (await api(page, 'GET', '/api/connectors')).body
    expect(agent.body.connectors).toEqual([connectors[0].id])
  })

  test('"dark theme" turns Wica dark once the person agrees, and Wica keeps it', async () => {
    await say(page, 'dark theme please')
    await pressed(page, 'Allow')
    await page.waitForFunction(() => document.documentElement.dataset['theme'] === 'dark')
    await picture('4-dark')
    expect((await api(page, 'GET', '/api/me')).body.theme).toBe('dark')
  })

  test('a key is proposed, accepted, and shown once to the person alone', async () => {
    await say(page, 'make a key')
    await page.getByText('It ends by itself', { exact: false }).waitFor()
    await picture('5-proposal')
    // What programs with the key do without asking is the person's to answer, so nothing is chosen.
    const accept = page.getByRole('button', { name: 'Accept', exact: true })
    expect(await accept.isDisabled()).toBe(true)
    await page.getByText('Ask me each time', { exact: true }).click()
    await accept.click()
    const shown = page.getByRole('dialog')
    await shown.getByText('wica_', { exact: false }).waitFor()
    await picture('6-key')
    const token = /wica_\S+/u.exec((await shown.textContent()) ?? '')?.[0] as string
    expect(token.length).toBeGreaterThan(20)
    await pressed(page, 'I copied it')
    await shown.waitFor({ state: 'hidden' })
    // It went to the person alone: the conversation the Wicamarade reads holds none of it.
    expect(await page.locator('body').textContent()).not.toContain(token)
  })

  test("a program's request waits in the hall, by the program's name, until it is answered", async () => {
    const { token } = (await api(page, 'POST', '/auth/api-keys', { name: 'My agenda' })).body
    const ask = (call?: string) =>
      fetch(`${wica.url}/api/me/theme`, {
        method: 'PUT',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
          ...(call === undefined ? {} : { 'x-wica-call': call }),
        },
        body: JSON.stringify({ theme: 'light' }),
      })
    const asked = await ask()
    expect(asked.status).toBe(202)
    const { waiting } = (await asked.json()) as { waiting: { call: string } }
    await page.goto(wica.interface)
    await press(page.getByRole('button', { name: 'Open it' }))
    await ready(page)
    await page.getByText('My agenda asks you').waitFor()
    await picture('7-program')
    await pressed(page, 'Allow')
    await page.getByText('My agenda asks you').waitFor({ state: 'hidden' })
    expect((await ask(waiting.call)).status).toBe(204)
    expect((await api(page, 'GET', '/api/me')).body.theme).toBe('light')
  })

  test('a check waits in the hall by the name of its Wicamarade, then wakes it in its room', async () => {
    const script = `await tools.write_note({ text: 'The bakery has bread' })
return { wake: true, prompt: 'The bakery has bread again.' }`
    const check = { note: 'fresh bread at the bakery', script, every_minutes: 30 }
    await page.goto(`${wica.interface}/a/${room}`)
    await say(page, `use set_check ${JSON.stringify(check)}`)
    await page.getByText('waits for the person', { exact: false }).first().waitFor()
    await page.goto(`${wica.interface}/`)
    const asks = 'Vie perso asks you, to check: fresh bread at the bakery'
    await press(page.getByRole('button', { name: /^Open (it|them)$/u }))
    await ready(page)
    await page.getByText(asks, { exact: true }).waitFor()
    await picture('8-check')
    await pressed(page, 'Allow')
    await page.getByText(asks, { exact: true }).waitFor({ state: 'hidden' })
    await page.goto(`${wica.interface}/a/${room}`)
    await page
      .getByText('Woken by a check it had set. The bakery has bread again.', { exact: false })
      .first()
      .waitFor()
    await picture('8-woken')
  })

  test('connecting a program asks once what it may do without asking, with nothing chosen ahead', async () => {
    const redirect = `${wica.url}/program-came-back`
    const verifier = 'v'.repeat(43)
    const registered = await fetch(`${wica.url}/oauth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Notes on my desk',
        redirect_uris: [redirect],
        token_endpoint_auth_method: 'none',
      }),
    })
    const { client_id: client } = (await registered.json()) as { client_id: string }
    const asked = new URL('/oauth/authorize', wica.url)
    asked.search = new URLSearchParams({
      response_type: 'code',
      client_id: client,
      redirect_uri: redirect,
      code_challenge: new Bun.CryptoHasher('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString()
    await page.goto(asked.href)
    await page.getByText('Notes on my desk', { exact: false }).first().waitFor()
    await picture('8-consent')
    const allow = page.getByRole('button', { name: 'Allow', exact: true })
    expect(await allow.isDisabled()).toBe(true)
    await page.getByText('Without asking', { exact: true }).click()
    await allow.click()
    await page.waitForURL((url) => url.pathname === '/program-came-back')
    // The program finishes its sign-in with the code the browser brought back.
    const signedIn = await fetch(`${wica.url}/oauth/token`, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        client_id: client,
        redirect_uri: redirect,
        code: new URL(page.url()).searchParams.get('code') ?? '',
        code_verifier: verifier,
      }),
    })
    expect(signedIn.status).toBe(200)
    // The answer became a rule for that program alone, which the person finds in Settings.
    await page.goto(`${wica.interface}/settings/tool-approvals`)
    await page.getByText('Notes on my desk', { exact: false }).first().waitFor()
    await picture('9-rule')
  })

  test('a request says whose the thing would be, however long what comes before it', async () => {
    await api(page, 'POST', '/api/admin/organizations', {
      id: 'acme',
      name: 'Acme',
      owner: 'local',
    })
    await page.goto(`${wica.interface}/a/${room}`)
    const skill = {
      name: 'tidy',
      description: 'Tidies a text.',
      body: 'Make it short. '.repeat(60),
      owner: { kind: 'organization', id: 'acme' },
    }
    await say(page, `use create_skill ${JSON.stringify(skill)}`)
    await page.getByText('Acme, the organization').waitFor()
    await reachable('Refuse')
    await picture('10-whose')
    await pressed(page, 'Refuse')
  })

  test('a message of a program shows under its name, never as the person', async () => {
    const { token } = (
      await api(page, 'POST', '/auth/api-keys', { name: 'Garden script', unasked: 'allow' })
    ).body
    const sent = await fetch(`${wica.url}/api/conversations/${room}/messages`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ parts: [{ type: 'text', text: 'The tomatoes are dry' }] }),
    })
    expect(sent.status).toBeLessThan(300)
    await page.getByText('Program “Garden script” says').waitFor()
    await picture('11-sender')
  })

  test('creating a key asks what it may do without asking, with nothing chosen ahead', async () => {
    // The keys are among the programs that use them; the page they had alone leads there.
    await page.goto(`${wica.interface}/settings/api-keys`)
    await page.waitForURL((url) => url.pathname.endsWith('/settings/programs'))
    // The page has drawn the keys it holds, so what is typed in it stays.
    await page.getByText('Garden script', { exact: true }).waitFor()
    await page.getByLabel('Name', { exact: true }).fill('Backup')
    const create = page.getByRole('button', { name: 'Create a key', exact: true })
    expect(await create.isDisabled()).toBe(true)
    await page.getByText('Ask me each time', { exact: true }).click()
    await create.scrollIntoViewIfNeeded()
    await picture('12-new-key')
    await create.click()
    await page.getByRole('dialog').getByText('wica_', { exact: false }).waitFor()
    await page.getByRole('dialog').getByRole('button', { name: 'I copied it' }).click()
    // The new key is in the list of the same page, where it is renamed.
    const row = (name: string) => page.getByRole('listitem').filter({ hasText: name })
    await row('Backup').getByRole('button', { name: 'Rename' }).click()
    await page.getByRole('dialog').getByLabel('Name', { exact: true }).fill('Night copy')
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
    await row('Night copy').waitFor()
    expect(await row('Backup').count()).toBe(0)
  })

  test('Settings list the programs connected, and one whose key is revoked stops at once', async () => {
    const { token } = (
      await api(page, 'POST', '/auth/api-keys', { name: 'Seed counter', unasked: 'pending' })
    ).body
    const reads = () =>
      fetch(`${wica.url}/api/me`, { headers: { authorization: `Bearer ${token}` } })
    expect((await reads()).status).toBe(200)
    await page.goto(`${wica.interface}/settings/programs`)
    const row = page.getByRole('listitem').filter({ hasText: 'Seed counter' })
    await row.getByText('Uses an API key created on').waitFor()
    await picture('13-programs')
    await row.getByRole('button', { name: 'Revoke' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Revoke' }).click()
    await row.waitFor({ state: 'detached' })
    expect((await reads()).status).toBe(401)
    // A program signed in stands on the same page, and is disconnected there.
    const editor = page.getByRole('listitem').filter({ hasText: 'Notes on my desk' })
    await editor.getByText('Signed in as you').waitFor()
    await editor.getByRole('button', { name: 'Disconnect' }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Disconnect' }).click()
    await editor.waitFor({ state: 'detached' })
  })

  test('Settings say when each permission that ends by itself does', async () => {
    const until = new Date(Date.now() + 90 * 60_000).toISOString()
    const { status } = await api(page, 'PUT', '/api/settings/permissions', {
      rules: [
        { tool: 'rename_person', answer: 'allow', until },
        { tool: 'set_theme', answer: 'deny', reason: 'No.', since: until },
      ],
    })
    expect(status).toBe(204)
    await page.goto(`${wica.interface}/settings/tool-approvals`)
    await page.getByText('Set aside until', { exact: false }).waitFor()
    await picture('13-rules-that-end')

    const skill = { name: 'watering', description: 'Waters.', body: 'Water.' }
    const { id } = (await api(page, 'POST', '/api/skills', skill)).body
    const grant = `/api/agents/${room}/grants/skill/${id}`
    expect((await api(page, 'DELETE', grant, { until })).status).toBe(200)
    await page.goto(`${wica.interface}/settings/wicamarades`)
    const tag = page.getByRole('button', { name: /^watering/u })
    await tag.getByText('taken back until', { exact: false }).waitFor()
    await tag.scrollIntoViewIfNeeded()
    await picture('14-gifts-that-end')
    // A press changes it for good: what was taken back for a while is given again, with no date.
    await tag.click()
    await tag.getByText('until', { exact: false }).waitFor({ state: 'detached' })
    expect(await tag.getAttribute('aria-pressed')).toBe('true')
    expect((await api(page, 'PUT', grant, { until })).status).toBe(200)

    const account = '/api/admin/instance/admins/local'
    expect((await api(page, 'PUT', account, { until })).status).toBeLessThan(300)
    await page.goto(`${wica.interface}/settings/wica/accounts`)
    await page.getByText('Administrator until', { exact: false }).waitFor()
    await picture('15-administrators')
  })
})
