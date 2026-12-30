// Where each person's agents live in a database of their own, both databases have the rows theirs
// name (ADR 0082): a room is known to the common one, with its person, for as long as it exists.

import { afterEach, beforeEach, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { partedRooms } from '../src/platform/parted-rooms.ts'
import { sqliteAgentsStorage } from '../src/platform/sqlite.ts'
import type { SqliteDatabase, SqliteSyncDatabase } from '../src/storage.ts'
import { knowing } from '../src/known-rows.ts'
import { databases } from './storage.ts'

type Opened = Awaited<ReturnType<typeof databases.sqlite>>
let common: Opened
let own: Opened
beforeEach(async () => {
  common = await databases.sqlite()
  own = await databases.sqlite()
  await knowing(common.db, { people: ['ada', 'bob'], organizations: ['acme'] })
})
afterEach(async () => {
  await common.close()
  await own.close()
})

const parted = () => partedRooms(common.db, own.db as SqliteSyncDatabase, 'ada')
const store = () => parted().storage(sqliteAgentsStorage(own.db)(async () => {})).store
const roomsOf = (db: SqliteDatabase) =>
  db.all<{ id: string; person_id: string }>(sql`select id, person_id from rooms order by id`)

test('a room opened is known to both databases, and to neither once erased', async () => {
  expect((await store().openRoom('garden', 'ada')).ok).toBe(true)
  const garden = [{ id: 'garden', person_id: 'ada' }]
  expect(await roomsOf(common.db)).toEqual(garden)
  expect(await roomsOf(own.db)).toEqual(garden)
  expect((await store().erase(['garden'])).ok).toBe(true)
  expect(await roomsOf(common.db)).toEqual([])
})

test('a room that went to someone else stays theirs when the first one erases it', async () => {
  await store().openRoom('garden', 'ada')
  await common.db.run(sql`update rooms set person_id = 'bob' where id = 'garden'`)
  await store().erase(['garden'])
  expect(await roomsOf(common.db)).toEqual([{ id: 'garden', person_id: 'bob' }])
})

test('the common database learns the rooms made before it had any, however many', async () => {
  const many = Array.from({ length: 120 }, (_, at) => `room-${String(at).padStart(3, '0')}`)
  await knowing(own.db, { rooms: Object.fromEntries(many.map((id) => [id, 'ada'])) })
  expect((await parted().meet()).ok).toBe(true)
  expect((await roomsOf(common.db)).map(({ id }) => id)).toEqual(many)
  expect((await parted().meet()).ok).toBe(true)
  expect(await roomsOf(common.db)).toHaveLength(120)
})

const place = (members: readonly string[]) =>
  ({ kind: 'channel', members, host: null, between: false, replies: 0, held: null }) as const

test('a channel takes an agent another database has, and none that is nowhere', async () => {
  const kept = parted().storage(sqliteAgentsStorage(own.db, true)(async () => {})).store
  await knowing(common.db, { rooms: { his: 'bob' } })
  const channel = {
    id: 'garden',
    owner: 'ada',
    organizationId: null,
    agent: 'channel',
    madeBy: null,
    title: 'Garden',
    instructions: '',
    model: null,
    reasoning: null,
    toolMode: 'fixed',
    stopped: false,
    webhookToken: null,
    rewrites: 0,
    branch: 0,
    branches: [],
    earlier: [],
    grants: { connector: [], machine: [], skill: [], model: [] },
    toolsChanged: false,
    folder: null,
    favorite: false,
    hidden: false,
    sheet: null,
    look: null,
    createdAt: new Date(0),
    deletedAt: null,
    place: place(['his', 'nobody']),
  } as const
  expect((await kept.createConversation(channel)).ok).toBe(false)
  expect((await kept.createConversation({ ...channel, place: place(['his']) })).ok).toBe(true)
  const change = (members: readonly string[]) =>
    kept.updateConversation(channel.id, { place: place(members) })
  expect((await change(['his', 'nobody'])).ok).toBe(false)
  // One erased since leaves by the next change, which its absence does not refuse.
  await common.db.run(sql`delete from rooms where id = 'his'`)
  expect((await change(['his'])).ok).toBe(true)
  expect((await change([])).ok).toBe(true)
})
