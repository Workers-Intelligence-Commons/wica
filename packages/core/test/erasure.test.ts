// Deleting through the API (ADR 0027): the trash of conversations, with its restore and erasure,
// the export of everything a person holds without a secret, the deletion of the account within 5
// minutes of a sign-in, and the guests forgotten after 30 idle days (ADR 0029).

import { afterEach, expect, test } from 'bun:test'
import { reply } from '@workers-intelligence-commons/testing'
import { createWicaClient, type WicaClient } from '@workers-intelligence-commons/wica-client'
import { forgetIdleGuests } from '../src/account/erasure.ts'
import type { Email } from '../src/email/port.ts'
import { type RunningWica, startSinglePersonWica } from './fixtures/wica.ts'
import { recordingOpenAi } from './models/fake-net.ts'
import { accountIn } from './fixtures/unzip.ts'

const MINUTE = 60_000
const DAY = 86_400_000
const faux = recordingOpenAi()

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const tag = (result: { ok: true } | { ok: false; failure: { _tag: string } }) =>
  result.ok ? 'ok' : result.failure._tag

let running: RunningWica | null = null
afterEach(async () => {
  await running?.settle()
  await running?.stop()
  running = null
})

/** A single-person Wica on a clock the test moves, and a client signed in as Ada. */
async function start(extras: { outbox?: Email[]; machines?: boolean } = {}) {
  let time = Date.UTC(2026, 11, 8, 10)
  const wica = await startSinglePersonWica(() => reply('Noted.'), {
    secrets: true,
    models: { fetch: faux.fetch },
    now: () => new Date(time),
    ...extras,
  })
  running = wica
  let cookie = await wica.launch()
  const client: WicaClient = createWicaClient({
    url: wica.url,
    fetch: (request) => {
      request.headers.set('cookie', cookie)
      return fetch(request)
    },
  })
  return {
    wica,
    client,
    advance: (ms: number) => {
      time += ms
    },
    signInAgain: async () => {
      cookie = await wica.launch()
    },
  }
}

test('a conversation in the trash takes no message, comes back as it was, or is erased', async () => {
  const { wica, client } = await start()
  const diary = value(await client.createAgent({ name: 'Diary' }))
  value(await client.send(diary.id, { parts: [{ type: 'text', text: 'Dear diary' }] }))
  await wica.settle()
  const other = value(await client.createAgent({ name: 'Other' }))

  expect(tag(await client.erase(diary.id))).toBe('NotInTrash')
  expect(value(await client.trash(diary.id)).deletedAt).not.toBeNull()
  expect(value(await client.listAgents()).agents.map((a) => a.id)).toEqual([other.id])
  expect(value(await client.trashed()).conversations.map((c) => c.id)).toEqual([diary.id])
  expect(tag(await client.send(diary.id, { parts: [{ type: 'text', text: 'Hello?' }] }))).toBe(
    'InTrash',
  )

  expect(value(await client.restore(diary.id)).deletedAt).toBeNull()
  expect(value(await client.trashed()).conversations).toEqual([])
  value(await client.send(diary.id, { parts: [{ type: 'text', text: 'Back' }] }))
  await wica.settle()

  value(await client.trash(diary.id))
  value(await client.erase(diary.id))
  expect(value(await client.trashed()).conversations).toEqual([])
  expect(tag(await client.agent(diary.id))).toBe('UnknownConversation')
  expect(tag(await client.restore(diary.id))).toBe('UnknownConversation')
})

test('the export holds the trash, and no secret, key or proof of an address', async () => {
  const outbox: Email[] = []
  const { wica, client } = await start({ outbox })
  const diary = value(await client.createAgent({ name: 'Diary' }))
  value(await client.send(diary.id, { parts: [{ type: 'text', text: 'Dear diary' }] }))
  await wica.settle()
  value(await client.trash(diary.id))
  value(await client.connectModelKey('openai', { key: 'sk-very-secret' }))
  const key = value(await client.createApiKey({ name: 'script', rights: ['agents'] }))
  value(
    await client.setNotificationSettings({
      targets: [{ channel: 'email', address: 'ada@example.org', minimum: 'low' }],
      quietHours: null,
    }),
  )

  const file = await accountIn(value(await client.exportData()))
  const text = JSON.stringify(file)
  expect(text).toContain('Dear diary')
  expect(file['conversations']).toEqual([
    expect.objectContaining({ id: diary.id, deletedAt: expect.any(String) }),
  ])
  expect(text).toContain('ada@example.org')
  expect(text).not.toContain('sk-very-secret')
  expect(text).not.toContain(key.token)
  expect(text).not.toContain('tokenHash')
  expect(text).not.toContain('Hash')
})

