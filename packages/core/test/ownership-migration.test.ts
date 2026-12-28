// A Wica the code of 9405ece wrote opens after the migration with everything it held, each thing
// with its owner and with those it was shared with, and nobody can do more than before (ADR 0082).

import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'
import { conversationResource } from '../src/agents/port.ts'
import { postgresAgentStore } from '../src/agents/adapters/postgres/store.ts'
import { sqliteAgentStore } from '../src/agents/adapters/sqlite/store.ts'
import { type Action, asPerson, type Resource } from '../src/authz/port.ts'
import { decidePermission } from '@workers-intelligence-commons/harness/permissions'
import {
  CONNECTOR_TOOL_META,
  deciding,
  MACHINE_TOOL_META,
  type PermissionCall,
} from '../src/permissions/deciding.ts'
import type { Asker } from '../src/permissions/port.ts'
import type { ToolRule } from '../src/platform/earlier-rules.ts'
import { connectorResource } from '../src/connectors/port.ts'
import { machineResource } from '../src/machines/port.ts'
import { postgresPorts } from '../src/platform/postgres.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { skillResource } from '../src/skills/port.ts'
import type { PostgresDatabase, SqliteDatabase, SqliteSyncDatabase } from '../src/storage.ts'
import { postgresSyncLog } from '../src/sync/adapters/postgres/log.ts'
import { sqliteSyncLog } from '../src/sync/adapters/sqlite/log.ts'
import { OLDER, type Upgraded, upgraded } from './fixtures/older-wica.ts'

const opened: Upgraded[] = []
// Bob's months as an admin have an end.
beforeEach(() => void setSystemTime(new Date('2026-12-28T00:00:00Z')))
afterEach(async () => {
  setSystemTime()
  for (const { close } of opened.splice(0)) await close()
})

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(Bun.inspect(result.failure))
  return result.value
}

/**
 * Who used and who managed each thing on 9405ece, by the rule of ADR 0040. Ada holds the first
 * three and administers this Wica and Acme, Cy is an admin of Acme, Bob a member who is
 * its admin for some months, and Dee a viewer, who only reads. A machine of Acme or of this Wica did not exist.
 */
const BEFORE: Readonly<Record<string, { readonly use: string[]; readonly manage: string[] }>> = {
  mine: { use: ['ada'], manage: ['ada'] },
  shown: { use: ['ada', 'bob', 'cy'], manage: ['ada'] },
  everyones: { use: ['ada', 'bob', 'cy', 'dee'], manage: ['ada'] },
  acmes: { use: ['ada', 'bob', 'cy'], manage: ['ada', 'bob', 'cy'] },
  wicas: { use: ['ada', 'bob', 'cy', 'dee'], manage: ['ada'] },
}

const PLACED = (kind: string) => Object.keys(BEFORE).map((place) => `${kind}-${place}`)
const callsAt = (place: string) =>
  ['one', 'two'].flatMap((it) => [`${place}_${it}__search`, `${place}_${it}__write`])

/** From the strictest. */
const STRICT = ['no', 'ask', 'yolo'] as const
const ASKERS: Readonly<Record<string, Asker>> = {
  'adas-agent': { personId: 'ada', organizationId: null, agentId: 'adas-agent' },
  'acmes-agent': { personId: 'ada', organizationId: 'acme', agentId: 'acmes-agent' },
  'bobs-agent': { personId: 'bob', organizationId: 'acme', agentId: 'bobs-agent' },
  'the key k1': { personId: 'ada', organizationId: null, program: { kind: 'key', id: 'k1' } },
  'the key k2': { personId: 'ada', organizationId: null, program: { kind: 'key', id: 'k2' } },
}
const CALLS: Readonly<Record<string, PermissionCall & { readonly reads?: boolean }>> = {
  ...Object.fromEntries(
    Object.keys(BEFORE).flatMap((place) =>
      ['one', 'two'].flatMap((account) =>
        ['search', 'write'].map((action) => {
          const tool = `${place}_${account}__${action}`
          const meta = { ...CONNECTOR_TOOL_META, connector: `connector-${place}` }
          return [tool, { tool, input: {}, meta }]
        }),
      ),
    ),
  ),
  ...Object.fromEntries(
    ['run_command', 'write_file', 'read_file'].map((action) => {
      const [tool, input] = [`machines__${action}`, { machine: 'machine-mine' }]
      return [tool, { tool, input, meta: MACHINE_TOOL_META, reads: action === 'read_file' }]
    }),
  ),
  ...Object.fromEntries(
    ['rename_person', 'send_to_conversation', 'set_theme'].map((tool) => [
      tool,
      { tool, input: {}, meta: {} },
    ]),
  ),
}

