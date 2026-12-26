// Wica as Cloudflare composes it: a front on Wica's database forwards the agent endpoints to
// each person's agents, here on a second SQLite database in place of their Durable Object.

import { afterEach, expect, test } from 'bun:test'
import { scriptedModel } from '@workers-intelligence-commons/testing'
import { personOfToken, personToken } from '../src/people.ts'
import {
  cloudflareFront,
  TIDY_FILES_PATH,
  tidyFilesOnCloudflare,
  forgetIdleGuestsOnCloudflare,
  HAND_OVER_PATH,
  personAgents,
} from '../src/platform/cloudflare.ts'
import { createFiles } from '../src/files/files.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { databases } from './storage.ts'
import { memoryFiles } from './fixtures/memory-files.ts'
import { accountIn } from './fixtures/unzip.ts'

const mode = { kind: 'single-person', launchToken: 'launch', name: 'Ada' } as const
const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

async function cloudflareLikeWica() {
  // The people's objects and the Worker share the bucket.
  const store = memoryFiles()
  const wicaDb = await databases.sqlite()
  closing.push(wicaDb.close)
  const pending: Promise<unknown>[] = []
  let ahead = 0
  const alarms: (Date | null)[] = []
  /** The last alarm each object set. */
  const lastAlarm = new Map<string, Date | null>()
  const forwarded: string[] = []
  const objects = new Map<string, ReturnType<typeof personAgents>>()
  // Each person's and each guest's agents live in their own database, as in their own object.
  const objectOf = async (personId: string) => {
    const found = objects.get(personId)
    if (found) return found
    const objectDb = await databases.sqlite()
    closing.push(objectDb.close)
    const made = personAgents({
      wicaDb: wicaDb.db,
      agentsDb: objectDb.db,
      files: store,
      personId,
      auth: mode,
      model: { id: 'scripted', port: scriptedModel(() => [{ type: 'text', text: 'Noted.' }]) },
      dailyWakes: 10,
      prices: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 },
      now: () => new Date(Date.now() + ahead),
      background: (work) => void pending.push(work),
      setAlarm: async (at) => {
        alarms.push(at)
        lastAlarm.set(personId, at)
      },
      forward: async (otherId, request) => (await objectOf(otherId)).fetch(request),
    })
    objects.set(personId, made)
    return made
  }
  const front = cloudflareFront({
    db: wicaDb.db,
    auth: { mode },
    now: () => new Date(),
    forward: async (personId, request) => {
      forwarded.push(personId)
      return (await objectOf(personId)).fetch(request)
    },
  })
  const launched = await front.request('/auth/launch?token=launch')
  const cookie = launched.headers.getSetCookie()[0]?.split(';')[0] ?? ''
  /** What the object of `ownerId` would hand over: its conversations without agent. */
  const heldBy = async (ownerId: string) => {
    const answer = await (
      await objectOf(ownerId)
    ).fetch(new Request(`https://wica.invalid${HAND_OVER_PATH}`, { method: 'POST' }))
    return ((await answer.json()) as { conversations: { conversation: { title: string } }[] })
      .conversations
  }
  return {
    front,
    db: wicaDb.db,
    store,
    /** Moves the clock of the people's objects. */
    later: (ms: number) => void (ahead += ms),
    cookie,
    forwarded,
    alarms,
    lastAlarm,
    heldBy,
    forward: async (personId: string, request: Request) =>
      (await objectOf(personId)).fetch(request),
    settle: () => Promise.all(pending),
  }
}

test('a webhook token names its person, and no other text does', () => {
  expect(personOfToken(personToken('person/é.1', 'secret'))).toBe('person/é.1')
  expect(personOfToken('secret')).toBeNull()
  expect(personOfToken('.secret')).toBeNull()
})

