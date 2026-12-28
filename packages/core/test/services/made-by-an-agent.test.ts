import { knowing } from '../../src/known-rows.ts'
// An agent that makes another one, or starts a conversation, never gives more than it can use at
// that moment (ADR 0056). Every way of making one is tried on every limit a person can set, so a
// new kind of resource, or a new service that limits an agent, fails here until it is handed on.

import { afterEach, expect, test } from 'bun:test'
import {
  asPerson,
  GRANTED_KINDS,
  type GrantedKind,
  type Grants,
  grantsGive,
  type Principal,
} from '../../src/authz/port.ts'
import { callerOfProgram } from '../../src/services.ts'
import type { AgentStore } from '../../src/agents/port.ts'
import { budgetPath } from '../../src/agents/runner.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
const worlds: Whole[] = []
afterEach(async () => {
  for (const t of worlds.splice(0)) {
    await t.settle()
    await t.close()
  }
})

/** Wica, where nothing asks the person, so that each call acts at once. */
async function world() {
  const t = await whole()
  await knowing(t.db, { keys: { k1: 'ada' } })
  worlds.push(t)
  await t.ports.rules.setRules('instance', [{ tool: '*', answer: 'allow' }] as never, t.now())
  return t
}

const conversation = async (t: Whole, id: string) => {
  const found = await t.wica.agents.find(id)
  if (!found.ok || found.value === null) throw new Error(`no conversation ${id}`)
  return found.value
}
/** The node of the caps where what the conversation `id` spends counts. */
const spendsAt = async (t: Whole, id: string) => {
  const store = { conversation: (other: string) => t.wica.agents.find(other) }
  const path = await budgetPath(store as unknown as AgentStore, await conversation(t, id))
  if (!path.ok) throw new Error('no budget path')
  return path.value
}
const FIELDS: Record<GrantedKind, string> = {
  connector: 'connectors',
  machine: 'machines',
  skill: 'skills',
  model: 'models',
}

let calls = 0
/** Every way an agent has to make another conversation that acts, with or without an agent. */
const WAYS: Readonly<Record<string, (t: Whole, asked: object) => Promise<string>>> = {
  async create_agent(t, asked) {
    return made(t, 'create_agent', { name: `Made ${calls}`, ...asked })
  },
  async give_conversation_agent(t, asked) {
    const started = await t.wica.agents.startConversation('ada', `Asked ${calls}`)
    if (!started.ok) throw new Error('no conversation')
    const named = { conversation: started.value.id, name: `Given ${calls}` }
    return made(t, 'give_conversation_agent', { ...named, ...asked })
  },
  async start_conversation(t) {
    return made(t, 'start_conversation', { title: `Started ${calls}` })
  },
}
async function made(t: Whole, name: string, input: object): Promise<string> {
  const outcome = await t.wica.services.call(await t.caller(t.agent, `m${calls++}`), name, input)
  if (outcome.type !== 'done') throw new Error(`${name}: ${JSON.stringify(outcome)}`)
  return (outcome.value as { id: string }).id
}

const IDS = ['a', 'b', 'c']
const inMinutes = (t: Whole, minutes: number) =>
  new Date(t.now().getTime() + minutes * 60_000).toISOString()

for (const [way, make] of Object.entries(WAYS))
  test(`${way} hands on no resource its maker lacks, now or later, of any kind`, async () => {
    const t = await world()
    for (const kind of GRANTED_KINDS) {
      const others = Object.fromEntries(GRANTED_KINDS.map((it) => [it, null])) as never as Grants
      const until = inMinutes(t, 30)
      const makers: Grants[] = [
        { ...others, [kind]: [] },
        { ...others, [kind]: ['a'] },
        // Every one, but `b` is taken away for half an hour.
        { ...others, [kind]: null, temporary: [{ kind, id: 'b', given: false, until }] },
        // `a` alone, and `c` for half an hour.
        { ...others, [kind]: ['a'], temporary: [{ kind, id: 'c', given: true, until }] },
      ]
      for (const grants of makers) {
        const limited = await t.wica.agents.setGrants('ada', t.agent, { temporary: [], ...grants })
        if (!limited.ok) throw new Error('not limited')
        for (const asked of [{}, { [FIELDS[kind]]: null }, { [FIELDS[kind]]: IDS }]) {
          if (kind === 'connector' && Object.values(asked).includes(null)) continue
          const child = (await conversation(t, await make(t, asked))).grants
          for (const minutes of [0, 29, 31])
            for (const id of IDS) {
              const at = new Date(t.now().getTime() + minutes * 60_000)
              if (!grantsGive(grants, kind, id, at))
                expect([kind, id, minutes, grants, asked, grantsGive(child, kind, id, at)]).toEqual(
                  [kind, id, minutes, grants, asked, false],
                )
            }
        }
      }
    }
  })

