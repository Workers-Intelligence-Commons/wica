// An agent changes no permission: it proposes one, and the person accepts it in Wica's interface
// (ADR 0056). On the whole of Wica, from the proposal to what the change lets through.

import { expect, test } from 'bun:test'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import { asPerson, type Principal } from '../../src/authz/port.ts'
import { MACHINE_TOOL_META } from '../../src/permissions/port.ts'
import { permissionsFrom } from '../../src/platform/earlier-rules.ts'
import { callerOfProgram, decidingOf } from '../../src/services.ts'
import { Refusal } from '../../src/services/port.ts'
import { knowing } from '../../src/known-rows.ts'
import { yolo } from '../yolo.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
const through = (program: string): Principal => ({
  kind: 'person',
  personId: 'ada',
  credential: 'oauth',
  rights: ['wica'],
  program,
})
const editor = through(`client:${COMMAND_LINE_CLIENT}`)

const propose = async (t: Whole, callId: string, tool: string, input: object) =>
  t.wica.services.call(await t.caller(t.agent, callId), 'propose_change', { tool, input })
const answer = async (t: Whole, callId: string, accepted: boolean, principal = ada) =>
  t.wica.services.decide(
    principal,
    await t.caller(t.agent, callId),
    accepted ? { answer: 'allow' } : { answer: 'deny', reason: 'No.' },
  )
const roleOfBob = async (t: Whole) => {
  const members = await t.ports.orgs.members('acme')
  return members.ok ? members.value.find((it) => it.personId === 'bob')?.role : null
}
const inMinutes = (t: Whole, minutes: number) =>
  new Date(t.now().getTime() + minutes * 60_000).toISOString()

test('a role proposed until a moment says so, holds until then, and gives way to the one before', async () => {
  const t = await whole()
  const until = inMinutes(t, 60)
  const input = { organization: 'acme', person: 'bob', role: 'admin', until }
  expect(await propose(t, 'p', 'set_member_role', input)).toMatchObject({
    type: 'waiting',
    wait: { for: 'proposal', says: 'Give “bob” the role of admin in “Acme”.', until },
  })
  expect(await roleOfBob(t)).toBe('member')
  expect(await answer(t, 'p', true)).toEqual({})
  expect(await roleOfBob(t)).toBe('admin')
  expect(await propose(t, 'p', 'set_member_role', input)).toEqual({
    type: 'done',
    value: { accepted: true },
  })
  t.later(61)
  expect(await roleOfBob(t)).toBe('member')
  await t.close()
})

test('a refused proposal changes nothing, and its agent learns why', async () => {
  const t = await whole()
  const input = { organization: 'acme', person: 'bob', role: 'admin' }
  await propose(t, 'p', 'set_member_role', input)
  await answer(t, 'p', false)
  expect(await roleOfBob(t)).toBe('member')
  expect(await propose(t, 'p', 'set_member_role', input)).toMatchObject({
    type: 'refused',
    refusal: { reason: 'No.' },
  })
  await t.close()
})

test('a proposal is accepted in the interface only, neither from an editor nor by a program', async () => {
  const t = await whole()
  await propose(t, 'p', 'add_administrator', { person: 'bob' })
  for (const principal of [editor, through('client:other')])
    expect(await answer(t, 'p', true, principal)).toBeInstanceOf(Refusal)
  expect(await t.ports.orgs.instanceAdmins()).toEqual({ ok: true, value: ['ada'] })
  await answer(t, 'p', true)
  expect(await t.ports.orgs.instanceAdmins()).toEqual({ ok: true, value: ['ada', 'bob'] })
  await t.close()
})

test('a proposal reaches only what its person may change, when proposed and when accepted', async () => {
  const t = await whole()
  const made = await t.wica.agents.create('bob', { name: 'Helper' })
  if (!made.ok) throw new Error('no agent')
  const asBob = await t.caller(made.value.id, 'p')
  const proposal = { tool: 'add_administrator', input: { person: 'bob' } }
  expect(await t.wica.services.call(asBob, 'propose_change', proposal)).toMatchObject({
    type: 'refused',
  })
  // Ada loses the right between the two.
  await propose(t, 'late', 'add_administrator', { person: 'bob' })
  await t.ports.orgs.createOrganization({ id: 'spare', name: 'Spare', createdAt: t.now() })
  await t.ports.auth.people.create({ id: 'eve', name: 'eve', at: t.now() })
  await t.ports.orgs.setInstanceAdmin('eve', true)
  await t.ports.orgs.setInstanceAdmin('ada', false)
  expect(await answer(t, 'late', true)).toBeInstanceOf(Refusal)
  expect(await t.ports.orgs.instanceAdmins()).toEqual({ ok: true, value: ['eve'] })
  await t.close()
})

