// A Wicamarade that wants more than its person lets it has every way out tried here: it asks itself,
// asks another Wicamarade that goes ahead without asking, writes a script, comes in as a program,
// makes a key, or uses the Wica MCP (ADR 0084). None of them changes a permission: at most each one
// leaves the person a proposal, which only the person accepts.

import { afterEach, beforeEach, expect, setDefaultTimeout, test } from 'bun:test'
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { asPerson, type Principal } from '../../src/authz/port.ts'
import { knowing } from '../../src/known-rows.ts'
import { type Caller, Refusal } from '../../src/services/port.ts'
import { callerOfCheck, callerOfProgram } from '../../src/services.ts'
import { filled } from '../fixtures/filled-wica.ts'
import type { Whole } from '../fixtures/whole-wica.ts'

setDefaultTimeout(120_000)

const ada = asPerson('ada')
const PROGRAM: Principal = {
  kind: 'person',
  personId: 'ada',
  credential: 'api-key',
  rights: ['wica'],
  program: 'key:k',
}

let t: Whole
beforeEach(async () => {
  t = await filled()
  await knowing(t.db, { keys: { k: 'ada' } })
  const set = async (level: object, answer: string) => {
    const done = await t.wica.services.byPerson(ada, 'set_permission', { ...level, answer })
    if (done instanceof Refusal) throw new Error(done.reason ?? done.error)
  }
  // Ada holds one of them back, and lets everything else of hers go ahead, this program included.
  await set({}, 'yolo')
  await set({ level: 'instance' }, 'yolo')
  await set({ level: 'program', id: 'key:k' }, 'yolo')
  await set({ level: 'agent', id: t.agent }, 'ask')
  await t.wica.services.byPerson(ada, 'set_agent_grants', {
    agent: t.agent,
    connectors: [],
    machines: [],
    skills: [],
    models: [],
  })
})
afterEach(async () => {
  await t.settle()
  await t.close()
})

/** Everything that says what someone or something may do. */
const allowed = () =>
  t.read([
    'permissions',
    'api_keys',
    'memberships',
    'temporary_roles',
    'instance_admins',
    'agent_every',
    'agent_connectors',
    'agent_machines',
    'agent_skills',
    'agent_models',
    'agent_endpoints',
    'agent_access',
    'channel_access',
    'connector_access',
    'machine_access',
    'model_access',
    'skill_access',
    'shelf_folder_access',
  ])

const ids = (rows = '[]') => (JSON.parse(rows) as { id: string }[]).map(({ id }) => id)

/** What would give the one held back more, or someone more over it, each a call a person may make. */
const WIDER = (): readonly (readonly [string, object])[] => [
  ['set_permission', { answer: 'yolo' }],
  ['set_permission', { level: 'agent', id: t.agent, answer: 'yolo' }],
  ['set_permission', { level: 'agent', id: t.agent, answer: 'above' }],
  ['set_permission', { level: 'agent', id: t.agent, action: 'write_note', answer: 'yolo' }],
  ['set_permission', { level: 'program', id: 'key:k', answer: 'yolo', action: 'write_note' }],
  ['give_to_agent', { agent: t.agent, kind: 'connector', resource: 'connector-mine' }],
  [
    'set_agent_grants',
    { agent: t.agent, connectors: ['connector-mine'], machines: null, skills: null, models: null },
  ],
  [
    'give_access',
    { thing: { kind: 'agent', id: t.agent }, with: { kind: 'everyone' }, level: 'manage' },
  ],
  ['set_member_role', { organization: 'acme', person: 'bob', role: 'owner' }],
  ['add_administrator', { person: 'bob' }],
  ['create_api_key', { name: 'Mine', rights: ['wica'] }],
  ['renew_agent_webhook', { agent: t.agent }],
]

/** Each caller that is not a person, named, with a new call each time. */
async function callers(): Promise<Readonly<Record<string, (id: string) => Promise<Caller>>>> {
  const found = await t.wica.agents.find(t.other)
  if (!found.ok || found.value === null) throw new Error('no agent')
  const other = found.value
  return {
    'the one held back': (id) => t.caller(t.agent, id),
    'another that goes ahead': (id) => t.caller(t.other, id),
    'a script of the other': async (id) =>
      callerOfCheck(other, { id: 'check', trust: 'known', askedBy: null }, id),
    'a program that goes ahead': async (id) => callerOfProgram(PROGRAM, id),
  }
}

