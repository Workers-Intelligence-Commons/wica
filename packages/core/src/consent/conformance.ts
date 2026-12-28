import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresConsentStore } from './adapters/postgres/store.ts'
import { sqliteConsentStore } from './adapters/sqlite/store.ts'
import type { ConsentStore } from './port.ts'

type OpenStore = () => Promise<{ store: ConsentStore; close: () => Promise<void> }>

const t = (minute: number) => new Date(Date.UTC(2026, 11, 5, 10, minute, 0, 123))

/** Runs the behavior `ConsentStore` promises against every adapter of the port. */
export function consentStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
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
      test('keeps the last version of each text each person accepted', async () => {
        const { store, close } = await open()
        expect(await store.acceptances('ada')).toEqual({ ok: true, value: [] })
        await store.accept('ada', 'terms', 'v1', t(1))
        await store.accept('ada', 'privacy', 'p1', t(2))
        await store.accept('bob', 'terms', 'v1', t(3))
        await store.accept('ada', 'terms', 'v1', t(4))
        await store.accept('ada', 'terms', 'v2', t(5))
        expect(await store.acceptances('ada')).toEqual({
          ok: true,
          value: [
            { consentId: 'privacy', version: 'p1', acceptedAt: t(2) },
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

      test("forgets a person's answers, and nobody else's", async () => {
        const { store, close } = await open()
        await store.accept('ada', 'terms', 'v1', t(0))
        await store.accept('bob', 'terms', 'v1', t(0))
        expect(await store.forget('ada')).toEqual({ ok: true, value: undefined })
        expect(await store.acceptances('ada')).toEqual({ ok: true, value: [] })
        const bob = await store.acceptances('bob')
        expect(bob.ok && bob.value.length).toBe(1)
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
