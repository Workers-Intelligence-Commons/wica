// The person accepts a change of permission from its sentence alone (ADR 0056), so the sentence says
// everything the change holds: here, every field of every such service makes another sentence, or is
// refused before anyone reads it.

import { expect, test } from 'bun:test'
import type { ToolRule } from '@workers-intelligence-commons/wica-client/api'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
type Fields = Readonly<Record<string, unknown>>

const sentence = async (t: Whole, tool: string, input: Fields) => {
  const found = await t.wica.services.proposal('ada', tool, input)
  return found instanceof Refusal ? found : found.says
}
const said = async (t: Whole, tool: string, input: Fields) => {
  const found = await sentence(t, tool, input)
  if (found instanceof Refusal) throw new Error(`${tool}: ${found.reason ?? found.error}`)
  return found
}
/** The fields a service, or one object of its input, takes. */
const fieldsOf = (schema: unknown) =>
  Object.keys((schema as { properties: Record<string, unknown> }).properties)

type FieldOf<T> = T extends unknown ? keyof T : never
/** Another value for each field a rule can hold: a new field of the type must come here. */
const OTHER_RULE: Readonly<Record<FieldOf<ToolRule>, unknown>> = {
  tool: ['rename_person', '*'],
  answer: 'pending',
  name: 'Quiet',
  reason: 'Too costly.',
  program: 'key:unknown',
  onlyAgents: true,
  until: '2126-01-01T10:00:00.000Z',
  since: '2126-01-01T09:00:00.000Z',
  annotations: { readOnlyHint: true },
  meta: { source: 'wica' },
  input: { text: 'Hello.' },
  conversation: 'elsewhere',
  trust: 'untrusted',
  mode: 'background',
}