/**
 * What a service can set on an agent: how the person limits the maker with it, and whether the
 * conversation it makes is as limited. `null` with the reason when it limits nothing.
 */
const LIMITS: Readonly<
  Record<
    string,
    | string
    | {
        readonly limit: (t: Whole) => Promise<unknown>
        readonly holds: (t: Whole, id: string) => Promise<unknown>
      }
  >
> = {
  set_agent_grants: 'what it gives of each kind is held above',
  give_to_agent: 'what it gives of each kind is held above',
  take_from_agent: 'what it takes of each kind is held above',
  change_agent: 'a stopped agent makes nothing',
  put_away_agent: 'a paused agent makes nothing',
  write_to_agent: 'a message gives no permission (ADR 0057)',
  set_agent_timer: 'wakes it and limits nothing',
  cancel_agent_timer: 'wakes it no more and limits nothing',
  restore_agent_timer: 'wakes it as before and limits nothing',
  postpone_agent_timer: 'wakes it later and limits nothing',
  renew_agent_webhook: 'an address to wake it limits nothing',
  ...Object.fromEntries(
    ['add_rule', 'set_rules', 'remove_rule'].map((name) => [
      name,
      {
        limit: (t: Whole) =>
          t.wica.services.byPerson(ada, 'add_rule', {
            level: 'agent',
            id: t.agent,
            rule: { tool: 'rename_person', answer: 'deny', reason: 'Not this one.' },
          }),
        async holds(t: Whole, id: string) {
          const caller = await t.caller(id, 'limited')
          const called = await t.wica.services.call(caller, 'rename_person', { name: 'Zoe' })
          expect(called).toMatchObject({ type: 'refused', refusal: { reason: 'Not this one.' } })
        },
      },
    ]),
  ),
  set_agent_budget: {
    limit: (t) =>
      t.wica.services.byPerson(ada, 'set_agent_budget', {
        agent: t.agent,
        cap: { kind: 'amount', amount: 5 },
      }),
    async holds(t, id) {
      // What it spends counts where its maker's does, until the person gives it its own (ADR 0057).
      const node = await spendsAt(t, id)
      expect(await t.ports.quotas.caps([node])).toEqual({
        ok: true,
        value: [{ kind: 'amount', amount: 5 }],
      })
    },
  },
  set_agent_wake_limit: {
    limit: (t) =>
      t.wica.services.byPerson(ada, 'set_agent_wake_limit', { agent: t.agent, daily: 3 }),
    async holds(t, id) {
      const node = await spendsAt(t, id)
      expect(await t.ports.quotas.wakeLimit(node)).toEqual({ ok: true, value: 3 })
    },
  },
}

test('each service that sets something on an agent is a limit handed on, or says why not', async () => {
  const t = await world()
  const setters = [...t.wica.services.all.values()]
    .filter(({ kind }) => kind !== 'read')
    .filter(({ input, name }) => {
      const fields = Object.keys((input.properties ?? {}) as object)
      return fields.includes('agent') || /_rules?$/u.test(name)
    })
    .map(({ name }) => name)
  expect(setters.toSorted()).toEqual(Object.keys(LIMITS).toSorted())
})

