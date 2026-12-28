// A Wica the code of 9405ece wrote opens after the migration with everything it held, each thing
// with its owner and with those it was shared with, and nobody can do more than before (ADR 0082).

import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test'
import { conversationResource } from '../src/agents/port.ts'
import { postgresAgentStore } from '../src/agents/adapters/postgres/store.ts'
import { sqliteAgentStore } from '../src/agents/adapters/sqlite/store.ts'
import { type Action, asPerson, type Resource } from '../src/authz/port.ts'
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
  })
