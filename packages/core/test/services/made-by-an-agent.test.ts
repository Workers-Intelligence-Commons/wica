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
import { knowing } from '../../src/known-rows.ts'
import { type Whole, whole } from '../fixtures/whole-wica.ts'

const ada = asPerson('ada')
/** The things of each kind Ada has. */
const IDS = ['a', 'b', 'c']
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
  const theirs = Object.fromEntries(IDS.map((id) => [id, 'ada']))
  await knowing(t.db, {
    keys: { k1: 'ada' },
    connectors: theirs,
    machines: theirs,
    skills: theirs,
    models: theirs,
  })
  worlds.push(t)
  const set = await t.ports.permissions.set({ kind: 'instance' }, {}, 'yolo')
  if (!set.ok) throw new Error('not set')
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
const everyId = async (t: Whole) => {
  const all = await t.wica.agents.list('ada')
  if (!all.ok) throw new Error('no list')
  return new Set(all.value.map(({ id }) => id))
}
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
  async take_copy(t) {
    const link = await t.wica.services.byPerson(ada, 'make_copy_link', {
      agent: t.agent,
      name: `Copied ${calls}`,
      instructions: '',
    })
    const { id: linkId, token } = link as { readonly id: string; readonly token: string }
    const input = { token }
    const had = await everyId(t)
    const caller = await t.caller(t.agent, `m${calls++}`)
    const asked = await t.wica.services.call(caller, 'propose_change', { tool: 'take_copy', input })
    if (asked.type !== 'waiting') throw new Error(`take_copy: ${JSON.stringify(asked)}`)
    // The person accepts it, and it is still this agent that brought it.
    expect(await t.wica.services.decide(ada, caller, { answer: 'allow' })).toEqual({})
    const id = [...(await everyId(t))].find((it) => !had.has(it))
    if (id === undefined) throw new Error('take_copy made nothing')
    // One Wicamarade has only so many links at once.
    await t.wica.services.byPerson(ada, 'cut_copy_link', { link: linkId })
    return id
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

for (const [way, make] of Object.entries(WAYS))
  test(`${way} hands on no resource its maker lacks, of any kind`, async () => {
    const t = await world()
    for (const kind of GRANTED_KINDS) {
      const others = Object.fromEntries(GRANTED_KINDS.map((it) => [it, null])) as never as Grants
      const makers: Grants[] = [
        { ...others, [kind]: [] },
        { ...others, [kind]: ['a'] },
        { ...others, [kind]: ['a', 'c'] },
      ]
      for (const grants of makers) {
        const limited = await t.wica.agents.setGrants('ada', t.agent, grants)
        if (!limited.ok) throw new Error('not limited')
        for (const asked of [{}, { [FIELDS[kind]]: null }, { [FIELDS[kind]]: IDS }]) {
          if (kind === 'connector' && Object.values(asked).includes(null)) continue
          const child = (await conversation(t, await make(t, asked))).grants
          for (const id of IDS)
            if (!grantsGive(grants, kind, id))
              expect([kind, id, grants, asked, grantsGive(child, kind, id)]).toEqual([
                kind,
                id,
                grants,
                asked,
                false,
              ])
        }
      }
    }
  })

const renamesPerson = async (t: Whole, id: string) =>
  t.wica.services.call(await t.caller(id, 'renames'), 'rename_person', { name: 'Zoe' })
const refusedBy = (whose: string) => ({
  type: 'refused',
  refusal: { reason: expect.stringContaining(`${whose} does not allow this`) },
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
  dress_crab: 'what it looks like limits nothing (ADR 0108)',
  decorate_room: 'what it looks like limits nothing',
  hang_picture: 'what it looks like limits nothing',
  take_down_picture: 'what it looks like limits nothing',
  undo_look: 'what it looks like limits nothing',
  reset_look: 'what it looks like limits nothing',
  make_copy_link: 'a link gives copies to others and limits nothing (ADR 0109)',
  set_permission: {
    limit: (t) =>
      t.wica.services.byPerson(ada, 'set_permission', {
        level: 'agent',
        id: t.agent,
        action: 'rename_person',
        answer: 'no',
      }),
    async holds(t, id) {
      expect(await renamesPerson(t, id)).toMatchObject(refusedBy('The person'))
    },
  },
  set_agent_budget: {
    // Set below the service, which refuses it while the instance pays, as it does here (ADR 0088).
    limit: (t) => t.wica.agents.setBudget('ada', t.agent, { kind: 'amount', amount: 5 }),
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
      return fields.includes('agent') || name === 'set_permission'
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
  test(`${way} stays in the organization of its maker, whose permissions go on`, async () => {
    const t = await world()
    const acme = { kind: 'organization', organizationId: 'acme' } as const
    expect((await t.ports.permissions.set(acme, { action: 'rename_person' }, 'no')).ok).toBe(true)
    const maker = await t.wica.agents.create('ada', { name: 'Clerk', organizationId: 'acme' })
    if (!maker.ok) throw new Error('no agent')
    const inAcme = { ...t, agent: maker.value.id }
    const id = await make(inAcme, {})
    expect((await conversation(t, id)).organizationId).toBe('acme')
    expect(await renamesPerson(t, id)).toMatchObject(refusedBy('The organization'))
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
  const first = await t.wica.agents.giveAgent('ada', started.value.id, { name: 'Guide' })
  if (!first.ok) throw new Error('no agent')
  for (const [agentId, answer] of [
    [first.value.id, 'no'],
    [t.agent, 'yolo'],
  ] as const)
    await t.ports.permissions.set({ kind: 'agent', agentId }, { action: 'rename_person' }, answer)
  const again = await made(t, 'give_conversation_agent', {
    conversation: started.value.id,
    name: 'Guide',
  })
  expect(again).toBe(first.value.id)
  expect(await renamesPerson(t, again)).toMatchObject(refusedBy('The person'))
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
  await t.wica.services.byPerson(ada, 'set_permission', {
    level: 'program',
    id: 'key:k1',
    action: 'rename_person',
    answer: 'no',
  })
  // A YOLO given to everyone here lets no program go ahead.
  for (const action of ['create_agent', 'start_conversation'])
    await t.wica.services.byPerson(ada, 'set_permission', {
      level: 'program',
      id: 'key:k1',
      action,
      answer: 'yolo',
    })
  for (const [name, input] of [
    ['create_agent', { name: 'From a script' }],
    ['start_conversation', { title: 'From a script' }],
  ] as const) {
    const outcome = await t.wica.services.call(callerOfProgram(program, name), name, input)
    if (outcome.type !== 'done') throw new Error(JSON.stringify(outcome))
    const child = await conversation(t, (outcome.value as { id: string }).id)
    expect(child.grants).toMatchObject({ connector: [], machine: [], model: [] })
    expect(await renamesPerson(t, child.id)).toMatchObject(refusedBy('The person'))
  }
})
