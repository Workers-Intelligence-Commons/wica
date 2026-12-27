import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresHealthStore } from './adapters/postgres/store.ts'
import { sqliteHealthStore } from './adapters/sqlite/store.ts'
import type { HealthStore } from './port.ts'

type OpenStore = () => Promise<{ store: HealthStore; close: () => Promise<void> }>

/** Runs the behavior `HealthStore` promises against every adapter of the port. */
export function healthStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresHealthStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteHealthStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteHealthStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`HealthStore on ${name}`, () => {
      test('has no probe before the first one', async () => {
        const { store, close } = await open()
        expect(await store.last()).toEqual({ ok: true, value: null })
        await close()
      })

      test('returns each probe as stored and counts them', async () => {
        const { store, close } = await open()
        const first = new Date('2026-12-05T10:00:00.123Z')
        const second = new Date('2026-12-05T10:05:00.456Z')
        expect(await store.probe(first)).toEqual({
          ok: true,
          value: { checkedAt: first, count: 1 },
        })
        expect(await store.probe(second)).toEqual({
          ok: true,
          value: { checkedAt: second, count: 2 },
        })
        expect(await store.last()).toEqual({ ok: true, value: { checkedAt: second, count: 2 } })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        const result = await store.probe(new Date('2026-12-05T10:00:00Z'))
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