const storedRules = (table: string, key: string, id: string) =>
  OLDER[table]?.find((row) => row[key] === id)?.rules as string | null | undefined

/** The answer of 9405ece: each level's first rule that matches, and the strictest of the levels. */
function before(asker: Asker, { tool, input, meta }: PermissionCall, reads = false) {
  const levels = [
    storedRules('permission_rules', 'level', 'instance'),
    asker.organizationId === null
      ? null
      : storedRules('permission_rules', 'level', `organization:${asker.organizationId}`),
    storedRules('agent_person_settings', 'person_id', asker.personId),
    asker.agentId === undefined ? null : storedRules('conversations', 'id', asker.agentId),
  ]
  const program = asker.program?.kind === 'key' ? `key:${asker.program.id}` : undefined
  const answers = levels.flatMap((rules) => {
    const applying = (JSON.parse(rules ?? '[]') as ToolRule[]).filter((rule) =>
      program === undefined
        ? rule.program === undefined
        : rule.program === program || (rule.program === undefined && rule.onlyAgents !== true),
    )
    const { answer } = decidePermission(
      { rules: applying, otherwise: { answer: 'pending' }, decidedBy: 'nobody' },
      {
        conversationId: asker.agentId ?? 'c',
        callId: 'c',
        tool,
        input,
        meta,
        mode: 'awaited',
        annotations: { readOnlyHint: reads },
      } as never,
    ) as { answer: 'allow' | 'pending' | 'deny'; decidedBy: string }
    const matched = applying.some(({ tool: pattern }) =>
      [pattern ?? '*'].flat().some((it) => new Bun.Glob(it).match(tool)),
    )
    return matched ? [({ allow: 'yolo', pending: 'ask', deny: 'no' } as const)[answer]] : []
  })
  return (
    answers.toSorted((a, b) => STRICT.indexOf(a) - STRICT.indexOf(b))[0] ?? (reads ? 'yolo' : 'ask')
  )
}
const PEOPLE = ['ada', 'bob', 'cy', 'dee']