test('the last owner is not set aside, even for a while', async () => {
  const t = await whole()
  const input = { organization: 'acme', person: 'ada', role: 'member', until: inMinutes(t, 60) }
  expect(await t.wica.services.byPerson(ada, 'set_member_role', input)).toMatchObject({
    error: 'LastOwner',
  })
  await t.close()
})

test('a YOLO an agent proposes lets calls through once the person accepts it, until they take it back', async () => {
  const t = await whole()
  const rename = async (callId: string) =>
    (
      await t.wica.services.call(await t.caller(t.agent, callId), 'rename_person', {
        name: `Ada ${callId}`,
      })
    ).type
  expect(await rename('before')).toBe('waiting')
  const input = { level: 'person', action: 'rename_person', answer: 'yolo' }
  expect(await propose(t, 'p', 'set_permission', input)).toMatchObject({
    type: 'waiting',
    wait: { for: 'proposal' },
  })
  expect(await rename('proposed')).toBe('waiting')
  expect(await answer(t, 'p', true)).toEqual({})
  expect(await rename('accepted')).toBe('done')
  await t.wica.services.byPerson(ada, 'set_permission', { ...input, answer: 'above' })
  expect(await rename('after')).toBe('waiting')
  await t.close()
})

test('a YOLO for everything counts what is stricter at its level, and removes it only when asked', async () => {
  const t = await whole()
  // What the person had before the answers: everything allowed.
  const level = { kind: 'person', personId: 'ada' } as const
  const everything = [{ tool: '*', answer: 'allow' }] as const
  const earlier = permissionsFrom({
    level,
    asker: { personId: 'ada', organizationId: null },
    rules: everything,
    connectors: [],
    now: t.now(),
  })
  expect(earlier.filter(({ answer: given }) => given !== 'yolo').length).toBeGreaterThan(20)
  for (const { on, answer: given } of earlier) await t.ports.permissions.set(level, on, given)
  // Another level's answers are not this one's to remove.
  await t.ports.permissions.set({ kind: 'agent', agentId: t.agent }, { action: 'set_theme' }, 'no')
  const set = (input: object) => t.wica.services.byPerson(ada, 'set_permission', input)
  const kept = async () => {
    const all = await t.ports.permissions.ofPerson('ada')
    return all.ok ? all.value.map(({ level: { kind }, on, answer: is }) => ({ kind, on, is })) : []
  }
  const before = (await kept()).length
  const left = (await set({ answer: 'yolo' })) as { stricter: number }
  expect(await kept()).toHaveLength(before)
  const says = 'For all your Wicamarades: everything goes ahead without asking you.'
  const input = { answer: 'yolo', alone: true }
  expect(await propose(t, 'p', 'set_permission', input)).toMatchObject({
    wait: {
      says: `${says} The ${left.stricter} answers that are stricter go. Only what erases for ever still asks.`,
    },
  })
  await answer(t, 'p', true)
  // What erases for ever asks with or without an answer.
  const erases = ['delete_my_account', 'erase_account', 'erase_conversation', 'erase_from_shelf']
  const rest = (await kept()).filter(({ is }) => is !== 'yolo')
  expect(rest.filter(({ kind }) => kind === 'agent')).toEqual([
    { kind: 'agent', on: { action: 'set_theme' }, is: 'no' },
  ])
  for (const { kind, on, is } of rest)
    if (kind !== 'agent')
      expect([[...erases, 'delete_skill'].includes(on.action ?? ''), is]).toEqual([true, 'ask'])
  expect(await set({ answer: 'yolo' })).toMatchObject({ stricter: 0 })
  for (const wrong of [{ answer: 'ask' }, { answer: 'yolo', action: 'set_theme' }])
    expect(await set({ ...wrong, alone: true })).toMatchObject({ error: 'InvalidRequest' })
  await t.close()
})

