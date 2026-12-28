// A member who becomes a viewer of an organization no longer writes in the agents they made for it,
// and the timers of those agents stop; they write again, and the timers go on, when the person is
// a member again (ADR 0040, 0007). Through the real services and routes, with each way in: the
// interface, an API key and another agent.

import { afterEach, expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { callerOfAgent } from '../../src/services.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { yolo } from '../yolo.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

let t: Whole
afterEach(() => t.close())

const bob = asPerson('bob')
const json = { 'content-type': 'application/json' }

/** What Ada, who owns Acme, does by its administration routes. */
async function setRole(role: 'viewer' | 'member') {
  const ada = await signedIn(t.ports.auth, 'ada')
  const answer = await t.wica.app.request('/api/admin/organizations/acme/members/bob', {
    method: 'PUT',
    headers: { ...ada, ...json },
    body: JSON.stringify({ role }),
  })
  expect(answer.status).toBe(204)
}

/** The ways Bob reaches Wica: its interface, a key of his, and another agent of his. */
async function ways(other: string) {
  const cookie = await signedIn(t.ports.auth, 'bob')
  const key = (await t.wica.services.byPerson(bob, 'create_api_key', {
    name: 'Script',
    unasked: 'allow',
  })) as { token: string }
  const found = await t.wica.agents.find(other)
  if (!found.ok || found.value === null) throw new Error('no agent')
  const agent = found.value
  const call = (path: string, headers: Record<string, string>, method: string, body: object) =>
    t.wica.app.request(`/api${path}`, {
      method,
      headers: { ...headers, ...json },
      body: JSON.stringify(body),
    })
  return {
    page: (path: string, method = 'GET', body: object = {}) => call(path, cookie, method, body),
    key: (path: string, method = 'GET', body: object = {}) =>
      call(path, { authorization: `Bearer ${key.token}` }, method, body),
    agent: async (name: string, input: object) =>
      t.wica.services.call(
        callerOfAgent(agent, `call-${name}`, async () => 'owner'),
        name,
        input,
      ),
  }
}

/** How many times each timer of the agent fired, read in its conversation. */
async function fired(agent: string) {
  const read = (await t.wica.services.byPerson(bob, 'read_messages', { conversation: agent })) as {
    items: { kind: string; text: string }[]
  }
  const counts: Record<string, number> = {}
  for (const { kind, text } of read.items) {
    const id = kind === 'context' ? /^Timer (\S+) fired/u.exec(text)?.[1] : undefined
    if (id !== undefined) counts[id] = (counts[id] ?? 0) + 1
  }
  return counts
}

const tick = async () => {
  await t.wica.agents.tick()
  await t.settle()
}

test('a member who becomes a viewer reads what they made for the organization, and writes in it again as a member', async () => {
  t = await whole()
  const made = (await t.wica.services.byPerson(bob, 'create_agent', {
    name: 'Ops',
    organizationId: 'acme',
  })) as { id: string }
  const own = (await t.wica.services.byPerson(bob, 'create_agent', { name: 'Notes' })) as {
    id: string
  }
  const helper = (await t.wica.services.byPerson(bob, 'create_agent', {
    name: 'Helper',
    organizationId: 'acme',
  })) as { id: string }
  // Nothing asks an agent or a key about these, so only the authorization can refuse.
  const actions = [
    'send_to_conversation',
    'change_agent',
    'set_agent_timer',
    'cancel_agent_timer',
    'restore_agent_timer',
    'postpone_agent_timer',
  ]
  await yolo(t.ports, 'bob', ...actions)
  const way = await ways(helper.id)
  const keys = await t.ports.auth.apiKeys.list('bob')
  for (const { id } of keys.ok ? keys.value : [])
    for (const action of actions)
      await t.ports.permissions.set(
        { kind: 'program', personId: 'bob', program: { kind: 'key', id } },
        { action },
        'yolo',
      )
  const hours = { everyMinutes: 60, inMinutes: 60 }
  const timers = async (agent: string) =>
    (
      (await t.wica.services.byPerson(bob, 'list_agent_timers', { agent })) as {
        timers: { id: string; note: string; nextAt: string }[]
      }
    ).timers
  for (const agent of [made.id, own.id]) {
    await t.wica.services.byPerson(bob, 'set_agent_timer', { agent, note: 'hourly', ...hours })
    await t.wica.services.byPerson(bob, 'set_agent_timer', { agent, note: 'later', inMinutes: 90 })
  }
  const [hourly, later] = (await timers(made.id)).toSorted((a, b) => a.note.localeCompare(b.note))
  // One they cancelled while they still could.
  const gone = (await t.wica.services.byPerson(bob, 'set_agent_timer', {
    agent: made.id,
    note: 'gone',
    inMinutes: 60,
  })) as { id: string }
  await t.wica.services.byPerson(bob, 'cancel_agent_timer', { agent: made.id, timer: gone.id })
  const ownIds = (await timers(own.id)).map((it) => it.id).toSorted()

  // As a member, every way in writes.
  expect((await way.page(`/agents/${made.id}`, 'PATCH', { name: 'Ops team' })).status).toBe(200)
  expect(
    (await way.key(`/conversations/${made.id}/messages`, 'POST', { text: 'Hello' })).status,
  ).toBe(200)
  expect(await way.agent('change_agent', { agent: made.id, name: 'Ops' })).toMatchObject({
    type: 'done',
  })

  await setRole('viewer')

  // A viewer reads what they made.
  for (const path of [`/agents/${made.id}`, `/conversations/${made.id}/messages`]) {
    expect((await way.page(path)).status).toBe(200)
    expect((await way.key(path)).status).toBe(200)
  }
  expect(await t.wica.services.byPerson(bob, 'read_agent', { agent: made.id })).not.toHaveProperty(
    'error',
  )
  // And writes nowhere in it: not by the interface, not by a key, not by another agent.
  const writes: [string, string, object][] = [
    ['PATCH', `/agents/${made.id}`, { name: 'Renamed' }],
    ['POST', `/conversations/${made.id}/messages`, { text: 'Hello again' }],
    ['POST', `/agents/${made.id}/timers`, { note: 'new', inMinutes: 5 }],
    [
      'PATCH',
      `/agents/${made.id}/timers/${later?.id}`,
      { from: later?.nextAt, at: '2126-01-01T00:00:00Z' },
    ],
    ['DELETE', `/agents/${made.id}/timers/${later?.id}`, {}],
    ['POST', `/agents/${made.id}/timers/${gone?.id}/restore`, {}],
    // Its notes replace its memory (ADR 0058).
    ['PUT', '/notes/note', { path: `agent/${made.id}/general.md`, text: 'remember' }],
    ['DELETE', `/conversations/${made.id}`, {}],
  ]
  for (const [method, path, body] of writes) {
    expect([method, path, (await way.page(path, method, body)).status]).toEqual([method, path, 403])
    expect([method, path, (await way.key(path, method, body)).status]).toEqual([method, path, 403])
  }
  for (const [name, input] of [
    ['send_to_conversation', { conversation: made.id, text: 'From an agent' }],
    ['set_agent_timer', { agent: made.id, note: 'new', inMinutes: 5 }],
    ['cancel_agent_timer', { agent: made.id, timer: later?.id }],
    [
      'postpone_agent_timer',
      { agent: made.id, timer: later?.id, from: later?.nextAt, at: '2126-01-01T00:00:00Z' },
    ],
    ['restore_agent_timer', { agent: made.id, timer: gone?.id }],
    ['change_agent', { agent: made.id, name: 'Renamed' }],
  ] as const)
    expect([name, await way.agent(name, input)]).toMatchObject([name, { type: 'refused' }])
  // What they made for no organization stays theirs to write in.
  expect(
    (await way.key(`/conversations/${own.id}/messages`, 'POST', { text: 'Hello' })).status,
  ).toBe(200)
  await t.settle()

  // The timers of what they made for the organization stop, and stay as they were.
  t.later(100)
  await tick()
  expect(await fired(made.id)).toEqual({})
  expect(Object.keys(await fired(own.id)).toSorted()).toEqual(ownIds)
  expect((await timers(made.id)).map((it) => it.id).toSorted()).toEqual(
    [hourly?.id as string, later?.id as string].toSorted(),
  )
  // Ticking again fires nothing, and the wait does not lose them.
  t.later(10)
  await tick()
  expect(await fired(made.id)).toEqual({})

  await setRole('member')

  // A member again: writing works, and each timer fires once, however long it waited.
  expect((await way.page(`/agents/${made.id}`, 'PATCH', { name: 'Ops team' })).status).toBe(200)
  expect(
    await way.agent('send_to_conversation', { conversation: made.id, text: 'Back' }),
  ).toMatchObject({ type: 'done' })
  await tick()
  expect(await fired(made.id)).toEqual({ [hourly?.id as string]: 1, [later?.id as string]: 1 })
  await tick()
  await tick()
  expect(await fired(made.id)).toEqual({ [hourly?.id as string]: 1, [later?.id as string]: 1 })
  // The one that repeats goes on, and the one that fired once is gone.
  expect((await timers(made.id)).map((it) => it.id)).toEqual([hourly?.id as string])
})

test("a viewer's timers, however many are due, do not hold back anyone else's", async () => {
  t = await whole()
  const made = (await t.wica.services.byPerson(bob, 'create_agent', {
    name: 'Ops',
    organizationId: 'acme',
  })) as { id: string }
  const own = (await t.wica.services.byPerson(bob, 'create_agent', { name: 'Notes' })) as {
    id: string
  }
  // More timers are due than one look at the store holds, and they are due before the other's.
  for (let i = 0; i < 105; i++)
    await t.wica.services.byPerson(bob, 'set_agent_timer', {
      agent: made.id,
      note: `n${i}`,
      inMinutes: 1,
    })
  await t.wica.services.byPerson(bob, 'set_agent_timer', {
    agent: own.id,
    note: 'mine',
    inMinutes: 2,
  })
  await setRole('viewer')
  t.later(5)
  await tick()
  expect(Object.keys(await fired(own.id))).toHaveLength(1)
  expect(await fired(made.id)).toEqual({})
  // The alarm comes back to see whether they may talk again, instead of resting.
  const next = await t.wica.agents.tick()
  expect(next.ok && next.value !== null && next.value.getTime() > Date.now()).toBe(true)
})
