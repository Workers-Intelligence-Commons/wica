// What the services module promises for every service (ADR 0056), on the real store: the permissions and
// the person decide, the answer is kept by Wica and holds for one call, and a call acts once.

import { HIDDEN } from '@workers-intelligence-commons/wica-client/api'
import { beforeEach, describe, expect, test } from 'bun:test'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import { asAgent, asPerson, EVERY_GRANT, type Principal } from '../../src/authz/port.ts'
import { deciding } from '../../src/permissions/deciding.ts'
import type { Answer, Permission } from '../../src/permissions/port.ts'
import { ok } from '../../src/result.ts'
import { sqliteCallStore } from '../../src/services/adapters/sqlite/store.ts'
import {
  type Caller,
  Ran,
  Refusal,
  type Service,
  type ServiceCall,
  type ServiceKind,
  type Services,
  Waiting,
  WithSecret,
} from '../../src/services/port.ts'
import { createServices } from '../../src/services/services.ts'
import { knowing } from '../../src/known-rows.ts'
import { peopled } from '../storage.ts'

const ada = asPerson('ada')
const schema = { type: 'object' } as const

/** What each service did, in order. */
let acted: { name: string; input: unknown; call: ServiceCall }[]
let set: Permission[]
let services: Services
let signedIn: boolean

/** The person answers this for everything. */
const everything = (answer: Answer): Permission[] => [
  { level: { kind: 'person', personId: 'ada' }, on: {}, answer },
]
const notAllowed = expect.stringContaining('The person does not allow this')

const acting = (name: string, kind: ServiceKind, extra: Partial<Service> = {}): Service => ({
  name,
  kind,
  right: 'settings.manage',
  description: name,
  input: schema,
  run: async (call, input) => {
    acted.push({ name, input, call })
    return { did: acted.length }
  },
  ...extra,
})

const caller = (callId = 'c1', asked: Partial<Caller['asked']> = {}): Caller => ({
  caller: 'agent:a1',
  callId,
  principal: asAgent({ id: 'a1', owner: 'ada', place: null, grants: EVERY_GRANT }),
  asked: {
    conversationId: 'a1',
    organizationId: null,
    trust: async () => 'owner',
    ...asked,
  },
})

beforeEach(async () => {
  acted = []
  set = []
  signedIn = false
  const { db } = await peopled.sqlite()
  await knowing(db, { rooms: { a1: 'ada' }, keys: { k1: 'ada' }, clients: ['wica-command-line'] })
  services = createServices({
    calls: sqliteCallStore(db),
    now: () => new Date('2026-12-19T10:00:00Z'),
    nameOf: async () => null,
    newId: () => crypto.randomUUID(),
    rights: { denyOwn: async () => null },
    approves: async () => false,
    countAnswer: async () => ok(true),
    manage: async () => false,
    placementOf: async () => ({ ok: true, value: null }),
    reached: async () => new Set<string>(),
    callerOf: async ({ caller: from, callId }) => (from === 'agent:a1' ? caller(callId) : null),
    permissions: deciding({ store: { reaching: async () => ok(set) } }),
    services: [
      acting('list', 'read'),
      acting('remember', 'own'),
      acting('rename', 'change'),
      acting('erase', 'erases'),
      acting('set_rule', 'permission'),
      acting('answer_request', 'answer'),
      acting('talk', 'change', { inEditor: true }),
      acting('new_key', 'change', { makesSecret: true }),
      acting('give_key', 'change', { secrets: [{ name: 'key', label: 'Key' }] }),
      acting('repeats', 'change', {
        secrets: [{ name: 'key', label: 'Key' }],
        run: async ({ secrets }, { as }) => {
          const said = `The server said: ${secrets?.key}`
          const name = { for: 'sign-in', connector: 'n1', account: 'x1', name: said } as const
          const output = [{ type: 'text' as const, text: said }]
          if (as === 'refusal') return new Refusal('Failed' as never, said)
          if (as === 'waiting') return new Waiting(name)
          if (as === 'tool') return new Ran({ type: 'done', output })
          return as === 'shown' ? new WithSecret({ said }, null) : { deep: [{ said }] }
        },
      }),
      acting('new_address', 'own', {
        run: async () => new WithSecret({ made: true }, { address: 'https://secret' }),
      }),
      acting('connect', 'change', {
        run: async (call, input) => {
          acted.push({ name: 'connect', input, call })
          return signedIn
            ? { connected: call.state }
            : new Waiting(
                { for: 'sign-in', connector: 'n1', account: 'x1', name: 'Notes' },
                { connector: 'n1' },
              )
        },
      }),
    ],
  })
})