for (const [way, make] of Object.entries(WAYS))
  test(`${way} hands on each limit its maker has`, async () => {
    for (const limit of Object.values(LIMITS)) {
      if (typeof limit === 'string') continue
      const t = await world()
      await limit.limit(t)
      await limit.holds(t, await make(t, {}))
    }
  })

for (const [way, make] of Object.entries(WAYS))
  test(`${way} stays in the organization of its maker, whose rules go on`, async () => {
    const t = await world()
    const rules = [{ tool: 'rename_person', answer: 'deny', reason: 'Not at Acme.' }] as const
    await t.ports.rules.setRules('organization:acme', rules as never, t.now())
    const maker = await t.wica.agents.create('ada', { name: 'Clerk', organizationId: 'acme' })
    if (!maker.ok) throw new Error('no agent')
    const inAcme = { ...t, agent: maker.value.id }
    const id = await make(inAcme, {})
    expect((await conversation(t, id)).organizationId).toBe('acme')
    const called = await t.wica.services.call(await t.caller(id, 'r'), 'rename_person', {
      name: 'Zoe',
    })
    expect(called).toMatchObject({ type: 'refused', refusal: { reason: 'Not at Acme.' } })
  })

test('an agent makes nothing outside the place it works in, whichever it names', async () => {
  const t = await world()
  const maker = await t.wica.agents.create('ada', { name: 'Clerk', organizationId: 'acme' })
  if (!maker.ok) throw new Error('no agent')
  for (const [agent, organizationId] of [
    [maker.value.id, null],
    [t.agent, 'acme'],
  ] as const)
    for (const [name, input] of [
      ['create_agent', { name: 'Away', organizationId }],
      ['start_conversation', { title: 'Away', ...(organizationId ? { organizationId } : {}) }],
    ] as const) {
      if (name === 'start_conversation' && organizationId === null) continue
      const called = await t.wica.services.call(await t.caller(agent, name), name, input)
      expect([name, called]).toMatchObject([name, { type: 'refused' }])
    }
})

test('a conversation given an agent twice keeps the limits of the first', async () => {
  const t = await world()
  const started = await t.wica.agents.startConversation('ada', 'Trip')
  if (!started.ok) throw new Error('no conversation')
  const strict = [{ tool: 'rename_person', answer: 'deny', reason: 'No.' }] as const
  const first = await t.wica.agents.giveAgent('ada', started.value.id, { name: 'Guide' })
  if (!first.ok) throw new Error('no agent')
  await t.wica.agents.setRules('ada', first.value.id, strict)
  await t.wica.services.byPerson(ada, 'add_rule', {
    level: 'agent',
    id: t.agent,
    rule: { tool: 'rename_person', answer: 'allow' },
  })
  const again = await made(t, 'give_conversation_agent', {
    conversation: started.value.id,
    name: 'Guide',
  })
  expect(again).toBe(first.value.id)
  expect((await conversation(t, again)).rules).toEqual(strict)
})

test('what a program makes keeps what the person refuses that program', async () => {
  const t = await world()
  const program: Principal = {
    kind: 'person',
    personId: 'ada',
    credential: 'api-key',
    rights: ['agent.create', 'conversation.start', 'conversation.see', 'skill.use'],
    program: 'key:k1',
  }
  await t.wica.services.byPerson(ada, 'add_rule', {
    rule: { tool: 'rename_person', answer: 'deny', reason: 'Not it.', program: 'key:k1' },
  })
  for (const [name, input] of [
    ['create_agent', { name: 'From a script' }],
    ['start_conversation', { title: 'From a script' }],
  ] as const) {
    const outcome = await t.wica.services.call(callerOfProgram(program, name), name, input)
    if (outcome.type !== 'done') throw new Error(JSON.stringify(outcome))
    const child = await conversation(t, (outcome.value as { id: string }).id)
    expect(child.grants).toMatchObject({ connector: [], machine: [], model: [] })
    const called = await t.wica.services.call(await t.caller(child.id, 'r'), 'rename_person', {
      name: 'Zoe',
    })
    expect(called).toMatchObject({ type: 'refused', refusal: { reason: 'Not it.' } })
  }
})
