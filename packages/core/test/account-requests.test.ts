// A guest asks for an account where the administrators decide who has one (ADR 0097), by the API a
// browser uses. Accounts are made through a way in of the test, which asks the same rule and joins the
// guest as the real ones do; what the real ones prove, such as a mailbox, is in their own tests.

import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { Hono } from 'hono'
import { OWN_PROVIDER, type SignIn } from '../src/auth/port.ts'
import { hashToken } from '../src/auth/tokens.ts'
import type { WicaPorts } from '../src/options.ts'
import { createInstanceSettings } from '../src/platform/settings.ts'
import { closed, directory } from './auth/fake-sign-in.ts'
import { guestThrough, linkTo } from './fixtures/guests.ts'
import { arrive } from './fixtures/signed-in.ts'
import { whole } from './fixtures/whole-wica.ts'

setDefaultTimeout(60_000)

const BASE = 'http://localhost'
const OWN = '/api/me/account-request'
const REQUESTS = '/api/admin/sign-up/requests'
const DAY_MINUTES = 24 * 60

const joining: SignIn = {
  ...closed,
  routes: (context) =>
    new Hono().post('/make', async (c) => {
      const { email } = (await c.req.json()) as { email: string }
      const admitted = await context.admits(email)
      if (!admitted.ok || !admitted.value) return c.json({ error: 'SignUpClosed' }, 403)
      const joined = await context.join(c.req.raw, { name: 'Zoe', email }, (subject) => ({
        provider: OWN_PROVIDER,
        subject,
      }))
      if (!joined.ok) return c.json({ error: joined.failure._tag }, 409)
      await context.arrived(email)
      const entered = await context.enter(c.req.raw, joined.value.personId)
      if (!entered.ok) return c.json({ error: entered.failure._tag }, 409)
      c.header('set-cookie', entered.value)
      return c.json({ personId: joined.value.personId })
    }),
}

let t: Awaited<ReturnType<typeof whole>>
afterEach(async () => {
  await t.settle()
  await t.close()
})

