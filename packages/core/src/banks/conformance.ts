import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import { HELD_MS, type SpendingStore } from '../spending/port.ts'
import type { ConformanceDatabases, PostgresDatabase, SqliteDatabase } from '../storage.ts'
import { bankStore } from './adapters/store.ts'
import type { Bank, BankStore } from './port.ts'

const AT = new Date('2026-12-29T12:00:00Z')
const ADA = { kind: 'person', personId: 'ada' } as const

const bank = (id: string, change: Partial<Bank> = {}): Bank => ({
  id,
  personId: 'ada',
  name: 'Friends',
  provider: 'openai',
  amount: 100,
  perPerson: 40,
  step: 100,
  createdAt: AT,
  ...change,
})

const value = <A>(result: { ok: true; value: A } | { ok: false }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result))
  return result.value
}

type Spend = (bankId: string, personId: string, amount: number, underWay?: true) => Promise<void>

/**
 * Runs the behavior `BankStore` promises against every adapter of the port. What was spent from a bank
 * is in the ledger, which `ledgerOn` opens on the same database.
 */
export function bankConformance(
  bare: ConformanceDatabases,
  ledgerOn: (db: PostgresDatabase | SqliteDatabase) => SpendingStore,
): void {
  const databases = withCast(bare)
  for (const name of ['postgres', 'sqlite', 'd1'] as const) {
    const on = async (run: (store: BankStore, spend: Spend) => Promise<void>) => {
      const { db, close } = await databases[name]()
      let calls = 0
      const spendings = ledgerOn(db)
      const spend: Spend = async (bankId, personId, amount, underWay) => {
        const id = `call${++calls}`
        value(
          await spendings.hold(
            {
              id,
              at: AT,
              payer: ADA,
              personId,
              askedBy: personId,
              roomId: null,
              budgetId: null,
              usedFor: 'wicamarade',
              bankId,
              provider: 'openai',
              model: 'openai/luna',
              kind: 'amount',
              amount,
            },
            [],
          ),
        )
        if (underWay) return
        const tokens = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }
        value(await spendings.settle(id, { amount, tokens }))
      }
      try {
        await run(bankStore(db), spend)
      } finally {
        await close()
      }
    }

    describe(`BankStore on ${name}`, () => {
      test('keeps the banks of each person, renames them and changes what each one may spend', () =>
        on(async (store) => {
          value(await store.make(bank('one')))
          value(await store.make(bank('two', { createdAt: new Date(AT.getTime() + 1) })))
          value(await store.make(bank('his', { personId: 'bob' })))
          expect(value(await store.of('ada')).map(({ id }) => id)).toEqual(['one', 'two'])
          expect(value(await store.get('one'))).toEqual(bank('one'))
          expect(value(await store.change('one', { name: 'Family', perPerson: null }))).toBe(true)
          expect(value(await store.get('one'))).toEqual(
            bank('one', { name: 'Family', perPerson: null }),
          )
          expect(value(await store.change('none', { name: 'X' }))).toBe(false)
          expect(value(await store.among(['one', 'none', 'his'])).map(({ id }) => id)).toEqual(
            expect.arrayContaining(['one', 'his']),
          )
        }))

      test('says what is left in it, and for each person, once it was spent from and credited', () =>
        on(async (store, spend) => {
          value(await store.make(bank('one')))
          await spend('one', 'bob', 30)
          await spend('one', 'cy', 40)
          expect(value(await store.left('one', 'bob', AT))).toMatchObject({
            left: 30,
            own: 10,
            spentByThem: 30,
          })
          // Never more than what the bank has, whatever their own part is.
          expect(value(await store.left('one', 'dee', AT))).toMatchObject({ left: 30, own: 30 })
          value(await store.credit('one', 50))
          expect(value(await store.left('one', 'dee', AT))).toMatchObject({ left: 80, own: 40 })
          expect(value(await store.get('one'))).toMatchObject({ amount: 150, step: 50 })
          expect(value(await store.people('one', AT))).toMatchObject([
            { personId: 'cy', spent: 40, calls: 1 },
            { personId: 'bob', spent: 30, calls: 1 },
          ])
          expect(value(await store.left('none', 'bob', AT))).toBeNull()
          expect(value(await store.credit('none', 50))).toBe(false)
        }))

      test('tells what is spent from what calls under way hold, until nobody can say what they cost', () =>
        on(async (store, spend) => {
          value(await store.make(bank('one')))
          await spend('one', 'bob', 10)
          await spend('one', 'bob', 25, true)
          await spend('one', 'cy', 40, true)
          const found = { left: 90, own: 30, spentByThem: 10, held: 65, heldByThem: 25 }
          expect(value(await store.left('one', 'bob', AT))).toMatchObject(found)
          expect(value(await store.people('one', AT))).toMatchObject([
            { personId: 'bob', spent: 10 },
          ])
          const later = new Date(AT.getTime() + HELD_MS + 1)
          expect(value(await store.left('one', 'bob', later))).toMatchObject({
            left: 25,
            own: 5,
            spentByThem: 35,
            held: 0,
          })
        }))

      test('asks once for someone who waits, and ends it with the first answer', () =>
        on(async (store, spend) => {
          value(await store.make(bank('one')))
          await spend('one', 'bob', 40)
          const asked = { bankId: 'one', personId: 'bob', roomId: 'a1', askedAt: AT }
          expect(value(await store.ask(asked))).toBe(true)
          expect(value(await store.ask(asked))).toBe(false)
          expect(value(await store.asking('ada'))).toEqual([asked])
          expect(value(await store.asking('bob'))).toEqual([])
          expect(value(await store.answer('one', 'bob', 25))).toEqual(asked)
          expect(value(await store.answer('one', 'bob', 25))).toBeNull()
          expect(value(await store.asking('ada'))).toEqual([])
          expect(value(await store.left('one', 'bob', AT))).toMatchObject({ own: 25 })
          expect(value(await store.ask(asked))).toBe(true)
        }))

      test('two answers of the same instant give once', () =>
        on(async (store) => {
          value(await store.make(bank('one')))
          value(await store.ask({ bankId: 'one', personId: 'bob', roomId: null, askedAt: AT }))
          const answers = await Promise.all([1, 2, 3].map(() => store.answer('one', 'bob', 10)))
          expect(answers.map(value).filter((it) => it !== null)).toHaveLength(1)
          expect(value(await store.left('one', 'bob', AT))).toMatchObject({ own: 50 })
        }))

      test('a room keeps what pays for it, also once its bank is gone', () =>
        on(async (store) => {
          value(await store.make(bank('one')))
          expect(value(await store.payerOf('a1'))).toBeNull()
          value(await store.setPayer('a1', { bankId: 'one' }))
          expect(value(await store.payerOf('a1'))).toEqual({ bankId: 'one' })
          expect(value(await store.remove('one'))).toBe(true)
          expect(value(await store.remove('one'))).toBe(false)
          // Never the key of its person in the place of the bank: nobody chose that.
          expect(value(await store.payerOf('a1'))).toEqual({ bankId: null })
          value(await store.setPayer('a1', null))
          expect(value(await store.payerOf('a1'))).toBeNull()
        }))

      test('what a guest spent, and was given, follows them to their account', () =>
        on(async (store, spend) => {
          value(await store.make(bank('one')))
          await spend('one', 'x', 30)
          value(await store.ask({ bankId: 'one', personId: 'x', roomId: null, askedAt: AT }))
          value(await store.answer('one', 'x', 20))
          value(await store.handOver('x', 'bob'))
          expect(value(await store.left('one', 'bob', AT))).toMatchObject({
            own: 30,
            spentByThem: 30,
          })
          expect(value(await store.left('one', 'x', AT))).toMatchObject({ own: 40, spentByThem: 0 })
        }))
    })
  }
}
