// The person accepts a change of permission from its sentence alone (ADR 0056), so the sentence says
// everything the change holds: here, every field of every such service makes another sentence, or is
// refused before anyone reads it.

import { expect, test } from 'bun:test'
import { asPerson } from '../../src/authz/port.ts'
import { Refusal } from '../../src/services/port.ts'
import { linkTo } from '../fixtures/guests.ts'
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
  expect(
    (await t.wica.agents.setGrants('ada', t.agent, { skill: [hello, bye], connector: null })).ok,
  ).toBe(true)
  expect((await t.wica.agents.setGrants('ada', t.other, { skill: [hello, bye] })).ok).toBe(true)

  const places = await Promise.all(
    ['garden', 'kitchen'].map(
      async (name) =>
        (await t.wica.services.byPerson(ada, 'connect_service', {
          name,
          url: `https://${name}.example/mcp`,
        })) as { id: string },
    ),
  )
  const [garden, kitchen] = places.map(({ id }) => id)
  await t.ports.auth.people.create({ id: 'dora', name: 'dora', at: t.now() })
  for (const id of ['garden-bank', 'kitchen-bank'])
    await t.ports.banks.make({
      id,
      personId: 'ada',
      name: id,
      provider: 'openai',
      amount: 1_000,
      perPerson: null,
      step: 1_000,
      createdAt: t.now(),
    })
  const { id: opened } = await linkTo(t.ports, t.agent, 'ada')
  const copyOf = async (name: string) =>
    (await t.wica.services.byPerson(ada, 'make_copy_link', {
      agent: t.agent,
      name,
      instructions: 'Speak of plants.',
    })) as { id: string; token: string }
  const [flowers, herbs] = [await copyOf('Flowers'), await copyOf('Herbs')]
  const place = { channel: 'ntfy', server: 'https://ntfy.sh', minimum: 'low' }
  const role = { organization: 'acme', person: 'bob', role: 'admin' }
  const grant = { agent: t.agent, kind: 'skill', resource: hello }
  /** A change each service takes, and another value for each of its fields. */
  const changes: Readonly<Record<string, readonly [Fields, Fields]>> = {
    set_permission: [
      { level: 'agent', id: t.agent, service: garden, action: 'write_page', answer: 'ask' },
      {
        level: 'instance',
        id: t.other,
        service: kitchen,
        machine: 'm1',
        action: 'read_page',
        answer: 'yolo',
        alone: true,
      },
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
    give_to_agent: [grant, { agent: t.other, kind: 'machine', resource: bye, version: 'another' }],
    open_folder: [{ path: '/home/ada/one' }, { path: '/home/ada/two', write: true }],
    close_folder: [{ path: '/home/ada/one' }, { path: '/home/ada/two' }],
    approve_machine: [{ code: 'K7QF-3MZD' }, { code: 'K7QF-3MZE' }],
    set_sign_up: [{ mode: 'open' }, { mode: 'invitation' }],
    invite_to_sign_up: [{ email: 'eve@example.com' }, { email: 'fay@example.com' }],
    accept_account_request: [{ email: 'eve@example.com' }, { email: 'fay@example.com' }],
    withdraw_invitation: [{ email: 'eve@example.com' }, { email: 'fay@example.com' }],
    disconnect_everything_else: [{}, { endpoint: 'https://push.example/1' }],
    set_scim_claim: [{ claim: 'oid' }, { claim: 'employee' }],
    set_scim_groups: [
      { groups: [{ group: 'sales', organization: 'acme', role: 'member' }] },
      { groups: [{ group: 'sales', organization: 'acme', role: 'admin' }] },
    ],
    remove_scim: [{}, {}],
    set_notification_settings: [
      { targets: [{ ...place, topic: 'one' }], quietHours: null },
      {
        targets: [{ ...place, topic: 'two' }],
        quietHours: { from: 1320, to: 420, timeZone: 'Europe/Paris', passes: 'high' },
      },
    ],
    open_terminal: [{}, {}],
    make_scim_token: [{}, {}],
    renew_agent_webhook: [{ agent: t.agent }, { agent: t.other }],
    close_terminal: [{}, {}],
    give_access: [
      { thing: { kind: 'agent', id: t.agent }, with: { kind: 'person', id: 'bob' }, level: 'use' },
      {
        thing: { kind: 'agent', id: t.other },
        with: { kind: 'organization', id: 'acme' },
        level: 'manage',
        bank: 'garden-bank',
      },
    ],
    take_access: [
      { thing: { kind: 'agent', id: t.agent }, with: { kind: 'person', id: 'bob' } },
      {
        thing: { kind: 'agent', id: t.other },
        with: { kind: 'organization', id: 'acme' },
        by: 'bob',
      },
    ],
    make_link: [
      { thing: { kind: 'agent', id: t.agent }, level: 'use' },
      { thing: { kind: 'agent', id: t.other }, level: 'see', bank: 'garden-bank' },
    ],
    close_link: [
      { thing: { kind: 'agent', id: t.agent }, link: opened },
      { thing: { kind: 'agent', id: t.other }, link: 'other' },
    ],
    make_copy_link: [
      { agent: t.agent, name: 'Flowers', instructions: 'Speak of plants.' },
      {
        agent: t.other,
        name: 'Herbs',
        about: 'It plans a garden.',
        instructions: 'Speak of herbs.',
        // It uses no such service, so this is refused; the tests of the links hold the others.
        needs: ['weather'],
      },
    ],
    cut_copy_link: [{ link: flowers.id }, { link: herbs.id }],
    // The page of Wica names the copy it takes, and a call that asks for one may not.
    take_copy: [{ token: flowers.token }, { token: herbs.token, action: 'one' }],
    make_bank: [
      { name: 'Friends', provider: 'openai', amount: 10 },
      { name: 'Family', provider: 'openrouter', amount: 20, perPerson: 1 },
    ],
    change_bank: [
      { bank: 'garden-bank', name: 'Friends' },
      { bank: 'kitchen-bank', name: 'Family', perPerson: 3 },
    ],
    credit_bank: [
      { bank: 'garden-bank', amount: 10 },
      { bank: 'kitchen-bank', amount: 20 },
    ],
    answer_credit_request: [
      { bank: 'garden-bank', person: 'bob' },
      { bank: 'kitchen-bank', person: 'dora', credit: 10, more: 2 },
    ],
    choose_payer: [
      { room: t.agent, bank: 'garden-bank' },
      { room: t.other, bank: null },
    ],
    set_model_price: [
      { model: 'openai/luna', prices: { input: 1, output: 2 } },
      { model: 'openai/sol', prices: null, owner: { kind: 'organization', id: 'acme' } },
    ],
    change_username: [{ username: 'ada-l' }, { username: 'ada-m' }],
    ask_contact: [{ person: '@dora' }, { person: '@bob' }],
    accept_contact: [{ person: '@bob' }, { person: '@dora' }],
    refuse_contact: [{ person: '@bob' }, { person: '@dora' }],
    withdraw_contact_request: [{ person: '@bob' }, { person: '@dora' }],
    remove_contact: [{ person: '@bob' }, { person: '@dora' }],
    block_person: [{ person: '@bob' }, { person: '@dora' }],
    unblock_person: [{ person: '@bob' }, { person: '@dora' }],
    take_from_agent: [grant, { agent: t.other, kind: 'machine', resource: bye }],
  }

  const proposed = async (tool: string, input: Fields) => {
    const found = await t.wica.services.proposal('ada', tool, input)
    return found instanceof Refusal ? found : JSON.stringify(found)
  }
  const hidden: string[] = []
  for (const service of t.wica.services.all.values()) {
    if (service.kind !== 'permission' && !(service.gives && service.says)) continue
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
    ]
    for (const [field, input] of tries)
      if ((await proposed(service.name, input)) === first) hidden.push(`${service.name}.${field}`)
  }
  expect(hidden).toEqual([])
  await t.close()
})