async function scene(signIn: SignIn = joining, before?: (ports: WicaPorts) => Promise<void>) {
  t = await whole({ signIn, ...(before ? { before } : {}) })
  const ada = await arrive(t.ports.auth, 'ada')
  const bob = await arrive(t.ports.auth, 'bob')
  const send = async (
    carried: Record<string, string>,
    method: string,
    path: string,
    body?: unknown,
  ) => {
    const response = await t.wica.app.fetch(
      new Request(`${BASE}${path}`, {
        method,
        headers: { ...carried, 'content-type': 'application/json', origin: BASE },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
    const text = await response.text()
    return {
      status: response.status,
      body: (text === '' ? {} : JSON.parse(text)) as Record<string, unknown>,
      cookie: response.headers.getSetCookie()[0]?.split(';')[0] ?? '',
    }
  }
  const { token } = await linkTo(t.ports, t.agent, 'ada')
  const guest = async (through = token) => ({
    cookie: await guestThrough((request) => t.wica.app.fetch(request), BASE, through),
  })
  const answer = (email: string, how: 'accept' | 'refuse', by: Record<string, string> = ada) =>
    send(by, 'POST', `${REQUESTS}/${encodeURIComponent(email)}/${how}`, {})
  return { ada, bob, send, guest, answer }
}

test('a guest asks, an administrator accepts, and the account keeps what the guest had', async () => {
  const { ada, bob, send, guest, answer } = await scene()
  const zoe = await guest()
  const own = () => send(zoe, 'GET', OWN)
  expect((await own()).body).toEqual({ state: 'open' })
  const make = () => send(zoe, 'POST', '/auth/wica/make', { email: 'zoe@example.com' })
  expect((await make()).status).toBe(403)
  expect((await send(zoe, 'PUT', OWN, { email: 'not an address' })).status).toBe(400)

  const waiting = { state: 'waiting', email: 'zoe@example.com' }
  expect((await send(zoe, 'PUT', OWN, { email: 'Zoe@Example.com' })).body).toEqual(waiting)
  expect((await own()).body).toEqual(waiting)
  expect((await send(ada, 'GET', REQUESTS)).body).toMatchObject({
    requests: [{ email: 'zoe@example.com' }],
  })
  // Only an administrator reads the requests and answers them.
  expect((await send(bob, 'GET', REQUESTS)).status).toBe(403)
  expect((await answer('zoe@example.com', 'accept', bob)).status).toBe(403)
  expect((await answer('zoe@example.com', 'accept', zoe)).status).toBe(403)

  expect((await answer('zoe@example.com', 'accept')).status).toBe(204)
  expect((await own()).body).toEqual({ state: 'accepted', email: 'zoe@example.com' })
  expect((await answer('zoe@example.com', 'refuse')).status).toBe(404)

  const before = await send(zoe, 'GET', '/auth/session')
  const made = await make()
  expect(made.status).toBe(200)
  // The same person, who still opens the room, and who asks for nothing any more.
  expect(before.body).toMatchObject({ principal: { personId: made.body.personId } })
  const account = { cookie: made.cookie }
  expect((await send(account, 'GET', `/api/conversations/${t.agent}`)).status).toBe(200)
  expect((await send(account, 'GET', OWN)).body).toEqual({ state: 'closed' })
  expect((await send(ada, 'GET', '/api/admin/sign-up')).body).toMatchObject({ invitations: [] })
})

test('a refused guest reads it, and asks again only after a week', async () => {
  const { send, guest, answer } = await scene()
  const zoe = await guest()
  await send(zoe, 'PUT', OWN, { email: 'zoe@example.com' })
  expect((await answer('zoe@example.com', 'refuse')).status).toBe(204)
  expect((await send(zoe, 'GET', OWN)).body).toMatchObject({ state: 'refused' })
  expect((await send(zoe, 'PUT', OWN, { email: 'other@example.com' })).status).toBe(403)
  t.later(7 * DAY_MINUTES + 1)
  expect((await send(zoe, 'GET', OWN)).body).toEqual({ state: 'open' })
  expect((await send(zoe, 'PUT', OWN, { email: 'zoe@example.com' })).status).toBe(200)
})

test('the guest reads the same for an address that has an account, that someone asks with, and any other', async () => {
  const { ada, send, guest } = await scene()
  await t.ports.auth.people.create({
    id: 'carol',
    name: 'Carol',
    email: 'carol@example.com',
    at: new Date(),
  })
  const read: unknown[] = []
  for (const email of ['carol@example.com', 'new@example.com', 'new@example.com']) {
    const one = await guest()
    const { status, body } = await send(one, 'PUT', OWN, { email })
    read.push([status, { ...body, email: '' }], (await send(one, 'GET', OWN)).body['state'])
  }
  expect(read.slice(2)).toEqual([...read.slice(0, 2), ...read.slice(0, 2)])
  // The administrator sees one request for each address.
  expect((await send(ada, 'GET', REQUESTS)).body).toMatchObject({
    requests: [{ email: 'carol@example.com' }, { email: 'new@example.com' }],
  })
})

test('a link that circulates brings a few requests, and leaves those of another link their turn', async () => {
  const { ada, send, guest } = await scene()
  const statuses: number[] = []
  for (let i = 0; i < 12; i++)
    statuses.push((await send(await guest(), 'PUT', OWN, { email: `g${i}@example.com` })).status)
  expect(statuses[0]).toBe(200)
  expect(statuses.at(-1)).toBe(429)
  const { requests } = (await send(ada, 'GET', REQUESTS)).body as { requests: unknown[] }
  expect(requests.length).toBe(statuses.filter((status) => status === 200).length)
  const other = await linkTo(t.ports, t.other, 'ada')
  const late = await send(await guest(other.token), 'PUT', OWN, { email: 'late@example.com' })
  expect(late.status).toBe(200)
})

test('nobody asks where anyone may create an account, nor where a directory decides', async () => {
  const open = await scene()
  const zoe = await open.guest()
  await open.send(zoe, 'PUT', OWN, { email: 'zoe@example.com' })
  await t.ports.auth.signUp.setMode('open', new Date())
  expect((await open.send(zoe, 'GET', OWN)).body).toEqual({ state: 'closed' })
  expect((await open.send(zoe, 'PUT', OWN, { email: 'z@example.com' })).status).toBe(404)
  expect((await open.send(open.ada, 'GET', REQUESTS)).body).toEqual({ requests: [] })
  await t.settle()
  await t.close()

  // An SSO open to everyone leaves the rule to the administrators; its directory does not.
  const company = await scene(directory)
  const lea = await company.guest()
  expect((await company.send(lea, 'GET', OWN)).body).toEqual({ state: 'open' })
  await t.settle()
  await t.close()

  const decided = await scene(directory, async ({ settings: store }) => {
    const settings = createInstanceSettings({ store, now: () => new Date() })
    const tokenHash = await hashToken('directory-token')
    await settings.change('scim', () => ({ tokenHash, groups: {} }))
  })
  const max = await decided.guest()
  expect((await decided.send(max, 'GET', OWN)).body).toEqual({ state: 'closed' })
  expect((await decided.send(max, 'PUT', OWN, { email: 'max@example.com' })).status).toBe(404)
})