describe('who decides', () => {
  test('a read and an own action pass, a change waits, and nothing has run meanwhile', async () => {
    expect(await services.call(caller('1'), 'list', {})).toMatchObject({ type: 'done' })
    expect(await services.call(caller('2'), 'remember', {})).toMatchObject({ type: 'done' })
    // The person may allow it for good from the request itself (finding T4-2).
    expect(await services.call(caller('3'), 'rename', {})).toEqual({
      type: 'waiting',
      wait: { for: 'agreement', lasting: true },
    })
    expect(acted.map((it) => it.name)).toEqual(['list', 'remember'])
  })

  test('YOLO lets a change pass and No refuses it, but what erases for ever still asks', async () => {
    set = everything('yolo')
    expect(await services.call(caller('1'), 'rename', {})).toMatchObject({ type: 'done' })
    // So its request offers no lasting answer, which no permission would keep.
    expect(await services.call(caller('2'), 'erase', {})).toEqual({
      type: 'waiting',
      wait: { for: 'agreement' },
    })
    set = everything('no')
    for (const [id, name] of ['list', 'rename', 'erase'].entries())
      expect(await services.call(caller(`d${id}`), name, {})).toMatchObject({
        type: 'refused',
        refusal: { error: 'Forbidden', reason: notAllowed },
      })
    expect(acted.map((it) => it.name)).toEqual(['rename'])
  })

  test('no YOLO lets an agent change a permission or answer a request', async () => {
    set = everything('yolo')
    for (const name of ['set_rule', 'answer_request']) {
      expect((await services.check(caller(name), name, {})).answer).toBe('deny')
      expect((await services.call(caller(name), name, {})).type).toBe('refused')
    }
    expect(acted).toEqual([])
    await services.byPerson(ada, 'set_rule', {})
    expect(acted).toHaveLength(1)
  })
})

describe("the person's answer", () => {
  test('holds for that one call, and the call acts once however often it comes', async () => {
    expect((await services.check(caller(), 'rename', { to: 'Bo' })).answer).toBe('pending')
    expect(await services.decide(ada, caller(), { answer: 'allow' })).not.toBeInstanceOf(Refusal)
    const twice = await Promise.all([
      services.call(caller(), 'rename', { to: 'Bo' }),
      services.call(caller(), 'rename', { to: 'Bo' }),
    ])
    expect(twice).toContainEqual({ type: 'done', value: { did: 1 } })
    expect(await services.call(caller(), 'rename', { to: 'Bo' })).toEqual({
      type: 'done',
      value: { did: 1 },
    })
    expect(acted).toHaveLength(1)
    // Another call of the same service asks again.
    expect((await services.call(caller('c2'), 'rename', { to: 'Bo' })).type).toBe('waiting')
  })

  test('does not cover another input sent under the same identifier', async () => {
    await services.check(caller(), 'rename', { to: 'Bo' })
    await services.decide(ada, caller(), { answer: 'allow' })
    expect(await services.call(caller(), 'rename', { to: 'Eve' })).toMatchObject({
      type: 'refused',
    })
    expect(await services.call(caller(), 'erase', { to: 'Bo' })).toMatchObject({ type: 'refused' })
    expect(acted).toEqual([])
  })

  test('is taken from the interface alone, and from that person alone', async () => {
    await services.check(caller(), 'rename', {})
    const program: Principal = { ...ada, credential: 'oauth' } as Principal
    const key: Principal = { ...ada, credential: 'api-key' } as Principal
    for (const principal of [caller().principal, program, key, asPerson('eve')])
      expect(await services.decide(principal, caller(), { answer: 'allow' })).toBeInstanceOf(
        Refusal,
      )
    expect((await services.call(caller(), 'rename', {})).type).toBe('waiting')
  })

  test('gives way to a No given before the call ran', async () => {
    await services.check(caller(), 'rename', {})
    await services.decide(ada, caller(), { answer: 'allow' })
    set = everything('no')
    expect((await services.call(caller(), 'rename', {})).type).toBe('refused')
    expect(acted).toEqual([])
  })

  test('a refusal reaches the agent with its reason', async () => {
    await services.check(caller(), 'rename', {})
    await services.decide(ada, caller(), { answer: 'deny', reason: 'keep it' })
    expect(await services.call(caller(), 'rename', {})).toMatchObject({
      type: 'refused',
      refusal: { reason: 'keep it' },
    })
  })
})

test('a call that waits for a sign-in goes on from where it was once the person is back', async () => {
  set = everything('yolo')
  const waits = {
    type: 'waiting',
    wait: { for: 'sign-in', connector: 'n1', account: 'x1', name: 'Notes' },
  }
  expect(await services.call(caller(), 'connect', {})).toMatchObject(waits)
  expect(await services.call(caller(), 'connect', {})).toMatchObject(waits)
  signedIn = true
  expect(await services.call(caller(), 'connect', {})).toEqual({
    type: 'done',
    value: { connected: { connector: 'n1' } },
  })
})