test("forwards the API and the webhooks to the person's agents", async () => {
  const wica = await cloudflareLikeWica()
  const headers = { cookie: wica.cookie, 'content-type': 'application/json' }
  const created = await wica.front.request('/api/agents', {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: 'Paperwork' }),
  })
  expect(created.status).toBe(201)
  const agent = (await created.json()) as { id: string }
  const listed = (await (await wica.front.request('/api/agents', { headers })).json()) as {
    agents: { name: string }[]
  }
  expect(listed.agents.map((a) => a.name)).toEqual(['Paperwork'])

  const hook = (await (
    await wica.front.request(`/api/agents/${agent.id}/webhook`, { method: 'POST', headers })
  ).json()) as { token: string }
  const woken = await wica.front.request(`/agents/hooks/${hook.token}`, {
    method: 'POST',
    body: 'a parcel arrived',
  })
  expect(woken.status).toBe(202)
  expect(new Set(wica.forwarded)).toEqual(new Set(['local']))
  await wica.settle()
  expect(wica.alarms.length).toBeGreaterThan(0)
})

/** A guest of `wica` with one conversation and one message in it. */
async function guestWithConversation(wica: Awaited<ReturnType<typeof cloudflareLikeWica>>) {
  const guest = (await (await wica.front.request('/auth/guests', { method: 'POST' })).json()) as {
    id: string
    secret: string
  }
  const key = `${guest.id}.${guest.secret}`
  const headers = { 'x-wica-guest': key, 'content-type': 'application/json' }
  const started = await wica.front.request('/api/conversations', {
    method: 'POST',
    headers,
    body: JSON.stringify({ title: 'Asked as a guest' }),
  })
  expect(started.status).toBe(201)
  const { id } = (await started.json()) as { id: string }
  const sent = await wica.front.request(`/api/conversations/${id}/messages`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ parts: [{ type: 'text', text: 'Where is my parcel?' }] }),
  })
  expect(sent.status).toBeLessThan(300)
  await wica.settle()
  return { key, headers, conversationId: id, ownerId: `guest:${guest.id}` }
}

test("a guest who signs in brings their conversations from the guest's object into the person's", async () => {
  const wica = await cloudflareLikeWica()
  const guest = await guestWithConversation(wica)
  const take = () =>
    wica.front.request('/api/me/guest-conversations', {
      method: 'POST',
      headers: { cookie: wica.cookie, 'x-wica-guest': guest.key },
    })
  const taken = await take()
  expect(taken.status).toBe(200)
  expect(await taken.json()).toEqual({ conversations: 1 })

  const asPerson = { cookie: wica.cookie }
  const listed = await wica.front.request('/api/conversations', { headers: asPerson })
  expect(JSON.stringify(await listed.json())).toContain('Asked as a guest')
  const exported = await wica.front.request('/api/me/export', { headers: asPerson })
  expect(exported.status).toBe(200)
  const journal = JSON.stringify(await accountIn(exported))
  expect(journal).toContain('Where is my parcel?')
  expect(journal).toContain('Noted.')
  // The guest's object holds nothing more, and the key is gone with it.
  expect(await wica.heldBy(guest.ownerId)).toEqual([])
  expect((await wica.front.request('/api/conversations', { headers: guest.headers })).status).toBe(
    401,
  )
  expect((await take()).status).toBe(403)
})

/** Keeps a file of `ownerId` with a conversation, as a call that returned it does. */
async function keepFile(
  wica: Awaited<ReturnType<typeof cloudflareLikeWica>>,
  ownerId: string,
  conversationId: string,
  origin: 'call' | 'person',
) {
  const records = sqlitePorts(wica.db).files
  const files = createFiles({ ...wica.store, records, now: () => new Date() })
  const kept = await files.add(
    { person: ownerId, conversationId, origin, name: 'a.txt', mediaType: 'text/plain', size: 5 },
    new Blob(['hello']).stream(),
  )
  if (!kept.ok) throw new Error('the file was not kept')
  return kept.value.id
}

test("a guest's files follow their conversations to the person, and stay when the guest is erased", async () => {
  const wica = await cloudflareLikeWica()
  const guest = await guestWithConversation(wica)
  const id = await keepFile(wica, guest.ownerId, guest.conversationId, 'person')
  expect((await wica.front.request(`/api/files/${id}`, { headers: guest.headers })).status).toBe(
    200,
  )
  const asPerson = { cookie: wica.cookie }
  expect((await wica.front.request(`/api/files/${id}`, { headers: asPerson })).status).toBe(404)
  const taken = await wica.front.request('/api/me/guest-conversations', {
    method: 'POST',
    headers: { ...asPerson, 'x-wica-guest': guest.key },
  })
  expect(taken.status).toBe(200)
  const read = await wica.front.request(`/api/files/${id}`, { headers: asPerson })
  expect(await read.text()).toBe('hello')
  expect([...wica.store.held.keys()]).toEqual([id])
})

