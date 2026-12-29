// Guests and administration through the API, with Wica's real authorization (ADR 0016, 0020).

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import { guestThrough, linkTo } from './fixtures/guests.ts'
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

/** A guest whom a link brought to a new Wicamarade of the person, with what it may do there. */
async function newGuest(level: 'see' | 'use' = 'use') {
  const made = await asPerson('/api/agents', {
    method: 'POST',
    ...json({ name: crypto.randomUUID() }),
  })
  const room = ((await made.json()) as { id: string }).id
  const { token } = await linkTo(wica.ports, room, 'local', { level })
  const guest = await guestThrough(fetch, wica.url, token)
  const asGuest = (path: string, init: RequestInit = {}) =>
    call(path, { cookie: guest, origin: wica.url }, init)
  const send = async (text: string) =>
    asGuest(`/api/conversations/${room}/messages`, {
      method: 'POST',
      ...json({ parts: [{ type: 'text', text }] }),
    })
  return { asGuest, room, send }
}

beforeAll(async () => {
  wica = await startSinglePersonWica(() => reply('Hello.'), {
    guestDailyMessages: 2,
    secrets: true,
  })
  cookie = await wica.launch()
  for (const id of ['bob', 'olga', 'zoe'])
    await wica.ports.auth.people.create({ id, name: id, at: new Date() })
})

afterAll(async () => {
  await wica.settle()
  await wica.stop()
})

describe('a guest', () => {
  test('talks to the Wicamarade a link opened, up to their daily count', async () => {
    const { asGuest, room, send } = await newGuest()
    expect((await send('One')).status).toBe(200)
    expect((await send('Two')).status).toBe(200)
    const third = await send('Three')
    expect(third.status).toBe(429)
    expect(((await third.json()) as { error: string }).error).toBe('DailyLimitReached')
    expect(
      (await asGuest(`/api/streams/${encodeURIComponent(`conversation:${room}`)}`)).status,
    ).toBe(200)
    await wica.settle()
  })

  test('only reads where the link only lets them read', async () => {
    const { asGuest, room, send } = await newGuest('see')
    expect((await asGuest(`/api/conversations/${room}/messages`)).status).toBe(200)
    expect((await send('Hello')).status).toBe(403)
  })

  test("a guest's message forgets the counts of the days before", async () => {
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    const { guests } = wica.ports.auth
    expect(await guests.count(['earlier'], yesterday, 1)).toEqual({ ok: true, value: true })
    expect(await guests.count(['earlier'], yesterday, 1)).toEqual({ ok: true, value: false })
    const { send } = await newGuest()
    expect((await send('Hello')).status).toBe(200)
    expect(await guests.count(['earlier'], yesterday, 1)).toEqual({ ok: true, value: true })
    await wica.settle()
  })

  test('starts nothing, has no settings, and sees nothing else of anyone', async () => {
    const { asGuest, room } = await newGuest()
    const other = await newGuest()
    const post = (body: unknown) => ({ method: 'POST', ...json(body) })
    const statuses = {
      createAgent: (await asGuest('/api/agents', post({ name: 'X' }))).status,
      startConversation: (await asGuest('/api/conversations', post({ title: 'X' }))).status,
      changeIt: (await asGuest(`/api/agents/${room}`, { method: 'PATCH', ...json({ name: 'X' }) }))
        .status,
      shareIt: (await asGuest(`/api/access/agent/${room}`)).status,
      linkIt: (await asGuest(`/api/access/agent/${room}/links`, post({ level: 'use' }))).status,
      findSomeone: (await asGuest('/api/people/ada')).status,
      askSomeone: (await asGuest('/api/contacts/ada', { method: 'PUT', ...json({}) })).status,
      contacts: (await asGuest('/api/contacts')).status,
      settings: (await asGuest('/api/settings/notifications')).status,
      keepOnShelf: (
        await asGuest(`/api/conversations/${room}/shelf`, post({ name: 'x', text: 'y' }))
      ).status,
      anotherRoom: (await asGuest(`/api/agents/${other.room}`)).status,
      personsIndex: (await asGuest(`/api/streams/${encodeURIComponent(indexStream('local'))}`))
        .status,
      administration: (await asGuest('/api/admin/organizations')).status,
    }
    expect(statuses).toEqual({
      createAgent: 403,
      startConversation: 403,
      changeIt: 403,
      shareIt: 403,
      linkIt: 403,
      findSomeone: 403,
      askSomeone: 403,
      contacts: 403,
      settings: 403,
      keepOnShelf: 403,
      anotherRoom: 404,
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
    for (const id of ['added', 'gone'])
      await auth.people.create({ id, name: id, email: `${id}@example.org`, at: new Date() })
    const add = (email: string) =>
      asPerson('/api/admin/organizations/guild/members', {
        method: 'POST',
        ...json({ email, role: 'member' }),
      })
    // A deactivated account is not one to add.
    await auth.people.setDeactivated('gone', { at: new Date(), by: 'sso' })
    expect((await add('gone@example.org')).status).toBe(404)
    expect((await add('Added@example.org')).status).toBe(201)
    const candidates = (await (
      await asPerson('/api/admin/organizations/guild/candidates')
    ).json()) as { candidates: { id: string }[] }
    const ids = candidates.candidates.map((c) => c.id)
    expect(ids).not.toContain('added')
    expect(ids).not.toContain('gone')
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
    const view = (await own.json()) as {
      since: string
      spent: number
      keys: unknown[]
      limits: unknown[]
    }
    expect(view.spent).toBe(0)
    expect(view.limits).toEqual([])
    expect(new Date(view.since).getUTCDate()).toBe(1)
    expect((await asPerson('/api/me/spending?organization=globex')).status).toBe(200)
    // Not an organization the person is in.
    expect((await asPerson('/api/me/spending?organization=umbrella')).status).toBe(404)
    // A guest has no spending of a person.
    const { asGuest } = await newGuest()
    expect((await asGuest('/api/me/spending')).status).toBe(403)
    expect((await fetch(`${wica.url}/api/me/spending`)).status).toBe(401)
  })
})
