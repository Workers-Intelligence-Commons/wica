// A Wica of the code of b3ca4636, whose last migration is 0055, opens once what says who asked
// (ADR 0082) and what lets people find each other (ADR 0085, 0087) have their place in its tables:
// everything it held is there, each access opens what it opened, and everyone gets a username.

import { expect, setDefaultTimeout, test } from 'bun:test'
import { postgresAuthStores } from '../src/auth/adapters/postgres/store.ts'
import { sqliteAuthStores } from '../src/auth/adapters/sqlite/store.ts'
import { contactStore } from '../src/contacts/adapters/store.ts'
import { usernames } from '../src/contacts/people.ts'
import { postgresAgentsStorage, postgresPorts } from '../src/platform/postgres.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../src/platform/sqlite.ts'
import type { PostgresDatabase, SqliteDatabase, SqliteSyncDatabase } from '../src/storage.ts'
import { type Rows, upgraded } from './fixtures/older-wica.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

const at = Date.UTC(2026, 11, 1)
const conversation = (id: string, agent: string, title: string, place: object | null = null) => ({
  id,
  owner: 'ada',
  agent,
  title,
  place: place === null ? null : JSON.stringify(place),
  instructions: '',
  tool_mode: 'fixed',
  stopped: 0,
  created_at: at,
  memory: '',
  queue_seq: 0,
  stop_requested: 0,
})
const access = { person_id: 'bob', given_by: 'ada', given_at: at, from_access: 0 }
const HELD: Rows = {
  people: [
    { id: 'ada', name: 'Sam Petit', created_at: at },
    { id: 'bob', name: 'Sam Petit', created_at: at + 1000 },
  ],
  rooms: ['garden', 'taxes', 'both'].map((id) => ({ id, person_id: 'ada' })),
  conversations: [
    conversation('garden', 'agent', 'Garden'),
    conversation('taxes', 'agent', 'Taxes'),
    conversation('both', 'channel', 'Both', {
      kind: 'channel',
      between: false,
      replies: 3,
      held: null,
    }),
  ],
  channel_members: [
    { channel_id: 'both', agent_id: 'taxes', position: 0, host: 0 },
    { channel_id: 'both', agent_id: 'garden', position: 1, host: 1 },
  ],
  agent_access: [{ agent_id: 'garden', level: 'use', ...access }],
  channel_access: [{ channel_id: 'both', level: 'see', ...access }],
  notes: [
    { room_id: 'garden', path: 'roses.md', text: 'Red.', links: '[]', version: 1, updated_at: at },
  ],
  machine_background_calls: [
    {
      conversation_id: 'garden',
      call_id: 'call',
      owner: 'ada',
      tool: 'run_command',
      input: '{}',
      deadline: at,
      created_at: at,
    },
  ],
}

for (const [dialect, open] of Object.entries(upgraded))
  test(`a Wica of before opens on ${dialect} with all it held`, async () => {
    const { db, query, close } = await open(HELD, 55)
    for (const [table, held] of Object.entries(HELD))
      expect([table, (await query(`SELECT * FROM "${table}"`)).length]).toEqual([
        table,
        held.length,
      ])
    // Nobody asked for what was there but its owner.
    for (const table of ['notes', 'machine_background_calls'])
      expect(await query(`SELECT asked_by FROM "${table}"`)).toEqual([{ asked_by: null }])

    const isPostgres = dialect === 'postgres'
    const ports = isPostgres
      ? postgresPorts(db as PostgresDatabase)
      : sqlitePorts(db as SqliteDatabase)
    // On Cloudflare the conversations are in the SQLite of each person's object, never in D1.
    if (dialect !== 'd1') {
      const { store } = (
        isPostgres
          ? postgresAgentsStorage(db as PostgresDatabase)
          : sqliteAgentsStorage(db as SqliteSyncDatabase)
      )(async () => {})
      expect(await store.conversation('both')).toMatchObject({
        ok: true,
        value: { place: { members: ['taxes', 'garden'], replies: 3 } },
      })
    }
    const shared = await ports.access.sharedWith({ personId: 'bob', organizationIds: [] })
    if (!shared.ok) throw new Error('unread')
    expect(shared.value.map(({ kind, id, level }) => `${kind} ${id} ${level}`).toSorted()).toEqual([
      'agent garden use',
      'channel both see',
    ])

    const auth = isPostgres
      ? postgresAuthStores(db as PostgresDatabase)
      : sqliteAuthStores(db as SqliteDatabase)
    const names = usernames({
      store: contactStore(db),
      people: auth.people,
      now: () => new Date(at),
    })
    const given = await names.of(['ada', 'bob'])
    expect(given.ok && Object.fromEntries(given.value)).toEqual({ ada: 'sam', bob: 'sam-petit' })
    await close()
  })
