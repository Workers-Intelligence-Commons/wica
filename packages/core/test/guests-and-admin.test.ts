// Guests and administration through the API, with Wica's real authorization (ADR 0016, 0020).

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'

let wica: RunningWica
let cookie: string

const call = (path: string, headers: Record<string, string>, init: RequestInit = {}) =>
  fetch(`${wica.url}${path}`, {
    ...init,
    headers: { 'content-type': 'application/json', ...headers, ...init.headers },
  })
const asPerson = (path: string, init: RequestInit = {}) => call(path, { cookie }, init)
const json = (body: unknown): RequestInit => ({ body: JSON.stringify(body) })

async function newGuest(headers: Record<string, string> = {}) {
  const taken = await fetch(`${wica.url}/auth/guests`, { method: 'POST' })
  const { id, secret } = (await taken.json()) as { id: string; secret: string }
  return (path: string, init: RequestInit = {}) =>
    call(path, { 'x-wica-guest': `${id}.${secret}`, ...headers }, init)
}

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Hello.'), {
    guestDailyMessages: 2,
    secrets: true,
  })
  cookie = await wica.launch()
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

describe('a guest', () => {
  test("talks in its own conversations on the instance's model, up to its daily count", async () => {
    const asGuest = await newGuest()
    const started = await asGuest('/api/conversations', {
      method: 'POST',
      ...json({ title: 'Hi' }),
    })
    expect(started.status).toBe(201)
    const thread = (await started.json()) as { id: string; model: string | null }
    // The conversation names no model of its own: it calls the instance's.
    expect(thread.model).toBeNull()
    const send = (text: string) =>
      asGuest(`/api/conversations/${thread.id}/messages`, {
        method: 'POST',
        ...json({ parts: [{ type: 'text', text }] }),
      })
    expect((await send('One')).status).toBe(200)
    expect((await send('Two')).status).toBe(200)
    const third = await send('Three')
    expect(third.status).toBe(429)
    expect(((await third.json()) as { error: string }).error).toBe('DailyLimitReached')
    expect(
      (await asGuest(`/api/streams/${encodeURIComponent(`conversation:${thread.id}`)}`)).status,
    ).toBe(200)
    // Its own index lists its conversations.
    const session = (await (await asGuest('/auth/session')).json()) as {
      principal: { guestId: string }
    }
    const index = await asGuest(
      `/api/streams/${encodeURIComponent(indexStream(`guest:${session.principal.guestId}`))}`,
    )
    expect(index.status).toBe(200)
    expect(JSON.stringify(await index.json())).toContain(`conversation:${thread.id}`)
    await wica.settle()
  })

  test("a guest's message forgets the counts of the days before", async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    const { guests } = wica.ports.auth
    expect(await guests.count(['earlier'], yesterday, 1)).toEqual({ ok: true, value: true })
    expect(await guests.count(['earlier'], yesterday, 1)).toEqual({ ok: true, value: false })
    const asGuest = await newGuest({ 'x-wica-fingerprint': 'another browser' })
    const started = await asGuest('/api/conversations', { method: 'POST', ...json({}) })
    const thread = (await started.json()) as { id: string }
    const sent = await asGuest(`/api/conversations/${thread.id}/messages`, {
      method: 'POST',
      ...json({ parts: [{ type: 'text', text: 'Hello' }] }),
    })
    expect(sent.status).toBe(200)
    expect(await guests.count(['earlier'], yesterday, 1)).toEqual({ ok: true, value: true })
    await wica.settle()
  })

  test('gets no more messages from a new guest key in the same browser', async () => {
    const browser = { 'x-wica-fingerprint': 'browser-1' }
    const sendAs = async (asGuest: Awaited<ReturnType<typeof newGuest>>) => {
      const conversation = (await (
        await asGuest('/api/conversations', { method: 'POST', ...json({ title: 'Hi' }) })
      ).json()) as { id: string }
      return (
        await asGuest(`/api/conversations/${conversation.id}/messages`, {
          method: 'POST',
          ...json({ parts: [{ type: 'text', text: 'Hello' }] }),
        })
      ).status
    }
    const first = await newGuest(browser)
    expect([await sendAs(first), await sendAs(first)]).toEqual([200, 200])
    expect(await sendAs(await newGuest(browser))).toBe(429)
    expect(await sendAs(await newGuest({ 'x-wica-fingerprint': 'browser-2' }))).toBe(200)
    await wica.settle()
  })

  test('has no agent, no settings, and nothing of anyone else', async () => {
    const asGuest = await newGuest()
    const other = await newGuest()
    const thread = (await (
      await asGuest('/api/conversations', { method: 'POST', ...json({ title: 'Mine' }) })
    ).json()) as { id: string }
    const agent = (await (
      await asPerson('/api/agents', { method: 'POST', ...json({ name: 'Private' }) })
    ).json()) as { id: string }
    const statuses = {
      createAgent: (await asGuest('/api/agents', { method: 'POST', ...json({ name: 'X' }) }))
        .status,
      giveAgent: (
        await asGuest(`/api/conversations/${thread.id}/agent`, {
          method: 'PUT',
          ...json({ name: 'X' }),
        })
      ).status,
      settings: (await asGuest('/api/settings/notifications')).status,
      someoneElsesAgent: (await asGuest(`/api/agents/${agent.id}`)).status,
      anotherGuestsThread: (await other(`/api/conversations/${thread.id}`)).status,
      personsIndex: (await asGuest(`/api/streams/${encodeURIComponent(indexStream('local'))}`))
        .status,
      administration: (await asGuest('/api/admin/organizations')).status,
    }
    expect(statuses).toEqual({
      createAgent: 403,
      giveAgent: 403,
      settings: 403,
      someoneElsesAgent: 404,
      anotherGuestsThread: 404,
      personsIndex: 403,
      administration: 403,
    })
  })
})

