import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { contactStore } from './adapters/store.ts'
import type { ContactStore } from './port.ts'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

const day = (n: number) => new Date(Date.UTC(2026, 0, n))
const NOTHING = { contact: false, asked: false, asks: false, blocked: false, blocks: false }

/** Runs the behavior `ContactStore` promises against every adapter of the port, D1 included. */
export function contactStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare, {
    people: ['ada', 'bob', 'cy', 'dee'],
    rooms: { a1: 'ada', a2: 'ada', b1: 'bob' },
  })
  type Opened = { store: ContactStore; close: () => Promise<void> }
  const adapters: Record<string, () => Promise<Opened>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: contactStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: contactStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: contactStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`ContactStore: ${name}`, () => {
      test('gives a username to one person, who keeps the ones they had', async () => {
        const { store, close } = await open()
        expect(value(await store.nameless(10)).map(({ id }) => id)).toEqual([
          'ada',
          'bob',
          'cy',
          'dee',
        ])
        expect(value(await store.take('ada', 'ada', day(1)))).toBe(true)
        expect(value(await store.take('bob', 'ada', day(1)))).toBe(false)
        expect(value(await store.take('ada', 'countess', day(2)))).toBe(true)
        expect(value(await store.usernames(['ada', 'bob']))).toEqual(new Map([['ada', 'countess']]))
        // An address someone wrote down still leads to them, and to nobody else.
        expect(value(await store.whose('ada'))).toBe('ada')
        expect(value(await store.take('bob', 'ada', day(3)))).toBe(false)
        expect(value(await store.take('ada', 'ada', day(4)))).toBe(true)
        expect(value(await store.usernames(['ada']))).toEqual(new Map([['ada', 'ada']]))
        expect(value(await store.nameless(2)).map(({ id }) => id)).toEqual(['bob', 'cy'])
        await close()
      })

      test('keeps each username someone had, even when they look alike', async () => {
        const { store, close } = await open()
        for (const [i, username] of ['sam-petit', 'sampetit', 'sam-pet-it', 'sampetit'].entries())
          expect(value(await store.take('ada', username, day(i + 1)))).toBe(true)
        expect(value(await store.usernames(['ada']))).toEqual(new Map([['ada', 'sampetit']]))
        for (const username of ['sam-petit', 'sampetit', 'sam-pet-it'])
          expect(value(await store.whose(username))).toBe('ada')
        expect(value(await store.whose('s-ampetit'))).toBeNull()
        expect(value(await store.take('bob', 'sam-petit', day(9)))).toBe(false)
        expect(value(await store.whose('sam-petit'))).toBe('ada')
        await close()
      })

      test('forgets what others promised someone of whoever blocks them', async () => {
        const { store, close } = await open()
        value(await store.ask('cy', 'bob', day(1), day(0), { roomId: 'a1', level: 'use' }))
        value(await store.ask('cy', 'bob', day(1), day(0), { roomId: 'b1', level: 'use' }))
        value(await store.block('ada', 'bob', day(2)))
        value(await store.unblock('ada', 'bob'))
        expect(value(await store.accept('bob', 'cy', day(3)))).toEqual([
          { roomId: 'b1', level: 'use' },
        ])
        await close()
      })

      test('refuses a username that looks like one of someone else', async () => {
        const { store, close } = await open()
        value(await store.take('ada', 'louis-10', day(1)))
        for (const alike of ['louis10', 'louis-lo', 'iouis-10'])
          expect(value(await store.take('bob', alike, day(1)))).toBe(false)
        expect(value(await store.take('bob', 'louis-20', day(1)))).toBe(true)
        // Typed exactly, or it finds nobody.
        expect(value(await store.whose('louis10'))).toBeNull()
        await close()
      })

      test('makes two people contacts once one accepts what the other asked', async () => {
        const { store, close } = await open()
        value(await store.ask('ada', 'bob', day(1), day(0), { roomId: 'a1', level: 'see' }))
        value(await store.ask('ada', 'bob', day(2), day(0), { roomId: 'a1', level: 'use' }))
        value(await store.ask('ada', 'bob', day(2), day(0), { roomId: 'a2', level: 'see' }))
        expect(value(await store.between('ada', 'bob'))).toEqual({ ...NOTHING, asked: true })
        expect(value(await store.between('bob', 'ada'))).toEqual({ ...NOTHING, asks: true })
        expect(value(await store.accept('ada', 'bob', day(3)))).toBeNull()
        expect(value(await store.accept('cy', 'ada', day(3)))).toBeNull()
        expect(
          (value(await store.accept('bob', 'ada', day(3))) ?? []).toSorted((a, b) =>
            a.roomId < b.roomId ? -1 : 1,
          ),
        ).toEqual([
          { roomId: 'a1', level: 'use' },
          { roomId: 'a2', level: 'see' },
        ])
        for (const [one, other] of [
          ['ada', 'bob'],
          ['bob', 'ada'],
        ] as const) {
          expect(value(await store.between(one, other))).toEqual({ ...NOTHING, contact: true })
          expect(value(await store.circle(one))).toEqual({
            contacts: [other],
            asked: [],
            asks: [],
            blocked: [],
          })
        }
        expect(value(await store.remove('bob', 'ada'))).toBe(true)
        expect(value(await store.remove('ada', 'bob'))).toBe(false)
        expect(value(await store.between('ada', 'bob'))).toEqual(NOTHING)
        await close()
      })

      test('keeps a refusal from whoever asked, and holds it until its time is over', async () => {
        const { store, close } = await open()
        value(await store.ask('ada', 'bob', day(1), day(0)))
        expect(value(await store.refuse('bob', 'ada', day(2)))).toBe(true)
        expect(value(await store.refuse('bob', 'ada', day(2)))).toBe(false)
        const refused = { ...NOTHING, asked: true }
        expect(value(await store.between('ada', 'bob'))).toEqual(refused)
        expect(value(await store.circle('bob')).asks).toEqual([])
        // Neither asking again nor taking it back and asking again gets around it.
        value(await store.ask('ada', 'bob', day(3), day(1)))
        expect(value(await store.circle('bob')).asks).toEqual([])
        expect(value(await store.withdraw('ada', 'bob'))).toBe(true)
        expect(value(await store.between('ada', 'bob'))).toEqual(NOTHING)
        value(await store.ask('ada', 'bob', day(4), day(1)))
        expect(value(await store.between('ada', 'bob'))).toEqual(refused)
        expect(value(await store.circle('bob')).asks).toEqual([])
        value(await store.ask('ada', 'bob', day(40), day(10)))
        expect(value(await store.circle('bob')).asks).toEqual(['ada'])
        // Whoever refused may change their mind and accept.
        value(await store.refuse('bob', 'ada', day(41)))
        expect(value(await store.accept('bob', 'ada', day(42)))).toEqual([])
        await close()
      })

      test('takes a request back, which then asks nothing', async () => {
        const { store, close } = await open()
        value(await store.ask('ada', 'bob', day(1), day(0), { roomId: 'a1', level: 'see' }))
        expect(value(await store.withdraw('ada', 'bob'))).toBe(true)
        expect(value(await store.withdraw('ada', 'bob'))).toBe(false)
        expect(value(await store.accept('bob', 'ada', day(2)))).toBeNull()
        value(await store.ask('ada', 'bob', day(3), day(0)))
        expect(value(await store.accept('bob', 'ada', day(4)))).toEqual([])
        await close()
      })

      test('ends everything between two people once one blocks the other', async () => {
        const { store, close } = await open()
        value(await store.ask('ada', 'bob', day(1), day(0)))
        value(await store.accept('bob', 'ada', day(1)))
        value(await store.ask('cy', 'ada', day(1), day(0)))
        value(await store.block('ada', 'bob', day(2)))
        value(await store.block('ada', 'cy', day(2)))
        expect(value(await store.between('ada', 'bob'))).toEqual({ ...NOTHING, blocked: true })
        expect(value(await store.between('bob', 'ada'))).toEqual({ ...NOTHING, blocks: true })
        expect(value(await store.circle('ada'))).toEqual({
          contacts: [],
          asked: [],
          asks: [],
          blocked: ['bob', 'cy'],
        })
        // Nothing tells whoever was blocked.
        expect(value(await store.circle('bob'))).toEqual({
          contacts: [],
          asked: [],
          asks: [],
          blocked: [],
        })
        expect(value(await store.unblock('ada', 'bob'))).toBe(true)
        expect(value(await store.unblock('ada', 'bob'))).toBe(false)
        expect(value(await store.between('ada', 'bob'))).toEqual(NOTHING)
        await close()
      })

      test('says who had Wica open since a moment', async () => {
        const { store, close } = await open()
        value(await store.here('ada', day(1)))
        value(await store.here('ada', day(3)))
        value(await store.here('bob', day(1)))
        const all = ['ada', 'bob', 'cy']
        expect(value(await store.whoIsHere(all, day(2)))).toEqual(new Set(['ada']))
        expect(value(await store.whoIsHere(all, day(1)))).toEqual(new Set(['ada', 'bob']))
        await close()
      })

      test('says that the storage did not answer', async () => {
        const { store, close } = await open()
        await close()
        for (const failed of [
          await store.take('ada', 'ada', day(1)),
          await store.between('ada', 'bob'),
          await store.circle('ada'),
        ])
          expect(failed).toMatchObject({ ok: false, failure: { _tag: 'StorageUnavailable' } })
      })
    })
  }
}