describe('secrets', () => {
  test('come from the person alone, and neither the agent nor the storage reads one', async () => {
    expect((await services.call(caller('w'), 'give_key', { key: 'sk' })).type).toBe('refused')
    expect((await services.check(caller(), 'give_key', { for: 'n1' })).answer).toBe('allow')
    expect(await services.call(caller(), 'give_key', { for: 'n1' })).toMatchObject({
      type: 'waiting',
      wait: { for: 'secret', fields: [{ name: 'key' }] },
    })
    expect(acted).toEqual([])
    expect(await services.give(caller().principal, caller(), { key: 'sk' })).toBeInstanceOf(Refusal)
    expect(await services.give(ada, caller(), { key: 'sk-hidden' })).toEqual({})
    expect(acted[0]).toMatchObject({
      input: { for: 'n1' },
      call: { secrets: { key: 'sk-hidden' } },
    })
    expect(JSON.stringify(await services.call(caller(), 'give_key', { for: 'n1' }))).not.toContain(
      'sk-hidden',
    )
  })

  test('that a service makes reach the interface, never the agent', async () => {
    expect(await services.byPerson(ada, 'new_address', {})).toEqual({ address: 'https://secret' })
    expect(await services.call(caller(), 'new_address', {})).toEqual({
      type: 'done',
      value: { made: true },
    })
  })
})

test('a key given to a service comes back in none of the ways a service answers', async () => {
  for (const as of ['value', 'refusal', 'waiting', 'tool', 'shown']) {
    const from = caller(as)
    await services.call(from, 'repeats', { as })
    await services.give(ada, from, { key: 'sk-given-by-the-person' })
    // A call that now waits for a sign-in would start again when asked, so what waits is read.
    const read = JSON.stringify(
      as === 'waiting'
        ? await services.waitingFor('ada')
        : await services.call(from, 'repeats', { as }),
    )
    expect([as, read]).toEqual([as, expect.stringContaining(`The server said: ${HIDDEN}`)])
    expect(read).not.toContain('sk-given')
  }
})

test('a program of the person is asked about as an agent', async () => {
  const program: Caller = {
    ...caller(),
    caller: 'program:ada:key:k1',
    principal: { ...ada, credential: 'oauth' } as Principal,
  }
  expect(await services.byPerson(program.principal, 'rename', {})).toBeInstanceOf(Refusal)
  expect((await services.call(program, 'rename', {})).type).toBe('waiting')
  const waiting = await services.waitingFor('ada')
  expect(waiting).toMatchObject([{ caller: 'program:ada:key:k1', service: 'rename' }])
})

/** The person, through the program of this identifier. */
const through = (client: string): Principal => ({
  kind: 'person',
  personId: 'ada',
  credential: 'oauth',
  rights: ['wica'],
  program: `client:${client}`,
})

describe('a person in front of an editor connected through the command line', () => {
  const editor = through(COMMAND_LINE_CLIENT)

  test('allows or refuses one call there, and a program that registered itself never does', async () => {
    expect(await services.call(caller('1'), 'rename', {})).toMatchObject({ type: 'waiting' })
    const other = through('a-program-named-wica-command-line')
    expect(await services.decide(other, caller('1'), { answer: 'allow' })).toBeInstanceOf(Refusal)
    expect(acted).toEqual([])
    expect(await services.decide(editor, caller('1'), { answer: 'allow' })).toEqual({})
    expect(await services.call(caller('1'), 'rename', {})).toMatchObject({ type: 'done' })
    expect(await services.call(caller('2'), 'rename', {})).toMatchObject({ type: 'waiting' })
    const no = { answer: 'deny', reason: 'Not now.' } as const
    expect(await services.decide(editor, caller('2'), no)).toEqual({})
    expect(await services.call(caller('2'), 'rename', {})).toMatchObject({ type: 'refused' })
  })

  test('receives no secret there, and gives none', async () => {
    expect(await services.call(caller('1'), 'new_key', {})).toMatchObject({ type: 'waiting' })
    expect(await services.decide(editor, caller('1'), { answer: 'allow' })).toBeInstanceOf(Refusal)
    set = everything('yolo')
    expect(await services.call(caller('2'), 'give_key', {})).toMatchObject({ type: 'waiting' })
    expect(await services.give(editor, caller('2'), { key: 'sk' })).toBeInstanceOf(Refusal)
    expect(acted).toEqual([])
  })

  test('talks to their agents by hand there, and does nothing else by hand', async () => {
    expect(await services.byPerson(editor, 'talk', {})).toEqual({ did: 1 })
    for (const name of ['rename', 'erase', 'set_rule', 'answer_request'])
      expect(await services.byPerson(editor, name, {})).toBeInstanceOf(Refusal)
    expect(acted.map(({ name }) => name)).toEqual(['talk'])
  })
})
