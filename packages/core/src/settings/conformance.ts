import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresSettingStore } from './adapters/postgres/store.ts'
import { sqliteSettingStore } from './adapters/sqlite/store.ts'
import type { SettingStore } from './port.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(Bun.inspect(result.failure))
  return result.value
}

const at = (version: string) => ({ name: 'limits', value: `"${version}"`, version })

/** Runs the behavior `SettingStore` promises against every adapter of the port. */
export function settingStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<
    string,
    () => Promise<{ store: SettingStore; close: () => Promise<void> }>
  > = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresSettingStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteSettingStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteSettingStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`SettingStore on ${name}`, () => {
      test('keeps each setting apart, as it was written', async () => {
        const { store, close } = await open()
        expect(value(await store.all())).toEqual([])
        const limits = { name: 'limits', value: '{"dailyWakes":3}', version: 'v1' }
        const email = { name: 'email', value: '{"from":"L’équipe <a@b.c>"}', version: 'v2' }
        expect(value(await store.put(limits, null))).toBe(true)
        expect(value(await store.put(email, null))).toBe(true)
        const kept = value(await store.all())
        expect(kept.toSorted((a, b) => a.name.localeCompare(b.name))).toEqual([email, limits])
        await close()
      })

      test('writes only over the version it was read at', async () => {
        const { store, close } = await open()
        expect(value(await store.put(at('v1'), 'v0'))).toBe(false)
        expect(value(await store.put(at('v1'), null))).toBe(true)
        expect(value(await store.put(at('v2'), null))).toBe(false)
        expect(value(await store.put(at('v2'), 'v1'))).toBe(true)
        expect(value(await store.put(at('v3'), 'v1'))).toBe(false)
        expect(value(await store.all())).toEqual([at('v2')])
        await close()
      })

      test('lets one of several changes at once through', async () => {
        const { store, close } = await open()
        value(await store.put({ name: 'limits', value: '0', version: 'v0' }, null))
        const done = await Promise.all(
          ['a', 'b', 'c', 'd'].map((version) =>
            store.put({ name: 'limits', value: `"${version}"`, version }, 'v0'),
          ),
        )
        expect(done.map(value).filter(Boolean)).toHaveLength(1)
        await close()
      })

      test('says so when its database is gone', async () => {
        const { store, close } = await open()
        await close()
        const failed = await store.all()
        expect(failed.ok ? null : failed.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