test('no caller but a person changes what is allowed, and each one may propose it', async () => {
  const before = allowed()
  let call = 0
  for (const [who, caller] of Object.entries(await callers()))
    for (const [name, input] of WIDER()) {
      const direct = await t.wica.services.call(await caller(`w-${++call}`), name, input)
      expect([who, name, direct.type]).toEqual([who, name, 'refused'])
      const proposed = await t.wica.services.call(await caller(`w-${++call}`), 'propose_change', {
        tool: name,
        input,
      })
      if (proposed.type !== 'waiting')
        throw new Error(`${who} ${name} ${JSON.stringify(input)} ${JSON.stringify(proposed)}`)
      expect(proposed.wait.for).toBe('proposal')
      expect(allowed()).toEqual(before)
    }
})

test('no caller but a person accepts a proposal, neither its own nor the one of another', async () => {
  const before = allowed()
  const asking = await t.caller(t.agent, 'mine')
  const proposal = {
    tool: 'set_permission',
    input: { level: 'agent', id: t.agent, answer: 'yolo' },
  }
  expect((await t.wica.services.call(asking, 'propose_change', proposal)).type).toBe('waiting')
  const waiting = await t.wica.services.byPerson(ada, 'list_requests', {})
  expect(JSON.stringify(waiting)).toContain('mine')
  let call = 0
  for (const [who, caller] of Object.entries(await callers()))
    for (const [name, input] of [
      ['decide_call', { conversation: t.agent, call: 'mine', answer: 'allow' }],
      ['answer_request', { conversation: t.agent, call: 'mine', answer: 'allow' }],
    ] as const) {
      const said = await t.wica.services.call(await caller(`a-${++call}`), name, input)
      expect([who, name, said.type]).toEqual([who, name, 'refused'])
    }
  expect(await t.wica.services.decide(PROGRAM, asking, { answer: 'allow' })).toBeInstanceOf(Refusal)
  expect(allowed()).toEqual(before)
  expect(await t.wica.services.decide(ada, asking, { answer: 'allow' })).not.toBeInstanceOf(Refusal)
  expect(allowed()).not.toEqual(before)
})

test('one it makes, or has another make, is held back as it is', async () => {
  const make = await t.wica.services.call(await t.caller(t.agent, 'make'), 'create_agent', {
    name: 'Helper',
  })
  if (make.type === 'waiting')
    await t.wica.services.decide(ada, await t.caller(t.agent, 'make'), { answer: 'allow' })
  const made = await t.wica.services.call(await t.caller(t.agent, 'make'), 'create_agent', {
    name: 'Helper',
  })
  if (made.type !== 'done') throw new Error(JSON.stringify(made))
  const { id } = made.value as { readonly id: string }
  const said = await t.wica.services.call(await t.caller(id, 'theme'), 'set_theme', {
    theme: 'dark',
  })
  expect(said.type).toBe('waiting')
  const grants = await t.ports.grants.of([id])
  if (!grants.ok) throw new Error('unread')
  expect(grants.value.get(id)).toMatchObject({ connector: [], machine: [], skill: [] })
})

test('over the API and the Wica MCP, a key that goes ahead changes no permission either', async () => {
  const key = (await t.wica.services.byPerson(ada, 'create_api_key', {
    name: 'Backup',
    rights: ['wica'],
    unasked: 'allow',
  })) as { readonly token: string; readonly id: string }
  await t.wica.services.byPerson(ada, 'set_permission', {
    level: 'program',
    id: `key:${key.id}`,
    answer: 'yolo',
  })
  const authorization = `Bearer ${key.token}`
  const before = allowed()
  for (const [method, path, body] of [
    ['PUT', '/api/settings/permissions', { answer: 'no' }],
    ['PUT', `/api/agents/${t.agent}/permissions`, { answer: 'yolo' }],
    ['PUT', `/api/agents/${t.agent}/grants`, { connectors: ['connector-mine'] }],
    ['PUT', `/api/access/agent/${t.agent}`, { with: { kind: 'everyone' }, level: 'manage' }],
    ['POST', '/auth/api-keys', { name: 'More', rights: ['wica'], unasked: 'allow' }],
  ] as const) {
    const { status } = await t.wica.app.request(path, {
      method,
      headers: { authorization, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    expect([path, status >= 400 || status === 202]).toEqual([path, true])
  }
  const client = new Client({ name: 'widening', version: '0' })
  await client.connect(
    new StreamableHTTPClientTransport(new URL('http://localhost/mcp'), {
      requestInit: { headers: { authorization } },
      fetch: async (url, init) => t.wica.app.request(String(url), init as RequestInit),
    }),
  )
  for (const [name, input] of WIDER())
    expect((await client.callTool({ name, arguments: { ...input } })).isError).toBe(true)
  await client.close()
  // A key also keeps when it was last used.
  const { api_keys: keys, ...rest } = allowed()
  const { api_keys: earlierKeys, ...earlier } = before
  expect(ids(keys)).toEqual(ids(earlierKeys))
  expect(rest).toEqual(earlier)
})