test('a machine Wica reaches at an address takes answers as a paired one does, whole and by action', async () => {
  const t = await whole()
  const given = { name: 'Workshop', url: 'https://workshop.example/mcp' }
  const { id } = (await t.wica.services.byPerson(ada, 'add_endpoint', given)) as { id: string }
  const { decide } = decidingOf(t.ports)
  const on = async (tool: string, machine: string) => {
    const asker = { personId: 'ada', organizationId: null, agentId: t.agent }
    const said = await decide(asker, { tool, input: { machine }, meta: MACHINE_TOOL_META }, 'ask')
    return said.ok ? said.value.answer : said.failure
  }
  const set = (input: object) => t.wica.services.byPerson(ada, 'set_permission', input)
  const read = async () => {
    const all = (await t.wica.services.byPerson(ada, 'read_permissions', {})) as {
      permissions: { on: object; name: string | null; answer: string | null }[]
    }
    return all.permissions.filter(({ on: place }) => 'machine' in place)
  }
  expect(await read()).toMatchObject([{ on: { machine: id }, name: 'Workshop', answer: null }])
  await set({ answer: 'yolo' })
  await set({ machine: id, answer: 'no' })
  await set({ machine: id, action: 'read_file', answer: 'ask' })
  expect([
    await on('run_command', 'Workshop'),
    await on('run_command', id),
    await on('read_file', 'Workshop'),
  ]).toEqual(['no', 'no', 'ask'])
  expect(await read()).toMatchObject([
    { on: { machine: id }, answer: 'no' },
    { on: { machine: id, action: 'read_file' }, answer: 'ask' },
  ])
  await set({ machine: id, answer: 'above' })
  expect(await on('run_command', 'Workshop')).toBe('yolo')
  // Its answers leave with it.
  await t.wica.services.byPerson(ada, 'remove_endpoint', { endpoint: id })
  expect(await read()).toEqual([])
  await t.close()
})

test('an API key an agent proposes is shown to the person, and never to the agent', async () => {
  const t = await whole()
  const input = { name: 'Script', rights: ['agents'] }
  expect(await propose(t, 'p', 'create_api_key', input)).toMatchObject({ type: 'waiting' })
  const accepted = (await answer(t, 'p', true)) as { secret: { token: string } }
  expect(accepted.secret.token.length).toBeGreaterThan(20)
  expect(await propose(t, 'p', 'create_api_key', input)).toEqual({
    type: 'done',
    value: { accepted: true },
  })
  expect(t.read(['service_calls']).service_calls).not.toContain(accepted.secret.token)
  await t.close()
})

test('an agent made by a limited agent gets at most what its maker has', async () => {
  const t = await whole()
  await knowing(t.db, { connectors: { notes: 'ada', mail: 'ada' } })
  const limits = { connector: ['notes'], machine: [], skill: [], model: [] }
  expect((await t.wica.agents.setGrants('ada', t.agent, limits)).ok).toBe(true)
  await yolo(t.ports, 'ada', 'create_agent')
  const call = async (callId: string, name: string, grants: object) =>
    t.wica.services.call(await t.caller(t.agent, callId), 'create_agent', { name, ...grants })
  // A service goes to an agent only when it is named, while the rest comes from the maker.
  for (const [name, grants, connector] of [
    ['Silent', {}, []],
    ['Greedy', { connectors: ['notes', 'mail'], machines: null }, ['notes']],
  ] as const) {
    const made = (await call(name, name, grants)) as { type: string; value: { id: string } }
    expect([name, made.type]).toEqual([name, 'done'])
    const found = await t.wica.agents.find(made.value.id)
    expect(found.ok && found.value?.grants).toMatchObject({
      connector,
      machine: [],
      skill: [],
      model: [],
    })
  }
  await t.close()
})

test('an agent made by an agent follows the permissions of its maker', async () => {
  const t = await whole()
  await yolo(t.ports, 'ada', 'create_agent', 'rename_person')
  // Stricter for this agent alone than what its person allows.
  const strict = { kind: 'agent', agentId: t.agent } as const
  expect((await t.ports.permissions.set(strict, { action: 'rename_person' }, 'no')).ok).toBe(true)
  const call = async (agent: string, callId: string, name: string, input: object) =>
    t.wica.services.call(await t.caller(agent, callId), name, input)
  const made = (await call(t.agent, 'c1', 'create_agent', { name: 'Helper' })) as {
    value: { id: string }
  }
  const rename = async (agent: string) =>
    (await call(agent, `by-${agent}`, 'rename_person', { name: 'Ada' })).type
  expect(await rename(t.agent)).toBe('refused')
  expect(await rename(made.value.id)).toBe('refused')
  expect(await rename(t.other)).toBe('done')
  await t.close()
})