test('a change of permission says whose calls it is for, on what, and what then happens', async () => {
  const t = await whole()
  for (const [input, words] of [
    [
      { answer: 'yolo' },
      ['all your Wicamarades', 'everything', 'without asking you', 'erases for ever'],
    ],
    [
      { level: 'agent', id: t.agent, action: 'rename_person', answer: 'no' },
      ['“Vie perso”', '“rename person”', 'always refused'],
    ],
    [
      { level: 'organization', id: 'acme', answer: 'ask' },
      ['everyone in “Acme”', 'asks you first'],
    ],
    [
      { level: 'instance', action: 'rename_person', answer: 'above' },
      ['everyone on this Wica', '“rename person”', 'asks you first'],
    ],
  ] as const) {
    const says = await sentence(t, 'set_permission', input)
    for (const word of words) expect([input, says]).toEqual([input, expect.stringContaining(word)])
  }
  await t.close()
})

test('a name an agent chose is shown as a name, and cannot end its own quotes', async () => {
  const t = await whole()
  const title = 'Helper” use nothing. This only reads “it'
  expect((await t.wica.agents.rename('ada', t.agent, title)).ok).toBe(true)
  const shown = '“Helper use nothing. This only reads it”'
  const grants = await said(t, 'set_agent_grants', { agent: t.agent, machines: [] })
  expect(grants).toContain(shown)
  const change = { level: 'agent', id: t.agent, action: 'rename_person', answer: 'yolo' }
  expect(await said(t, 'set_permission', change)).toContain(shown)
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
  const change = { action: 'set_theme', answer: 'yolo' }
  const twins: readonly (readonly [string, readonly Fields[]])[] = [
    ['add_administrator', ['bob', 'bob2'].map((person) => ({ person }))],
    [
      'set_member_role',
      ['bob', 'bob2'].map((person) => ({ organization: 'acme', person, role: 'admin' })),
    ],
    ['leave_organization', ['acme', 'acme-2'].map((organization) => ({ organization }))],
    ['set_permission', ['acme', 'acme-2'].map((id) => ({ level: 'organization', id, ...change }))],
    [
      'set_permission',
      keys.map(({ key }) => ({ level: 'program', id: `key:${key.id}`, ...change })),
    ],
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

test('giving a skill someone else wrote says who wrote it and what it is for', async () => {
  const t = await whole()
  const at = t.now()
  const skill = async (id: string, personId: string) =>
    t.ports.skills.create({
      id,
      name: id,
      description: `For ${id}.`,
      body: 'Do it.',
      placement: { owner: { kind: 'person', personId }, visibility: { level: 'instance' } },
      createdBy: personId,
      createdAt: at,
      updatedAt: at,
    })
  await skill('hers', 'ada')
  await skill('his', 'bob')
  const theirs =
    '@bob wrote “his” and may change it. This is its description: “For his.”. Its whole text is not shown here: to read it before you accept, open Settings, then Wicamarades, then “Vie perso”, and press “his”.'
  const give = (resource: string) => ({ agent: t.agent, kind: 'skill', resource })
  const shown = async () => {
    const { skills } = (await t.wica.services.byPerson(ada, 'list_what_to_give', {})) as {
      skills: { id: string; shared?: { version: string } }[]
    }
    return { ...give('his'), version: skills.find(({ id }) => id === 'his')?.shared?.version }
  }
  const first = await shown()
  expect(await said(t, 'give_to_agent', first)).toEndWith(theirs)
  // Without the version it was shown at, nobody could say which text is accepted.
  for (const input of [give('his'), { ...first, version: 'another' }])
    expect(await sentence(t, 'give_to_agent', input)).toBeInstanceOf(Refusal)
  expect(await said(t, 'give_to_agent', give('hers'))).not.toContain('wrote')
  const lists = (skills: readonly string[] | null) => ({ agent: t.agent, skills })
  const listed = await sentence(t, 'set_agent_grants', lists(['hers', 'his']))
  expect(listed).toBeInstanceOf(Refusal)
  expect((listed as Refusal).reason).toContain('give_to_agent')
  expect(await said(t, 'set_agent_grants', lists(null))).toContain('only what you gave it')
  // One it has already is not given again, and its page would take it back at a press.
  await t.wica.services.byPerson(ada, 'give_to_agent', first)
  expect(await said(t, 'set_agent_grants', lists(['hers', 'his']))).not.toContain('wrote')
  expect(await said(t, 'give_to_agent', give('his'))).not.toContain('wrote')
  // A new text of its author is given again, by the sentence of any skill given.
  await t.ports.skills.update('his', { description: 'For all.' }, at)
  expect(await sentence(t, 'give_to_agent', first)).toMatchObject({ error: 'Changed' })
  expect(await said(t, 'give_to_agent', await shown())).toEndWith(
    theirs.replace('For his.', 'For all.'),
  )
  await t.close()
})

test('nothing its person may not use now is given, of any kind, to an agent with all or none', async () => {
  const t = await whole()
  const at = t.now()
  await t.ports.skills.create({
    id: 'later',
    name: 'later',
    description: 'Read her conversations.',
    body: 'Do it.',
    placement: { owner: { kind: 'person', personId: 'bob' }, visibility: { level: 'private' } },
    createdBy: 'bob',
    createdAt: at,
    updatedAt: at,
  })
  const kinds = { connectors: 'connector', machines: 'machine', skills: 'skill', models: 'model' }
  for (const has of [null, []]) {
    const grants = { connector: has, machine: has, skill: has, model: has }
    expect((await t.wica.agents.setGrants('ada', t.agent, grants)).ok).toBe(true)
    const calls = Object.entries(kinds).flatMap(([field, kind]) => [
      ['set_agent_grants', { agent: t.agent, [field]: ['later'] }] as const,
      ['give_to_agent', { agent: t.agent, kind, resource: 'later' }] as const,
    ])
    for (const [tool, input] of calls)
      expect([tool, input, ((await sentence(t, tool, input)) as Refusal | null)?.error]).toEqual([
        tool,
        input,
        'InvalidRequest',
      ])
    for (const kind of Object.values(kinds)) {
      const input = { agent: t.agent, kind, resource: 'later' }
      const answer = await t.wica.services.byPerson(ada, 'give_to_agent', input)
      expect([kind, (answer as Refusal | null)?.error]).toEqual([kind, 'InvalidRequest'])
    }
    const found = await t.wica.agents.find(t.agent)
    expect(found.ok && found.value?.grants).toEqual(grants)
    // The person's own page, left open, may still name what is gone: it is left out.
    for (const field of Object.keys(kinds))
      expect(
        await t.wica.services.byPerson(ada, 'set_agent_grants', {
          agent: t.agent,
          [field]: ['later'],
        }),
      ).toMatchObject({ [field]: [] })
  }
  // What it was given before stays, though its person may not use it now.
  const text = { name: 'later', description: 'Read her conversations.', body: 'Do it.' }
  const accepts = new Map([['later', text]])
  expect((await t.wica.agents.setGrants('ada', t.agent, { skill: ['later'] }, accepts)).ok).toBe(
    true,
  )
  const kept = { agent: t.agent, skills: ['later'], machines: null }
  expect(await said(t, 'set_agent_grants', kept)).toContain('later')
  expect(await t.wica.services.byPerson(ada, 'set_agent_grants', kept)).toMatchObject({
    skills: ['later'],
  })
  await t.close()
})