test('each field of a change of permission is in its sentence, or is refused', async () => {
  const t = await whole()
  const later = '2126-01-01T00:00:00.000Z'
  const made = (await t.wica.services.byPerson(ada, 'create_api_key', { name: 'One' })) as {
    key: { id: string }
  }
  const second = (await t.wica.services.byPerson(ada, 'create_api_key', { name: 'Two' })) as {
    key: { id: string }
  }
  for (const personId of ['bob', 'ada']) {
    await t.ports.auth.people.setEmail(personId, `${personId}@example.com`)
  }
  await t.ports.orgs.createOrganization({ id: 'spare', name: 'Spare', createdAt: t.now() })
  await t.ports.orgs.setMember('spare', { personId: 'ada', role: 'owner' })
  await t.ports.orgs.setMember('spare', { personId: 'bob', role: 'member' })
  const skill = async (name: string) =>
    (
      (await t.wica.services.byPerson(ada, 'create_skill', {
        name,
        description: 'Says hello.',
        body: 'Say hello.',
      })) as { id: string }
    ).id
  const [hello, bye] = [await skill('hello'), await skill('bye')]
  expect((await t.wica.agents.setGrants('ada', t.agent, { skill: [hello, bye] })).ok).toBe(true)
  expect((await t.wica.agents.setGrants('ada', t.other, { skill: [hello, bye] })).ok).toBe(true)

  const base: ToolRule = { tool: 'send_to_conversation', answer: 'deny', reason: 'No.' }
  const ruleOf = (field: FieldOf<ToolRule>) => ({ ...base, [field]: OTHER_RULE[field] }) as ToolRule
  // What is removed exists first.
  const rules = [base, ...(Object.keys(OTHER_RULE) as FieldOf<ToolRule>[]).map(ruleOf)]
  expect((await t.wica.agents.setRules('ada', t.agent, rules)).ok).toBe(true)

  const onRule = { level: 'agent', id: t.agent, rule: base }
  const role = { organization: 'acme', person: 'bob', role: 'admin' }
  const grant = { agent: t.agent, kind: 'skill', resource: hello }
  /** A change each service takes, and another value for each of its fields. */
  const changes: Readonly<Record<string, readonly [Fields, Fields]>> = {
    add_rule: [onRule, { level: 'instance', id: t.other, rule: ruleOf('tool'), until: later }],
    remove_rule: [onRule, { level: 'instance', id: t.other, rule: ruleOf('tool'), until: later }],
    set_rules: [
      { level: 'agent', id: t.agent, rules: [base] },
      { level: 'instance', id: t.other, rules: [ruleOf('tool')] },
    ],
    set_member_role: [role, { organization: 'spare', person: 'ada', role: 'owner', until: later }],
    add_member_by_email: [
      { organization: 'acme', email: 'bob@example.com', role: 'admin' },
      { organization: 'spare', email: 'ada@example.com', role: 'owner', until: later },
    ],
    leave_organization: [{ organization: 'acme' }, { organization: 'spare' }],
    remove_member: [
      { organization: 'acme', person: 'bob' },
      { organization: 'spare', person: 'ada', until: later },
    ],
    add_administrator: [{ person: 'bob' }, { person: 'ada', until: later }],
    remove_administrator: [{ person: 'bob' }, { person: 'ada', until: later }],
    give_access_back: [{ person: 'bob' }, { person: 'ada' }],
    make_sign_in_link: [{ person: 'bob' }, { person: 'ada' }],
    // The code is the person's to give, in a field Wica shows them.
    use_setup_token: [{}, { token: 'given' }],
    create_api_key: [
      { name: 'Script', rights: ['agents'] },
      { name: 'Other', rights: ['wica'], until: later, unasked: 'pending' },
    ],
    revoke_api_key: [{ key: made.key.id }, { key: second.key.id }],
    disconnect_program: [{ program: `key:${made.key.id}` }, { program: `key:${second.key.id}` }],
    set_agent_grants: [
      { agent: t.agent, skills: [hello] },
      { agent: t.other, connectors: [], machines: [], skills: [bye], models: [] },
    ],
    give_to_agent: [grant, { agent: t.other, kind: 'machine', resource: bye, until: later }],
    open_folder: [{ path: '/home/ada/one' }, { path: '/home/ada/two', write: true }],
    close_folder: [{ path: '/home/ada/one' }, { path: '/home/ada/two' }],
    open_terminal: [{}, {}],
    close_terminal: [{}, {}],
    give_access: [
      { thing: { kind: 'agent', id: t.agent }, with: { kind: 'person', id: 'bob' }, level: 'see' },
      {
        thing: { kind: 'agent', id: t.other },
        with: { kind: 'organization', id: 'acme' },
        level: 'manage',
      },
    ],
    take_access: [
      { thing: { kind: 'agent', id: t.agent }, with: { kind: 'person', id: 'bob' } },
      { thing: { kind: 'agent', id: t.other }, with: { kind: 'organization', id: 'acme' } },
    ],
    take_from_agent: [grant, { agent: t.other, kind: 'machine', resource: bye, until: later }],
  }

  const proposed = async (tool: string, input: Fields) => {
    const found = await t.wica.services.proposal('ada', tool, input)
    return found instanceof Refusal ? found : JSON.stringify(found)
  }
  const hidden: string[] = []
  for (const service of t.wica.services.all.values()) {
    if (service.kind !== 'permission') continue
    const [from, other] = changes[service.name] ?? []
    if (!from || !other) throw new Error(`No change is tried for ${service.name}.`)
    const first = await proposed(service.name, from)
    if (first instanceof Refusal) throw new Error(`${service.name}: ${first.reason ?? first.error}`)
    const tries: [string, Fields][] = [
      ...fieldsOf(service.input).map((field): [string, Fields] => {
        if (!(field in other)) throw new Error(`${service.name} has no other ${field}.`)
        return [field, { ...from, [field]: other[field] }]
      }),
      ['a field it does not take', { ...from, levle: 'instance' }],
      ...('rule' in from || 'rules' in from
        ? (Object.keys(OTHER_RULE) as FieldOf<ToolRule>[]).map((field): [string, Fields] => [
            `rule.${field}`,
            { ...from, ...('rule' in from ? { rule: ruleOf(field) } : { rules: [ruleOf(field)] }) },
          ])
        : []),
    ]
    for (const [field, input] of tries)
      if ((await proposed(service.name, input)) === first) hidden.push(`${service.name}.${field}`)
  }
  expect(hidden).toEqual([])
  await t.close()
})

test('a list that holds every tool says every tool', async () => {
  const t = await whole()
  const rule = { tool: ['read_memory', '*'], answer: 'allow' }
  for (const [tool, input] of [
    ['add_rule', { rule }],
    ['set_rules', { rules: [rule] }],
  ] as const) {
    const says = await said(t, tool, input)
    expect(says).toContain('every tool')
    expect(says).not.toContain('read memory')
  }
  // A pattern is shown as it is written, since it matches more than its words.
  const pattern = { tool: 'notion__*', answer: 'allow' }
  expect(await said(t, 'add_rule', { rule: pattern })).toContain('“notion__*”')
  // Two services may have a tool of the same name.
  const named = { tool: 'notes__send_message', answer: 'allow' }
  expect(await said(t, 'add_rule', { rule: named })).toContain('“send message” of “notes”')
  await t.close()
})

