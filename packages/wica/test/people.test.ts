// Wica as Cloudflare composes it: a front on Wica's database forwards the agent endpoints to
// each person's agents, here on a second SQLite database in place of their Durable Object.

import { afterEach, expect, test } from 'bun:test'
import { scriptedModel } from '@workers-intelligence-commons/testing'
import { personOfToken, personToken } from '../src/people.ts'
import { cloudflareFront, personAgents } from '../src/platform/cloudflare.ts'
import { databases } from './storage.ts'

const mode = { kind: 'single-person', launchToken: 'launch', name: 'Ada' } as const
const closing: (() => Promise<void>)[] = []
afterEach(async () => {
  for (const close of closing.splice(0)) await close()
})

async function cloudflareLikeWica() {
  const wicaDb = await databases.sqlite()
  closing.push(wicaDb.close)
  const pending: Promise<unknown>[] = []
  const alarms: (Date | null)[] = []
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
      personId,
      auth: mode,
      model: { id: 'scripted', port: scriptedModel(() => [{ type: 'text', text: 'Noted.' }]) },
      dailyWakes: 10,
      prices: { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 },
      now: () => new Date(),
      background: (work) => void pending.push(work),
      setAlarm: async (at) => void alarms.push(at),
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
  return { front, cookie, forwarded, alarms, settle: () => Promise.all(pending) }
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

test('a person who signs in is told their guest conversations stay apart, and the guest keeps them', async () => {
  const wica = await cloudflareLikeWica()
  const guest = (await (await wica.front.request('/auth/guests', { method: 'POST' })).json()) as {
    id: string
    secret: string
  }
  const key = `${guest.id}.${guest.secret}`
  const asGuest = { 'x-wica-guest': key, 'content-type': 'application/json' }
  const started = await wica.front.request('/api/conversations', {
    method: 'POST',
    headers: asGuest,
    body: JSON.stringify({ title: 'Asked as a guest' }),
  })
  expect(started.status).toBe(201)
  const taken = await wica.front.request('/api/me/guest-conversations', {
    method: 'POST',
    headers: { cookie: wica.cookie, 'x-wica-guest': key },
  })
  expect(taken.status).toBe(404)
  expect(((await taken.json()) as { error: string }).error).toBe('NotOffered')
  const kept = await wica.front.request('/api/conversations', { headers: asGuest })
  expect(kept.status).toBe(200)
  expect(JSON.stringify(await kept.json())).toContain('Asked as a guest')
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