test('the account is deleted only within 5 minutes of a sign-in, with all it owns', async () => {
  const { wica, client, advance, signInAgain } = await start()
  const diary = value(await client.createAgent({ name: 'Diary' }))
  value(await client.send(diary.id, { parts: [{ type: 'text', text: 'Dear diary' }] }))
  await wica.settle()
  value(await client.connectModelKey('openai', { key: 'sk-very-secret' }))
  value(
    await client.addSkill({ name: 'diary', description: 'Keep a diary.', body: 'Write daily.' }),
  )
  value(await client.createApiKey({ name: 'script', rights: ['agents'] }))
  const at = new Date()
  value(await wica.ports.orgs.createOrganization({ id: 'acme', name: 'Acme', createdAt: at }))
  // Bob administers Wica too, so Ada may leave it.
  await wica.ports.auth.people.create({ id: 'bob', name: 'Bob', at })
  value(await wica.ports.orgs.setInstanceAdmin('bob', true))
  value(await wica.ports.orgs.setMember('acme', { personId: 'local', role: 'owner' }))

  advance(5 * MINUTE + 1)
  expect(tag(await client.deleteAccount())).toBe('SignInAgain')
  await signInAgain()
  // Acme would be left without an owner: nothing is erased.
  expect(tag(await client.deleteAccount())).toBe('LastOwner')
  expect(value(await client.listAgents()).agents).toHaveLength(1)
  value(await wica.ports.orgs.setMember('acme', { personId: 'bob', role: 'owner' }))

  value(await client.deleteAccount())
  const { ports } = wica
  expect(value(await ports.auth.people.get('local'))).toBeNull()
  expect(value(await ports.auth.apiKeys.list('local'))).toEqual([])
  expect(value(await ports.skills.ownedBy('local'))).toEqual([])
  expect(value(await ports.secrets.list({ kind: 'person', personId: 'local' }))).toEqual([])
  expect(value(await wica.runtime.agents.everything('local'))).toEqual([])
  expect(value(await ports.orgs.members('acme')).map((m) => m.personId)).toEqual(['bob'])
  // The session went with the person.
  expect(tag(await client.me())).toBe('Unauthenticated')
})

test("deleting the account ends its machines' connections and forgets their pairings", async () => {
  const { wica, client } = await start({ machines: true })
  const { machines } = wica.ports
  const at = new Date()
  const pairing = {
    id: 'p1',
    code: 'CODE-0001',
    secretHash: 'hash',
    name: 'laptop',
    suite: 'suite',
    publicKey: 'key',
    description: null,
    callback: null,
    createdAt: at,
    expiresAt: new Date(at.getTime() + 10 * MINUTE),
    machineId: null,
  }
  value(await machines.createPairing(pairing))
  value(
    await machines.approvePairing({ code: 'CODE-0001', owner: 'local', machineId: 'm1', now: at }),
  )
  // The laptop's open connection, as its socket would hand it over.
  let closed = false
  wica.machineLinks?.attach({
    machineId: 'm1',
    owner: 'local',
    call: () => Promise.reject(new Error('not called')),
    // These tests forward nothing through the machine.
    forward: async () =>
      ({ ok: false, failure: { _tag: 'Failed', message: 'no forwarding here' } }) as const,
    pushLocalServers: () => undefined,
    close: () => {
      closed = true
    },
  })
  value(await client.deleteAccount())
  expect(value(await machines.machine('m1'))).toBeNull()
  expect(value(await machines.pairing('p1'))).toBeNull()
  expect(closed).toBe(true)
})

test('a guest is forgotten with its conversations after 30 days without a message', async () => {
  const { wica } = await start()
  const guest = (await (await fetch(`${wica.url}/auth/guests`, { method: 'POST' })).json()) as {
    id: string
    secret: string
  }
  const asGuest = (path: string, init: RequestInit = {}) =>
    fetch(`${wica.url}${path}`, {
      ...init,
      headers: {
        'x-wica-guest': `${guest.id}.${guest.secret}`,
        'content-type': 'application/json',
      },
    })
  const { principal } = (await (await asGuest('/auth/session')).json()) as {
    principal: { personId: string }
  }
  const started = await asGuest('/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ title: 'Asked as a guest' }),
  })
  expect(started.status).toBe(201)
  const forget = (days: number) =>
    forgetIdleGuests({
      guests: wica.ports.auth.guests,
      people: wica.ports.auth.people,
      eraseConversations: (ownerId) => wica.runtime.agents.eraseOwner(ownerId),
      now: () => new Date(Date.UTC(2026, 11, 8, 10) + days * DAY),
    })

  expect(value(await forget(29))).toBe(0)
  expect((await asGuest('/api/conversations')).status).toBe(200)
  expect(value(await forget(31))).toBe(1)
  expect((await asGuest('/api/conversations')).status).toBe(401)
  expect(value(await wica.runtime.agents.everything(principal.personId))).toEqual([])
})