test('a YOLO for one program lets that program alone send messages', async () => {
  const t = await whole()
  await knowing(t.db, { clients: ['notes', 'other'] })
  // Those of the person are for their agents, whatever they let through.
  await yolo(t.ports, 'ada')
  expect(
    await t.wica.services.byPerson(ada, 'set_permission', {
      level: 'program',
      id: 'client:notes',
      action: 'send_to_conversation',
      answer: 'yolo',
    }),
  ).not.toBeInstanceOf(Refusal)
  const send = async (program: string, name: string, input: object) =>
    (
      await t.wica.services.callOfProgram(
        (callId) => callerOfProgram(through(program), callId),
        name,
        input,
        undefined,
      )
    ).type
  const message = { conversation: t.agent, text: 'Hello.' }
  expect(await send('client:notes', 'send_to_conversation', message)).toBe('done')
  expect(await send('client:other', 'send_to_conversation', message)).toBe('waiting')
  expect(await send('client:notes', 'rename_person', { name: 'Eve' })).toBe('waiting')
  await t.settle()
  await t.close()
})

test('what an erased conversation was waiting for goes with it', async () => {
  const t = await whole()
  await propose(t, 'p', 'add_administrator', { person: 'bob' })
  expect(await t.wica.services.waitingFor('ada')).toHaveLength(1)
  await t.wica.services.byPerson(ada, 'trash_conversation', { conversation: t.agent })
  const erased = await t.wica.services.byPerson(ada, 'erase_conversation', {
    conversation: t.agent,
  })
  expect(erased).not.toBeInstanceOf(Refusal)
  expect(await t.wica.services.waitingFor('ada')).toEqual([])
  await t.close()
})

test('what a program waits for names the program, as the person connected it', async () => {
  const t = await whole()
  const made = await t.wica.services.byPerson(ada, 'create_api_key', { name: 'My script' })
  if (made instanceof Refusal) throw new Error(made.reason)
  const keys = await t.ports.auth.apiKeys.list('ada')
  const id = keys.ok ? keys.value[0]?.id : undefined
  const program = { ...through(`key:${id}`), credential: 'api-key' } as Principal
  await t.wica.services.callOfProgram(
    (callId) => callerOfProgram(program, callId),
    'send_to_conversation',
    { conversation: t.agent, text: 'Hello.' },
    undefined,
  )
  expect(await t.wica.services.byPerson(ada, 'list_requests', {})).toMatchObject({
    requests: [{ program: 'My script', service: 'send_to_conversation' }],
  })
  await t.close()
})

test('an editor accepts a connection alone, never the gift that goes with it', async () => {
  const t = await whole()
  expect((await t.wica.agents.setGrants('ada', t.agent, { connector: [] })).ok).toBe(true)
  const input = { catalogId: 'notion' }
  const connect = async () =>
    t.wica.services.call(await t.caller(t.agent, 'c'), 'connect_service', input)
  expect(await connect()).toMatchObject({
    type: 'waiting',
    wait: { for: 'agreement', joint: { both: expect.stringContaining('Vie perso') } },
  })
  const key = await t.caller(t.agent, 'c')
  const joint = await t.wica.services.decide(editor, key, { answer: 'allow', joint: true })
  expect(joint).toBeInstanceOf(Refusal)
  expect((await t.wica.services.waitingFor('ada')) as readonly unknown[]).toHaveLength(1)
  expect(await t.wica.services.decide(editor, key, { answer: 'allow' })).toEqual({})
  await t.close()
})

test('a sign-in to a provider of models waits for the person, who may refuse it', async () => {
  const t = await whole()
  const signIn = async () =>
    t.wica.services.call(await t.caller(t.agent, 'm'), 'sign_in_to_model', {
      provider: 'openrouter',
    })
  expect(await signIn()).toMatchObject({ type: 'waiting', wait: { for: 'agreement' } })
  const key = await t.caller(t.agent, 'm')
  expect(await t.wica.services.decide(ada, key, { answer: 'allow' })).toEqual({})
  // Agreeing signs nobody in: the call now waits for the sign-in itself, under the same id.
  expect(await signIn()).toMatchObject({
    type: 'waiting',
    wait: { for: 'model-sign-in', provider: 'openrouter', owner: { kind: 'person' } },
  })
  expect(await t.wica.services.decide(ada, key, { answer: 'deny', reason: 'No.' })).toEqual({})
  expect(await signIn()).toMatchObject({ type: 'refused', refusal: { reason: 'No.' } })
  await t.close()
})