test("the cron settles the files in each person's object, which alone reads what names them", async () => {
  const wica = await cloudflareLikeWica()
  const guest = await guestWithConversation(wica)
  const brought = await keepFile(wica, guest.ownerId, guest.conversationId, 'person')
  await keepFile(wica, guest.ownerId, guest.conversationId, 'call')
  await keepFile(wica, guest.ownerId, 'erased', 'person')
  wica.later(2 * 86_400_000)
  const tidied = await tidyFilesOnCloudflare({
    db: wica.db,
    files: wica.store,
    forward: wica.forward,
    now: () => new Date(Date.now() + 2 * 86_400_000),
  })
  expect(tidied.ok).toBe(true)
  expect([...wica.store.held.keys()]).toEqual([brought])
})

test("the front forwards none of the paths between the people's objects", async () => {
  const wica = await cloudflareLikeWica()
  for (const path of [HAND_OVER_PATH, TIDY_FILES_PATH, '/.wica/erase-owner']) {
    const answer = await wica.front.request(path, {
      method: 'POST',
      headers: { cookie: wica.cookie },
    })
    expect(answer.status).toBe(404)
  }
  expect(wica.forwarded).toEqual([])
})

test("the cron forgets a guest idle for 30 days, emptying the guest's object and its alarm", async () => {
  const wica = await cloudflareLikeWica()
  const guest = await guestWithConversation(wica)
  const forget = (days: number) =>
    forgetIdleGuestsOnCloudflare({
      db: wica.db,
      forward: wica.forward,
      now: () => new Date(Date.now() + days * 86_400_000),
    })
  const kept = await forget(29)
  expect(kept.ok && kept.value).toBe(0)
  expect((await wica.heldBy(guest.ownerId)).map((h) => h.conversation.title)).toEqual([
    'Asked as a guest',
  ])
  const forgotten = await forget(31)
  expect(forgotten.ok && forgotten.value).toBe(1)
  expect(await wica.heldBy(guest.ownerId)).toEqual([])
  expect(wica.lastAlarm.get(guest.ownerId)).toBeNull()
  expect((await wica.front.request('/api/conversations', { headers: guest.headers })).status).toBe(
    401,
  )
})

test('answers itself a request that names no person', async () => {
  const wica = await cloudflareLikeWica()
  expect(await (await wica.front.request('/api/agents')).json()).toEqual({
    error: 'Unauthenticated',
  })
  const mcp = await wica.front.request('/mcp', { method: 'POST' })
  expect(mcp.status).toBe(401)
  expect(mcp.headers.get('www-authenticate')).toContain('resource_metadata=')
  expect((await wica.front.request('/agents/hooks/unknown', { method: 'POST' })).status).toBe(404)
  // A token may name anyone: a person Wica does not know is not reached.
  const madeUp = await wica.front.request(`/agents/hooks/${personToken('nobody', 'x')}`, {
    method: 'POST',
  })
  expect(madeUp.status).toBe(404)
  expect(wica.forwarded).toEqual([])
})

test("a failed tick sets the person's alarm again a minute later", async () => {
  const wicaDb = await databases.sqlite()
  const objectDb = await databases.sqlite()
  closing.push(wicaDb.close)
  const at = new Date('2026-03-02T09:00:00Z')
  const alarms: (Date | null)[] = []
  const object = personAgents({
    wicaDb: wicaDb.db,
    agentsDb: objectDb.db,
    files: memoryFiles(),
    personId: 'local',
    auth: mode,
    model: { id: 'scripted', port: scriptedModel(() => [{ type: 'text', text: 'Noted.' }]) },
    dailyWakes: 10,
    prices: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 },
    now: () => at,
    background: () => {},
    setAlarm: async (next) => void alarms.push(next),
  })
  // The object's storage becomes unavailable, so its tick fails.
  await objectDb.close()
  await object.alarm()
  expect(alarms).toEqual([new Date('2026-03-02T09:01:00Z')])
})
