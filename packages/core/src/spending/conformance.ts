import { describe, expect, test } from 'bun:test'
import { sql } from 'drizzle-orm'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases, PostgresDatabase, SqliteDatabase } from '../storage.ts'
import { rowsFrom } from '../storage.ts'
import { spendingStore } from './adapters/store.ts'
import { type Held, HELD_MS, NO_TOKENS, type SpendingStore } from './port.ts'

const NOW = new Date('2026-12-29T12:00:00Z')
const DECEMBER = new Date('2026-12-01T00:00:00Z')
const ADA = { kind: 'person', personId: 'ada' } as const
const ACME = { kind: 'organization', organizationId: 'acme' } as const
const INSTANCE = { kind: 'instance' } as const

const value = <A>(result: { ok: true; value: A } | { ok: false }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result.value
}

/** What the guards count of each scope. */
const counted = async (store: SpendingStore, scopes: Parameters<SpendingStore['taken']>[0]) =>
  value(await store.taken(scopes, NOW)).map(({ spent, held }) => spent + held)

let made = 0
const call = (change: Partial<Held> = {}): Held => ({
  id: `call${++made}`,
  at: NOW,
  payer: ADA,
  personId: 'ada',
  askedBy: 'ada',
  roomId: 'a1',
  budgetId: 'a1',
  usedFor: 'wicamarade',
  bankId: null,
  provider: 'openai',
  model: 'openai/luna',
  kind: 'amount',
  amount: 10,
  ...change,
})

type Db = PostgresDatabase | SqliteDatabase

/** A bank of Ada holding `amount`, of which each person spends at most `perPerson`. */
async function bank(db: Db, amount: number, perPerson: number | null = null) {
  const at = 'run' in db ? sql`0` : sql`now()`
  await rowsFrom(db, sql`insert into rooms (id, person_id) values ('bank', 'ada') returning id`)
  await rowsFrom(
    db,
    sql`insert into banks (id, person_id, name, provider, amount, per_person, step, created_at)
      values ('bank', 'ada', 'Friends', 'openai', ${amount}, ${perPerson}, ${amount}, ${at}) returning id`,
  )
}

