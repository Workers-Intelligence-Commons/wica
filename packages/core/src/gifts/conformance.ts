import { describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { withCast } from '../known-rows.ts'
import {
  type ConformanceDatabases,
  type PostgresDatabase,
  rowsFrom,
  type SqliteDatabase,
} from '../storage.ts'
import { giftStore } from './adapters/store.ts'
import type { Gift } from './port.ts'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute))
const gift = (over: Partial<Gift> = {}): Gift => ({
  id: 'g1',
  token: 't1',
  agentId: 'a1',
  madeBy: 'ada',
  parts: {
    name: 'Garden',
    about: 'Plans “what to sow”.',
    instructions: 'Speak of plants.\n\nNever of the weather.',
    skills: ['s1'],
    look: null,
    needs: ['Calendar'],
  },
  createdAt: at(1),
  ...over,
})

const on =
  (open: () => Promise<{ db: PostgresDatabase | SqliteDatabase; close: () => Promise<void> }>) =>
  async () => {
    const { db, close } = await open()
    return { store: giftStore(db), db, close }
  }

/** Runs the behavior `GiftStore` promises against every database it is on (ADR 0109). */
export function giftStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare, {
    people: ['ada', 'bob', 'cy'],
    rooms: { a1: 'ada', a2: 'ada', b1: 'bob' },
  })
  const adapters = {
    postgres: on(databases.postgres),
    sqlite: on(databases.sqlite),
    d1: on(databases.d1),
  }
  for (const [name, open] of Object.entries(adapters))
    describe(`GiftStore on ${name}`, () => {
      test('gives back what left as it was, by what the address holds', async () => {
        const { store, close } = await open()
        const every = gift({ id: 'g2', token: 't2', parts: { ...gift().parts, skills: null } })
        expect(value(await store.make(gift(), 9))).toBe(true)
        expect(value(await store.make(every, 9))).toBe(true)
        expect(value(await store.byToken('t1'))).toEqual(gift())
        expect(value(await store.byToken('t2'))).toEqual(every)
        expect(value(await store.byToken('g1'))).toBeNull()
        await close()
      })

      test('lists those each person made, the oldest first', async () => {
        const { store, close } = await open()
        value(await store.make(gift({ id: 'g2', token: 't2', createdAt: at(2) }), 9))
        value(await store.make(gift({ agentId: 'a2' }), 9))
        value(await store.make(gift({ id: 'g3', token: 't3', agentId: 'b1', madeBy: 'bob' }), 9))
        expect(value(await store.of('ada')).map(({ id }) => id)).toEqual(['g1', 'g2'])
        expect(value(await store.of('bob')).map(({ id }) => id)).toEqual(['g3'])
        await close()
      })

      test('keeps none beyond the most, nor for a Wicamarade nobody knows', async () => {
        const { store, close } = await open()
        expect(value(await store.make(gift(), 1))).toBe(true)
        expect(value(await store.make(gift({ id: 'g2', token: 't2' }), 1))).toBe(false)
        expect(value(await store.make(gift({ id: 'g3', token: 't3', agentId: 'a2' }), 1))).toBe(
          true,
        )
        expect(await store.make(gift({ id: 'g4', token: 't4', agentId: 'gone' }), 9)).toMatchObject(
          { ok: false, failure: { _tag: 'NotFound' } },
        )
        await close()
      })

      test('is cut by whoever made it alone, and gives nothing from then on', async () => {
        const { store, close } = await open()
        value(await store.make(gift(), 9))
        expect(value(await store.cut('bob', 'g1'))).toBe(false)
        expect(value(await store.opensTo('g1', null))).toBe(true)
        expect(value(await store.cut('ada', 'g1'))).toBe(true)
        expect(value(await store.cut('ada', 'g1'))).toBe(false)
        expect(value(await store.byToken('t1'))).toBeNull()
        expect(value(await store.opensTo('g1', null))).toBe(false)
        await close()
      })

      test('opens to nobody one of the two blocked, nor while its maker is deactivated', async () => {
        const { store, db, close } = await open()
        value(await store.make(gift(), 9))
        value(await store.make(gift({ id: 'g2', token: 't2', agentId: 'b1', madeBy: 'bob' }), 9))
        const now = 'run' in db ? sql`0` : sql`now()`
        await rowsFrom(
          db,
          sql`insert into blocks (person_id, blocked_id, since) values ('ada', 'bob', ${now}) returning person_id`,
        )
        expect(value(await store.opensTo('g1', 'bob'))).toBe(false)
        expect(value(await store.opensTo('g2', 'ada'))).toBe(false)
        expect(value(await store.opensTo('g1', 'cy'))).toBe(true)
        await rowsFrom(
          db,
          sql`update people set deactivated_at = ${now} where id = 'ada' returning id`,
        )
        expect(value(await store.opensTo('g1', 'cy'))).toBe(false)
        expect(value(await store.opensTo('g1', null))).toBe(false)
        await close()
      })

      test('goes with the Wicamarade it was made from', async () => {
        const { store, db, close } = await open()
        value(await store.make(gift(), 9))
        await rowsFrom(db, sql`delete from rooms where id = 'a1' returning id`)
        expect(value(await store.byToken('t1'))).toBeNull()
        await close()
      })

      test('says that its storage does not answer', async () => {
        const { store, close } = await open()
        await close()
        expect(await store.of('ada')).toMatchObject({
          ok: false,
          failure: { _tag: 'StorageUnavailable' },
        })
      })
    })
}
