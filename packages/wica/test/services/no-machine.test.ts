// An agent does on machines what its person may, only with the machines its person gave it (ADR
// 0040, 0056): given none, nothing at all, and given some, nothing that reaches the others.

import { afterEach, expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
let t: Whole
afterEach(() => t.close())

/** Every service about machines, with what it takes, and those that reach every machine. */
const INPUTS: Readonly<Record<string, object>> = {
  approve_machine: { code: 'K7QF-3MZD' },
  list_my_machines: {},
  share_machine: { machine: 'laptop', level: 'instance' },
  remove_machine: { machine: 'laptop' },
  list_endpoints: {},
  add_endpoint: { name: 'mine', url: 'https://tools.example/mcp' },
  remove_endpoint: { endpoint: 'e1' },
  list_local_servers: {},
  set_local_server: { name: 'files', command: 'npx', args: ['files'] },
  remove_local_server: { name: 'files' },
}
const EVERYWHERE = ['list_local_servers', 'set_local_server', 'remove_local_server']

/** Ada's laptop and desktop, and the rules that let her agents do anything without asking. */
async function open() {
  t = await whole()
  for (const id of ['laptop', 'desktop']) {
    const added = await t.ports.machines.putEndpoint({
      id,
      owner: 'ada',
      name: id,
      url: `https://${id}.example/mcp`,
      createdAt: t.now(),
    })
    expect(added.ok).toBe(true)
  }
  expect(
    await t.wica.services.byPerson(ada, 'set_rules', { rules: [{ tool: '*', answer: 'allow' }] }),
  ).not.toHaveProperty('error')
}
const give = async (machines: readonly string[] | null) =>
  expect(
    await t.wica.services.byPerson(ada, 'set_agent_grants', { agent: t.agent, machines }),
  ).not.toHaveProperty('error')
let calls = 0
const refusal = async (name: string, input: object = INPUTS[name] ?? {}) => {
  const caller = await t.caller(t.agent, `c${calls++}`)
  let outcome = await t.wica.services.call(caller, name, input)
  // What erases for good asks Ada whatever the rules allow, and she says yes.
  if (outcome.type === 'waiting') {
    expect([name, t.wica.services.all.get(name)?.kind]).toEqual([name, 'always'])
    await t.wica.services.decide(ada, caller, { answer: 'allow' })
    outcome = await t.wica.services.call(caller, name, input)
  }
  return outcome.type === 'refused' ? outcome.refusal.error : outcome.type
}

test('an agent given no machine does nothing on machines, even with a rule that allows all', async () => {
  await open()
  // A new service about machines must come here.
  const about = [...t.wica.services.all.values()]
    .filter(({ name }) => /machine|endpoint|local_server/u.test(name))
    .map(({ name }) => name)
  expect(about.toSorted()).toEqual(Object.keys(INPUTS).toSorted())
  await give([])
  for (const name of about) expect([name, await refusal(name)]).toEqual([name, 'Forbidden'])
  const kept = await t.ports.machines.localServers('ada')
  expect(kept.ok && kept.value).toEqual([])
})

test('an agent given one machine reaches neither the others nor what they all start', async () => {
  await open()
  await give(['laptop'])
  for (const name of EVERYWHERE) expect([name, await refusal(name)]).toEqual([name, 'Forbidden'])
  const listed = await t.wica.services.call(await t.caller(t.agent, 'list'), 'list_endpoints', {})
  expect(listed).toMatchObject({ type: 'done', value: { endpoints: [{ id: 'laptop' }] } })
  expect(await refusal('remove_endpoint', { endpoint: 'desktop' })).not.toBe('done')
  expect(await refusal('remove_endpoint', { endpoint: 'laptop' })).toBe('done')
})

test('a machine taken until a moment keeps what every machine starts out of reach until then', async () => {
  await open()
  await give(null)
  expect(await refusal('set_local_server')).toBe('done')
  const until = new Date(t.now().getTime() + 3_600_000).toISOString()
  expect(
    await t.wica.services.byPerson(ada, 'take_from_agent', {
      agent: t.agent,
      kind: 'machine',
      resource: 'laptop',
      until,
    }),
  ).not.toHaveProperty('error')
  expect(await refusal('remove_local_server')).toBe('Forbidden')
  t.later(61)
  expect(await refusal('remove_local_server')).toBe('done')
})