/** Runs the behavior `SpendingStore` promises against every adapter of the port. */
export function spendingConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
  for (const name of ['postgres', 'sqlite', 'd1'] as const) {
    const on = async (run: (store: SpendingStore, db: Db) => Promise<void>) => {
      const { db, close } = await databases[name]()
      try {
        await run(spendingStore(db), db)
      } finally {
        await close()
      }
    }
    const days = Array.from({ length: 32 }, (_, i) => new Date(DECEMBER.getTime() + i * 86_400_000))

    describe(`SpendingStore on ${name}`, () => {
      test('a call counts at the most it can cost, then at what it cost', () =>
        on(async (store) => {
          const held = call({ amount: 500 })
          value(await store.hold(held, []))
          expect(await counted(store, [{ scope: { payer: ADA } }])).toEqual([500])
          // Nobody is shown a price that is not known yet.
          expect(value(await store.sums({ payer: ADA }, days, NOW))).toEqual([])
          const tokens = { input: 3, output: 4, cacheRead: 5, cacheWrite: 6 }
          value(await store.settle(held.id, { amount: 120, tokens }))
          // What is settled is not settled again.
          value(await store.settle(held.id, { amount: 1, tokens }))
          value(await store.release(held.id))
          expect(await counted(store, [{ scope: { payer: ADA } }])).toEqual([120])
          expect(value(await store.sums({ payer: ADA }, days, NOW))).toEqual([
            {
              provider: 'openai',
              model: 'openai/luna',
              kind: 'amount',
              usedFor: 'wicamarade',
              personId: 'ada',
              roomId: 'a1',
              day: 28,
              amount: 120,
              calls: 1,
              estimates: 0,
              ...tokens,
              seconds: 0,
              characters: 0,
            },
          ])
        }))

      test('says what is spent apart from what is held, and for whom a key pays now', () =>
        on(async (store) => {
          const done = call({ amount: 5 })
          value(await store.hold(done, []))
          value(await store.settle(done.id, { amount: 5, tokens: NO_TOKENS }))
          value(await store.hold(call({ amount: 7, personId: 'bob' }), []))
          value(await store.hold(call({ amount: 9, payer: ACME, personId: 'eve' }), []))
          const scopes = [{ scope: { payer: ADA } }]
          expect(value(await store.taken(scopes, NOW))).toEqual([{ spent: 5, held: 7 }])
          const later = new Date(NOW.getTime() + HELD_MS + 1)
          expect(value(await store.taken(scopes, later))).toEqual([{ spent: 12, held: 0 }])
          expect(value(await store.underWay(ADA))).toEqual(['bob'])
        }))

      test('a call of the voice says its seconds or its characters', () =>
        on(async (store) => {
          for (const units of [{ seconds: 40 }, { characters: 900 }, { seconds: 20 }]) {
            const held = call({ amount: 10, usedFor: 'voice' })
            value(await store.hold(held, []))
            value(await store.settle(held.id, { amount: 7, tokens: NO_TOKENS, ...units }))
          }
          const [sum] = value(await store.sums({ payer: ADA }, days, NOW))
          expect(sum).toMatchObject({ amount: 21, calls: 3, seconds: 60, characters: 900 })
        }))

      test('a call that never left gives its place back', () =>
        on(async (store) => {
          const held = call()
          value(await store.hold(held, [{ scope: { payer: ADA }, limit: 10 }]))
          value(await store.release(held.id))
          expect((await store.hold(call(), [{ scope: { payer: ADA }, limit: 10 }])).ok).toBe(true)
        }))

      test('calls of the same instant never pass a limit together', () =>
        on(async (store) => {
          const guards = [{ scope: { payer: ADA }, since: DECEMBER, limit: 35 }]
          const all = await Promise.all(
            Array.from({ length: 12 }, () => store.hold(call(), guards)),
          )
          expect(all.filter(({ ok }) => ok)).toHaveLength(3)
          expect(all.find(({ ok }) => !ok)).toEqual({ ok: false, failure: { _tag: 'NoRoom' } })
        }))

      test('a limit counts only the key, the person, the Wicamarade and the time it names', () =>
        on(async (store) => {
          const before = new Date('2026-11-30T23:59:59Z')
          for (const it of [
            call({ amount: 1 }),
            call({ amount: 2, payer: ACME }),
            call({ amount: 4, payer: INSTANCE, personId: 'bob' }),
            call({ amount: 8, at: before }),
            call({ amount: 16, budgetId: 'a2' }),
            call({ amount: 32, payer: INSTANCE }),
          ])
            value(await store.hold(it, []))
          const since = DECEMBER
          expect(
            await counted(store, [
              { scope: { payer: ADA }, since },
              { scope: { payer: ACME }, since },
              { scope: { payer: INSTANCE }, since },
              { scope: { payer: INSTANCE, personId: 'bob' }, since },
              { scope: { payer: ADA, budgetId: 'a1' }, since },
              { scope: { payer: ADA } },
            ]),
          ).toEqual([17, 2, 36, 4, 1, 25])
        }))

      test('a bank is never spent beyond what it holds, however many ask at once', () =>
        on(async (store, db) => {
          await bank(db, 100)
          const spend = (amount: number) => store.hold(call({ bankId: 'bank', amount }), [])
          const all = await Promise.all(Array.from({ length: 20 }, () => spend(30)))
          expect(all.filter(({ ok }) => ok)).toHaveLength(3)
          expect((await spend(11)).ok).toBe(false)
          expect((await spend(10)).ok).toBe(true)
          // Credit is there for the very next call.
          await rowsFrom(db, sql`update banks set amount = 130 returning id`)
          expect((await spend(30)).ok).toBe(true)
          await rowsFrom(db, sql`delete from rooms where id = 'bank' returning id`)
          expect((await spend(0)).ok).toBe(false)
          // What was spent stays for whoever paid it.
          expect(await counted(store, [{ scope: { payer: ADA } }])).toEqual([130])
        }))

      test('each person spends of a bank no more than their own limit', () =>
        on(async (store, db) => {
          await bank(db, 1000, 50)
          const spend = (personId: string, amount: number) =>
            store.hold(call({ bankId: 'bank', personId, amount }), [])
          expect((await spend('bob', 50)).ok).toBe(true)
          expect((await spend('bob', 1)).ok).toBe(false)
          expect((await spend('eve', 50)).ok).toBe(true)
          await rowsFrom(
            db,
            sql`insert into bank_people (bank_id, person_id, extra) values ('bank', 'bob', 20) returning person_id`,
          )
          expect((await spend('bob', 20)).ok).toBe(true)
          expect((await spend('bob', 1)).ok).toBe(false)
        }))

      test('a place that nobody gave back is read as an estimate, and still counts', () =>
        on(async (store) => {
          value(await store.hold(call({ amount: 70 }), []))
          const later = new Date(NOW.getTime() + HELD_MS + 1)
          expect(value(await store.sums({ payer: ADA }, days, later))).toMatchObject([
            { amount: 70, estimates: 1 },
          ])
        }))

      test('days follow the clock of whoever reads, also when it changes', () =>
        on(async (store) => {
          // In Paris, 29 March 2026 has 23 hours.
          const paris = [
            '2026-03-27T23:00:00Z',
            '2026-03-28T23:00:00Z',
            '2026-03-29T22:00:00Z',
            '2026-03-30T22:00:00Z',
          ].map((it) => new Date(it))
          for (const [at, amount] of [
            ['2026-03-27T22:59:59Z', 1],
            ['2026-03-28T22:59:59Z', 2],
            ['2026-03-28T23:00:00Z', 4],
            ['2026-03-29T21:59:59Z', 8],
            ['2026-03-29T22:00:00Z', 16],
            ['2026-03-30T22:00:00Z', 32],
          ] as const) {
            const held = call({ at: new Date(at), amount })
            value(await store.hold(held, []))
            value(await store.settle(held.id, { amount, tokens: NO_TOKENS }))
          }
          const found = value(await store.sums({ payer: ADA }, paris, NOW))
          expect(found.map(({ day, amount }) => [day, amount])).toEqual([
            [0, 2],
            [1, 12],
            [2, 16],
          ])
        }))

      test('someone or something erased leaves what it cost, without its name', () =>
        on(async (store, db) => {
          value(await store.hold(call({ payer: ACME, personId: 'bob', askedBy: 'bob' }), []))
          await rowsFrom(db, sql`delete from people where id = 'bob' returning id`)
          await rowsFrom(db, sql`delete from rooms where id = 'a1' returning id`)
          const later = new Date(NOW.getTime() + HELD_MS + 1)
          expect(value(await store.sums({ payer: ACME }, days, later))).toMatchObject([
            { amount: 10, personId: null, roomId: null, usedFor: 'wicamarade' },
          ])
          // A call that names what was erased meanwhile is counted all the same.
          value(await store.hold(call({ payer: ACME, personId: 'bob' }), []))
          expect(await counted(store, [{ scope: { payer: ACME } }])).toEqual([20])
        }))

      test('the totals from before the detail are read apart, and count in no limit', () =>
        on(async (store, db) => {
          expect(value(await store.earlier({ personId: 'ada' }))).toBeNull()
          const month = 'run' in db ? sql`0` : sql`now()`
          await rowsFrom(
            db,
            sql`insert into quota_usage (person_id, agent_id, period_start, amount)
              values ('ada', null, ${month}, 1.5), ('ada', 'a1', ${month}, 1.5) returning amount`,
          )
          expect(value(await store.earlier({ personId: 'ada' }))).toBe(1.5)
          expect(await counted(store, [{ scope: { payer: ADA } }])).toEqual([0])
        }))
    })
  }
}