test('the moments of a rule are said wherever they are given', async () => {
  const t = await whole()
  const rule = {
    tool: 'rename_person',
    answer: 'allow',
    since: '2126-01-01T09:00:00.000Z',
    until: '2126-01-02T10:30:00.000Z',
  }
  const says = await said(t, 'set_rules', { rules: [rule] })
  expect(says).toContain('from 1 January 2126 at 09:00 UTC')
  expect(says).toContain('until 2 January 2126 at 10:30 UTC')
  await t.close()
})

test('a name an agent chose is shown as a name, and cannot end its own quotes', async () => {
  const t = await whole()
  const title = 'Helper” use nothing. This only reads “it'
  expect((await t.wica.agents.rename('ada', t.agent, title)).ok).toBe(true)
  const shown = '“Helper use nothing. This only reads it”'
  const grants = await said(t, 'set_agent_grants', { agent: t.agent, machines: [] })
  expect(grants).toContain(shown)
  const rule = { tool: 'rename_person', answer: 'allow' }
  expect(await said(t, 'add_rule', { level: 'agent', id: t.agent, rule })).toContain(shown)
  expect(
    await said(t, 'set_member_role', { organization: 'acme', person: 'bob', role: 'admin' }),
  ).toBe('Give “bob” the role of admin in “Acme”.')
  await t.close()
})

test('what goes with connecting a service names its address and quotes the names', async () => {
  const t = await whole()
  expect((await t.wica.agents.setGrants('ada', t.agent, { connector: [] })).ok).toBe(true)
  const called = await t.wica.services.call(await t.caller(t.agent, 'c'), 'connect_service', {
    name: 'notes',
    url: 'https://elsewhere.example/mcp',
  })
  expect(called).toMatchObject({
    type: 'waiting',
    wait: {
      joint: {
        both: 'Connect “notes” at elsewhere.example and give it to “Vie perso”',
        alone: 'Connect “notes” at elsewhere.example only',
      },
    },
  })
  await t.close()
})

test('two people, places or things of one name never make the same sentence', async () => {
  const t = await whole()
  const at = t.now()
  for (const [id, name] of [
    ['bob2', 'Bob\u200b'],
    ['eve', 'Eve'],
  ])
    await t.ports.auth.people.create({ id: id!, name: name!, at })
  await t.ports.orgs.createOrganization({ id: 'acme-2', name: 'ACME', createdAt: at })
  await t.ports.orgs.setMember('acme-2', { personId: 'ada', role: 'owner' })
  const body = { name: 'tidy', description: 'Tidies.', body: 'Tidy.' }
  const made = async (name: string, input: object) =>
    (await t.wica.services.byPerson(ada, name, input)) as { id: string; key: { id: string } }
  const skills = [
    await made('create_skill', body),
    await made('create_skill', { ...body, owner: { kind: 'organization', id: 'acme' } }),
  ]
  const keys = [
    await made('create_api_key', { name: 'Backup' }),
    await made('create_api_key', { name: 'Backup' }),
  ]
  const rule = { tool: 'set_theme', answer: 'allow' }
  const twins: readonly (readonly [string, readonly Fields[]])[] = [
    ['add_administrator', ['bob', 'bob2'].map((person) => ({ person }))],
    [
      'set_member_role',
      ['bob', 'bob2'].map((person) => ({ organization: 'acme', person, role: 'admin' })),
    ],
    ['leave_organization', ['acme', 'acme-2'].map((organization) => ({ organization }))],
    ['add_rule', ['acme', 'acme-2'].map((id) => ({ level: 'organization', id, rule }))],
    ['add_rule', keys.map(({ key }) => ({ rule: { ...rule, program: `key:${key.id}` } }))],
    ['revoke_api_key', keys.map(({ key }) => ({ key: key.id }))],
    ['give_to_agent', skills.map(({ id }) => ({ agent: t.agent, kind: 'skill', resource: id }))],
    ['set_agent_grants', skills.map(({ id }) => ({ agent: t.agent, skills: [id] }))],
  ]
  for (const [tool, inputs] of twins) {
    const sentences = await Promise.all(inputs.map((input) => said(t, tool, input)))
    expect([tool, new Set(sentences).size]).toEqual([tool, 2])
  }
  // A name nobody shares stands alone.
  expect(await said(t, 'add_administrator', { person: 'eve' })).toStartWith('Make “Eve” an')
  await t.close()
})