describe('administration', () => {
  // The one person of a local Wica administers it from their launch (ADR 0040); these tests act
  // as a person who does not until they are named.
  beforeAll(async () => {
    await wica.ports.orgs.forgetInstanceAdmin('local')
  })

  test("the instance's admins create organizations, whose creator becomes owner", async () => {
    expect((await asPerson('/api/admin/organizations')).status).toBe(403)
    await wica.ports.orgs.setInstanceAdmin('local', true)
    const created = await asPerson('/api/admin/organizations', {
      method: 'POST',
      ...json({ id: 'globex', name: 'Globex' }),
    })
    expect(created.status).toBe(201)
    const again = await asPerson('/api/admin/organizations', {
      method: 'POST',
      ...json({ id: 'globex', name: 'Globex' }),
    })
    expect(again.status).toBe(409)
    // A room's address starts with its owner's id, so no organization takes a word of Wica's
    // fixed addresses (ADR 0041).
    for (const id of ['settings', 'api', 'new'])
      expect(
        (
          await asPerson('/api/admin/organizations', {
            method: 'POST',
            ...json({ id, name: 'Clash' }),
          })
        ).status,
      ).toBe(400)
    const shown = (await (await asPerson('/api/admin/organizations/globex')).json()) as {
      members: unknown
    }
    expect(shown.members).toEqual([{ personId: 'local', name: 'Ada', role: 'owner', until: null }])
    expect((await asPerson('/api/admin/instance/admins')).status).toBe(200)
    // The last administrator cannot be taken away, so the test forgets it as an erasure does.
    expect(await wica.ports.orgs.setInstanceAdmin('local', false)).toMatchObject({ ok: false })
    await wica.ports.orgs.forgetInstanceAdmin('local')
  })

  test("an organization's admin manages members and caps, and only owners touch owners", async () => {
    const { orgs } = wica.ports
    await orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: new Date() })
    await orgs.setMember('acme', { personId: 'olga', role: 'owner' })
    await orgs.setMember('acme', { personId: 'local', role: 'admin' })
    await orgs.createOrganization({ id: 'initech', name: 'Initech', createdAt: new Date() })
    const put = (path: string, body: unknown) => asPerson(path, { method: 'PUT', ...json(body) })
    const statuses = {
      addMember: (await put('/api/admin/organizations/acme/members/bob', { role: 'member' }))
        .status,
      makeViewer: (await put('/api/admin/organizations/acme/members/bob', { role: 'viewer' }))
        .status,
      badRole: (await put('/api/admin/organizations/acme/members/bob', { role: 'boss' })).status,
      makeOwner: (await put('/api/admin/organizations/acme/members/bob', { role: 'owner' })).status,
      removeOwner: (
        await asPerson('/api/admin/organizations/acme/members/olga', { method: 'DELETE' })
      ).status,
      orgCap: (
        await put('/api/admin/organizations/acme/cap', { cap: { kind: 'amount', amount: 10 } })
      ).status,
      memberCap: (
        await put('/api/admin/organizations/acme/members/bob/cap', {
          cap: { kind: 'share', share: 0.25 },
        })
      ).status,
      invalidCap: (
        await put('/api/admin/organizations/acme/cap', { cap: { kind: 'share', share: 2 } })
      ).status,
      instanceCap: (await put('/api/admin/instance/cap', { cap: { kind: 'amount', amount: 1 } }))
        .status,
      otherOrganization: (await asPerson('/api/admin/organizations/initech')).status,
    }
    expect(statuses).toEqual({
      addMember: 204,
      makeViewer: 204,
      badRole: 400,
      makeOwner: 403,
      removeOwner: 403,
      orgCap: 204,
      memberCap: 204,
      invalidCap: 422,
      instanceCap: 403,
      otherOrganization: 403,
    })
    const members = await orgs.members('acme')
    expect(members.ok && members.value).toEqual([
      { personId: 'bob', role: 'viewer' },
      { personId: 'local', role: 'admin' },
      { personId: 'olga', role: 'owner' },
    ])
  })

  test('an organization keeps an owner, and a creation stopped half way finishes when sent again', async () => {
    const { orgs } = wica.ports
    await orgs.createOrganization({ id: 'solo', name: 'Solo', createdAt: new Date() })
    await orgs.setMember('solo', { personId: 'local', role: 'owner' })
    const put = (path: string, body: unknown) => asPerson(path, { method: 'PUT', ...json(body) })
    const demote = await put('/api/admin/organizations/solo/members/local', { role: 'admin' })
    const leave = await asPerson('/api/admin/organizations/solo/members/local', {
      method: 'DELETE',
    })
    expect([demote.status, leave.status]).toEqual([409, 409])
    expect(((await leave.json()) as { error: string }).error).toBe('LastOwner')
    expect((await put('/api/admin/organizations/solo/members/zoe', { role: 'owner' })).status).toBe(
      204,
    )
    expect(
      (await put('/api/admin/organizations/solo/members/local', { role: 'admin' })).status,
    ).toBe(204)

    // The organization was written, its owner was not.
    await orgs.createOrganization({ id: 'halfway', name: 'Halfway', createdAt: new Date() })
    await orgs.setInstanceAdmin('local', true)
    const again = await asPerson('/api/admin/organizations', {
      method: 'POST',
      ...json({ id: 'halfway', name: 'Halfway' }),
    })
    const taken = await asPerson('/api/admin/organizations', {
      method: 'POST',
      ...json({ id: 'solo', name: 'Solo' }),
    })
    await orgs.forgetInstanceAdmin('local')
    expect([again.status, taken.status]).toEqual([201, 409])
    const members = await orgs.members('halfway')
    expect(members.ok && members.value).toEqual([{ personId: 'local', role: 'owner' }])
  })

  test('a member leaves on their own, and an admin adds by an address only one account uses', async () => {
    const { orgs, auth } = wica.ports
    await orgs.createOrganization({ id: 'club', name: 'Club', createdAt: new Date() })
    await orgs.setMember('club', { personId: 'zed', role: 'owner' })
    await orgs.setMember('club', { personId: 'local', role: 'member' })
    // A member neither lists the accounts to add nor adds one.
    expect((await asPerson('/api/admin/organizations/club/candidates')).status).toBe(403)
    const leave = () => asPerson('/api/admin/organizations/club/membership', { method: 'DELETE' })
    expect((await leave()).status).toBe(204)
    // Once out, the organization is not theirs to see.
    expect((await leave()).status).toBe(403)

    await orgs.createOrganization({ id: 'guild', name: 'Guild', createdAt: new Date() })
    await orgs.setMember('guild', { personId: 'local', role: 'admin' })
    for (const id of ['twin-1', 'twin-2']) {
      const identity = { provider: 'accounts', subject: id }
      await auth.people.createWithIdentity({ id, name: id, at: new Date() }, identity)
      await auth.people.setEmail(identity, 'twin@example.org')
    }
    const add = (email: string) =>
      asPerson('/api/admin/organizations/guild/members', {
        method: 'POST',
        ...json({ email, role: 'member' }),
      })
    const twins = await add('twin@example.org')
    expect([twins.status, ((await twins.json()) as { error: string }).error]).toEqual([
      409,
      'AmbiguousEmail',
    ])
    // A deactivated account is no longer one to add.
    await auth.people.setDeactivated('twin-2', new Date())
    expect((await add('twin@example.org')).status).toBe(201)
    const candidates = (await (
      await asPerson('/api/admin/organizations/guild/candidates')
    ).json()) as { candidates: { id: string }[] }
    const ids = candidates.candidates.map((c) => c.id)
    expect(ids).not.toContain('twin-1')
    expect(ids).not.toContain('twin-2')
    expect(ids).not.toContain('local')
  })

  test("an API key for agents administers nothing, even its person's organization", async () => {
    await wica.ports.orgs.createOrganization({ id: 'keyed', name: 'Keyed', createdAt: new Date() })
    await wica.ports.orgs.setMember('keyed', { personId: 'local', role: 'owner' })
    const key = await asPerson('/auth/api-keys', {
      method: 'POST',
      ...json({ name: 'script', rights: ['agents'] }),
    })
    const { token } = (await key.json()) as { token: string }
    const asKey = (path: string, init: RequestInit = {}) =>
      call(path, { authorization: `Bearer ${token}` }, init)
    expect((await asKey('/api/agents')).status).toBe(200)
    expect(
      (
        await asKey('/api/admin/organizations/keyed/members/bob', {
          method: 'PUT',
          ...json({ role: 'member' }),
        })
      ).status,
    ).toBe(403)
  })
})

describe("a person's own spending", () => {
  test('is theirs to read, for their own work or an organization they belong to', async () => {
    const { orgs } = wica.ports
    await orgs.createOrganization({ id: 'globex', name: 'Globex', createdAt: new Date() })
    await orgs.setMember('globex', { personId: 'local', role: 'member' })
    await orgs.createOrganization({ id: 'umbrella', name: 'Umbrella', createdAt: new Date() })
    const own = await asPerson('/api/me/spending')
    expect(own.status).toBe(200)
    const view = (await own.json()) as { since: string; spent: number; limit: number | null }
    expect(view.spent).toBe(0)
    expect(view.limit).toBeNull()
    expect(new Date(view.since).getUTCDate()).toBe(1)
    expect((await asPerson('/api/me/spending?organization=globex')).status).toBe(200)
    // Not an organization the person is in.
    expect((await asPerson('/api/me/spending?organization=umbrella')).status).toBe(404)
    // A guest has no spending of a person.
    const guest = await newGuest()
    expect((await guest('/api/me/spending')).status).toBe(403)
    expect((await fetch(`${wica.url}/api/me/spending`)).status).toBe(401)
  })
})
