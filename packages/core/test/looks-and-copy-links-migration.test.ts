// A Wica whose last migration is 0055, or 0056 when it already had people together (ADR 0082), opens
// with all it held once its tables have a place for looks (ADR 0108) and for the links that give a
// copy (ADR 0109), and both can then be written.

import { expect, setDefaultTimeout, test } from 'bun:test'
import { FIRST } from '../src/look/port.ts'
import { giftStore } from '../src/gifts/adapters/store.ts'
import { postgresAgentsStorage } from '../src/platform/postgres.ts'
import { sqliteAgentsStorage } from '../src/platform/sqlite.ts'
import type { PostgresDatabase, SqliteSyncDatabase } from '../src/storage.ts'
import { type Rows, upgraded } from './fixtures/older-wica.ts'

// Starting D1 takes longer than Bun's five seconds on a busy computer.
setDefaultTimeout(60_000)

const at = Date.UTC(2026, 11, 1)
const conversation = (id: string, agent: string, place: object | null = null) => ({
  id,
  owner: 'ada',
  agent,
  title: id,
  place: place === null ? null : JSON.stringify(place),
  instructions: '',
  tool_mode: 'fixed',
  stopped: 0,
  created_at: at,
  memory: '',
  queue_seq: 0,
  stop_requested: 0,
})
const HELD: Rows = {
  people: [
    { id: 'ada', name: 'Ada', created_at: at },
    { id: 'bob', name: 'Bob', created_at: at },
  ],
  rooms: ['garden', 'taxes', 'both'].map((id) => ({ id, person_id: 'ada' })),
  conversations: [
    conversation('garden', 'agent'),
    conversation('taxes', 'agent'),
    conversation('both', 'channel', { kind: 'channel', between: false, replies: 0, held: null }),
  ],
  channel_members: [
    { channel_id: 'both', agent_id: 'taxes', position: 0, host: 0 },
    { channel_id: 'both', agent_id: 'garden', position: 1, host: 1 },
  ],
  agent_access: [
    {
      agent_id: 'garden',
      person_id: 'bob',
      level: 'use',
      given_by: 'ada',
      given_at: at,
      from_access: 0,
    },
  ],
  notes: [
    { room_id: 'garden', path: 'roses.md', text: 'Red.', links: '[]', version: 1, updated_at: at },
  ],
}
/** The same as the migration 0056 left it, with what only it has a place for. */
const TOGETHER: Rows = {
  ...HELD,
  channel_members: HELD['channel_members']!.map(({ host: _host, ...member }) => member),
  blocks: [{ person_id: 'bob', blocked_id: 'ada', since: at }],
  notes: HELD['notes']!.map((note) => ({ ...note, asked_by: '["bob"]' })),
}

for (const [last, rows] of [
  [55, HELD],
  [56, TOGETHER],
] as const)
  for (const [dialect, open] of Object.entries(upgraded))
    test(`a Wica that stopped at 00${last} opens on ${dialect} with all it held`, async () => {
      const { db, query, close } = await open(rows, last)
      for (const [table, held] of Object.entries(rows))
        expect([table, await query(`SELECT * FROM "${table}"`)]).toMatchObject([
          table,
          { length: held.length },
        ])
      expect(await query('SELECT text, asked_by FROM notes')).toEqual([
        { text: 'Red.', asked_by: last === 56 ? '["bob"]' : null },
      ])
      expect(await query('SELECT id FROM conversations WHERE look IS NOT NULL')).toEqual([])

      const gifts = giftStore(db)
      const gift = {
        id: 'gift',
        token: 'token',
        agentId: 'garden',
        madeBy: 'ada',
        parts: { name: 'Garden', about: '', instructions: '', skills: null, needs: [], look: null },
        createdAt: new Date(at),
      }
      expect(await gifts.make(gift, 9)).toEqual({ ok: true, value: true })
      expect(await gifts.byToken('token')).toEqual({ ok: true, value: gift })
      // On Cloudflare the conversations are in the SQLite of each person's object, never in D1.
      if (dialect !== 'd1') {
        const { store } = (
          dialect === 'postgres'
            ? postgresAgentsStorage(db as PostgresDatabase)
            : sqliteAgentsStorage(db as SqliteSyncDatabase)
        )(async () => {})
        const look = { ...FIRST, revision: 1 }
        expect(await store.writeLook('garden', look, 0)).toMatchObject({
          ok: true,
          value: { look },
        })
        expect(await store.conversation('taxes')).toMatchObject({ ok: true, value: { look: null } })
      }
      await close()
    })