for (const name of ['sqlite', 'd1', 'postgres'] as const)
  describe(`a Wica of 9405ece upgraded on ${name}`, () => {
    async function open() {
      const wica = await upgraded[name]()
      opened.push(wica)
      const ports =
        name === 'postgres'
          ? postgresPorts(wica.db as PostgresDatabase)
          : sqlitePorts(wica.db as SqliteDatabase)
      const agents =
        name === 'postgres'
          ? postgresAgentStore(wica.db as PostgresDatabase, postgresSyncLog)
          : sqliteAgentStore(wica.db as SqliteSyncDatabase, sqliteSyncLog)
      const may = async (action: Action, resource: Resource) => {
        const able: string[] = []
        for (const person of PEOPLE)
          if (value(await ports.authorization.may(asPerson(person), action, resource)))
            able.push(person)
        return able
      }
      return { ...wica, ports, agents, may }
    }

    test('holds every row it held, and each one names rows that exist', async () => {
      const { query } = await open()
      const lost: string[] = []
      for (const [table, rows] of Object.entries(OLDER)) {
        const now = await query(`SELECT * FROM "${table}"`)
        if (now.length < rows.length) lost.push(`${table}: ${rows.length} → ${now.length}`)
      }
      expect(lost).toEqual([])
      if (name !== 'postgres') expect(await query('PRAGMA foreign_key_check')).toEqual([])
    })

    test('lets each person use and manage what they did, and nothing more', async () => {
      const { ports, may } = await open()
      for (const [place, { use, manage }] of Object.entries(BEFORE)) {
        const connector = value(await ports.connectors.get(`connector-${place}`))
        const skill = value(await ports.skills.get(`skill-${place}`))
        const machine = value(await ports.machines.machine(`machine-${place}`))
        if (connector === null || skill === null) throw new Error(`${place} is gone`)
        const things = [
          ['connector', connectorResource(connector)],
          ['skill', skillResource(skill)],
          ...(machine === null ? [] : [['machine', machineResource(machine)] as const]),
        ] as const
        for (const [kind, resource] of things)
          expect({
            [`${kind}-${place}`]: {
              use: await may(`${kind}.use`, resource),
              manage: await may(`${kind}.manage`, resource),
            },
          }).toEqual({ [`${kind}-${place}`]: { use, manage } })
      }
    })

    // On Cloudflare the conversations are in the SQLite of each person's object, never in D1.
    const inOneDatabase = test.skipIf(name === 'd1')
    inOneDatabase('leaves each conversation to its own person', async () => {
      const { agents, may } = await open()
      const owners = { 'acmes-agent': ['ada'], 'bobs-agent': ['bob'], channel: ['ada'] }
      for (const [id, people] of Object.entries(owners)) {
        const conversation = value(await agents.conversation(id))
        if (conversation === null) throw new Error(`${id} is gone`)
        expect(await may('conversation.see', conversationResource(conversation))).toEqual(people)
      }
    })

    test('shares each thing in rows that say with whom, for use and no further', async () => {
      const { ports } = await open()
      const given = async (kind: 'connector' | 'skill' | 'machine', id: string) =>
        value(await ports.access.of(kind, id)).map(({ to, level }) => ({ to, level }))
      const acme = { to: { kind: 'organization', organizationId: 'acme' }, level: 'use' }
      for (const kind of ['connector', 'skill', 'machine'] as const) {
        expect(await given(kind, `${kind}-mine`)).toEqual([])
        expect(await given(kind, `${kind}-shown`)).toEqual([acme] as never)
        expect(await given(kind, `${kind}-everyones`)).toEqual([
          { to: { kind: 'everyone' }, level: 'use' },
        ])
      }
    })

    inOneDatabase(
      'keeps a guest with their conversation, now a person like any other',
      async () => {
        const { ports, agents, may } = await open()
        const room = value(await agents.conversation('quick-guest'))
        if (room === null) throw new Error("the guest's conversation is gone")
        expect(value(await ports.auth.people.isGuest(room.owner))).toBe(true)
        expect(value(await ports.auth.people.get(room.owner))).not.toBeNull()
        const talks = { ...conversationResource(room) }
        const guest = asPerson(room.owner)
        expect(value(await ports.authorization.may(guest, 'conversation.talk', talks))).toBe(true)
        expect(await may('conversation.see', talks)).toEqual([])
      },
    )

    test('answers each call as before or more strictly, for agents and programs', async () => {
      const { ports } = await open()
      const { decide } = deciding({
        store: ports.permissions,
        machineOf: async (_person, machine) => ({ ok: true, value: machine }),
      })
      const now: Record<string, string> = {}
      for (const [asks, asker] of Object.entries(ASKERS))
        for (const [call, { reads, ...request }] of Object.entries(CALLS)) {
          const given = value(await decide(asker, request, reads ? 'yolo' : 'ask'))
          const was = before(asker, request, reads)
          expect([asks, call, was, STRICT.indexOf(given.answer) <= STRICT.indexOf(was)]).toEqual([
            asks,
            call,
            was,
            true,
          ])
          if (given.answer !== was) now[`${asks}: ${call}`] = `${was} → ${given.answer}`
        }
      const stricter = [
        // An answer that ended, or one for a single account, is none.
        ...['adas-agent', 'the key k1', 'the key k2'].flatMap((asks) =>
          callsAt('acmes').map((call) => `${asks}: ${call}`),
        ),
        'adas-agent: mine_one__search',
        // What a person let everything do no longer lets a program they named nothing for do it.
        ...['rename_person', ...callsAt('wicas')].map((call) => `the key k2: ${call}`),
      ]
      expect(now).toEqual(Object.fromEntries(stricter.map((it) => [it, 'yolo → ask'])))
    })

    test('gives each Wicamarade what it had, without what was given for a time', async () => {
      const { ports } = await open()
      const given = value(await ports.grants.of(['adas-agent', 'acmes-agent', 'nothing-agent']))
      expect(given.get('adas-agent')).toEqual({
        connector: PLACED('connector').toSorted(),
        machine: null,
        skill: null,
        model: null,
      })
      expect(given.get('acmes-agent')).toEqual({
        connector: ['connector-acmes'],
        machine: ['machine-shown', 'endpoint-mine'],
        skill: ['skill-mine'],
        model: ['person:ada/anthropic', 'person:ada/server-mine'],
      })
      // One that was given nothing has no row.
      expect(given.has('nothing-agent')).toBe(false)
    })
  })
