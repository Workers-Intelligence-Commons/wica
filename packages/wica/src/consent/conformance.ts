import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresConsentStore } from './adapters/postgres/store.ts'
import { sqliteConsentStore } from './adapters/sqlite/store.ts'
import type { ConsentStore } from './port.ts'

type OpenStore = () => Promise<{ store: ConsentStore; close: () => Promise<void> }>

const t = (minute: number) => new Date(Date.UTC(2026, 11, 5, 10, minute, 0, 123))

const mark = (conversationId: string, personId: string, minute: number) => ({
  conversationId,
  personId,
  version: 'c1',
  contributedAt: t(minute),
})

/** Runs the behavior `ConsentStore` promises against every adapter of the port. */
export function consentStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresConsentStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteConsentStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteConsentStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`ConsentStore on ${name}`, () => {
      test('keeps the last version each person accepted, ended by a withdrawal', async () => {
        const { store, close } = await open()
        expect(await store.acceptances('ada')).toEqual({ ok: true, value: [] })
        await store.accept('ada', 'terms', 'v1', t(1))
        await store.accept('ada', 'contribution', 'c1', t(2))
        await store.accept('bob', 'terms', 'v1', t(3))
        await store.accept('ada', 'terms', 'v1', t(4))
        await store.accept('ada', 'terms', 'v2', t(5))
        await store.withdraw('ada', 'contribution', t(6))
        expect(await store.acceptances('ada')).toEqual({
          ok: true,
          value: [{ consentId: 'terms', version: 'v2', acceptedAt: t(5) }],
        })
        await store.accept('ada', 'contribution', 'c1', t(7))
        expect(await store.acceptances('ada')).toEqual({
          ok: true,
          value: [
            { consentId: 'contribution', version: 'c1', acceptedAt: t(7) },
            { consentId: 'terms', version: 'v2', acceptedAt: t(5) },
          ],
        })
        expect(await store.acceptances('bob')).toEqual({
          ok: true,
          value: [{ consentId: 'terms', version: 'v1', acceptedAt: t(3) }],
        })
        await close()
      })

      test('keeps the time of the first acceptance of the version in force', async () => {
        const { store, close } = await open()
        await store.accept('ada', 'terms', 'v1', t(1))
        await store.accept('ada', 'terms', 'v1', t(2))
        expect(await store.acceptances('ada')).toEqual({
          ok: true,
          value: [{ consentId: 'terms', version: 'v1', acceptedAt: t(1) }],
        })
        await close()
      })

      test('keeps the first contribution mark of a conversation', async () => {
        const { store, close } = await open()
        expect(await store.contribution('c')).toEqual({ ok: true, value: null })
        const first = { conversationId: 'c', personId: 'ada', version: 'c1', contributedAt: t(1) }
        expect(await store.contribute(first)).toEqual({ ok: true, value: first })
        const later = { ...first, version: 'c2', contributedAt: t(2) }
        expect(await store.contribute(later)).toEqual({ ok: true, value: first })
        expect(await store.contribution('c')).toEqual({ ok: true, value: first })
        await close()
      })

      test("lists a person's contributions, oldest first", async () => {
        const { store, close } = await open()
        await store.contribute(mark('b', 'ada', 2))
        await store.contribute(mark('a', 'ada', 3))
        await store.contribute(mark('z', 'ada', 1))
        await store.contribute(mark('o', 'bob', 1))
        expect(await store.contributionsOf('ada')).toEqual({
          ok: true,
          value: [mark('z', 'ada', 1), mark('b', 'ada', 2), mark('a', 'ada', 3)],
        })
        expect(await store.contributionsOf('eve')).toEqual({ ok: true, value: [] })
        await close()
      })

      test("forgets a person's answers and contributions, and nobody else's", async () => {
        const { store, close } = await open()
        await store.accept('ada', 'terms', 'v1', t(0))
        await store.accept('bob', 'terms', 'v1', t(0))
        await store.contribute({
          conversationId: 'c1',
          personId: 'ada',
          version: 'v1',
          contributedAt: t(1),
        })
        await store.contribute({
          conversationId: 'c2',
          personId: 'bob',
          version: 'v1',
          contributedAt: t(1),
        })
        expect(await store.forget('ada')).toEqual({ ok: true, value: undefined })
        expect(await store.acceptances('ada')).toEqual({ ok: true, value: [] })
        expect(await store.contributionsOf('ada')).toEqual({ ok: true, value: [] })
        expect(await store.contribution('c1')).toEqual({ ok: true, value: null })
        const bob = await store.acceptances('bob')
        expect(bob.ok && bob.value.length).toBe(1)
        expect((await store.contribution('c2')).ok).toBe(true)
        const kept = await store.contribution('c2')
        expect(kept.ok && kept.value?.personId).toBe('bob')
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        const result = await store.accept('ada', 'terms', 'v1', t(1))
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
