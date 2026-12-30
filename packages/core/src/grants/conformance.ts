import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import { EVERY_GRANT, NO_GRANT } from '../authz/port.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { grantStore } from './adapters/store.ts'
import type { GrantStore } from './port.ts'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

/** Runs the behavior `GrantStore` promises against every adapter of the port, D1 included. */
export function grantStoreConformance(bare: ConformanceDatabases): void {
  // More than a hundred, which is as many values as D1 takes in one statement.
  const many = Array.from({ length: 120 }, (_, i) => `m${String(i).padStart(3, '0')}`)
  const databases = withCast(bare, {
    machines: Object.fromEntries(['m1', 'm2', ...many].map((id) => [id, 'ada'])),
    endpoints: { e1: 'ada' },
    skills: { s1: 'ada', s2: 'bob', s3: 'bob' },
  })
  type Opened = { store: GrantStore; close: () => Promise<void> }
  const adapters: Record<string, () => Promise<Opened>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: grantStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: grantStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: grantStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`GrantStore: ${name}`, () => {
      test('gives each Wicamarade exactly what was set, one by one or everything of a kind', async () => {
        const { store, close } = await open()
        const some = { ...NO_GRANT, machine: ['m1', 'm2', 'e1'], skill: null }
        value(await store.set('a1', some))
        value(await store.set('a2', EVERY_GRANT))
        expect(value(await store.of(['a1', 'a2', 'b1']))).toEqual(
          new Map([
            ['a1', some],
            ['a2', EVERY_GRANT],
          ]),
        )
        value(await store.set('a1', { ...NO_GRANT, machine: ['m2'] }))
        value(await store.set('a2', NO_GRANT))
        expect(value(await store.of(['a1', 'a2']))).toEqual(
          new Map([
            ['a1', { ...NO_GRANT, machine: ['m2'] }],
            ['a2', NO_GRANT],
          ]),
        )
        value(await store.set('a1', { ...NO_GRANT, machine: many }))
        expect(value(await store.of(['a1'])).get('a1')?.machine).toEqual(many)
        await close()
      })

      test('keeps the skills of others beside every skill, until the skills are a list', async () => {
        const { store, close } = await open()
        const has = async () => value(await store.of(['a1'])).get('a1')
        const beside = { ...EVERY_GRANT, shared: ['s2', 's3'] }
        value(await store.set('a1', beside))
        expect(await has()).toEqual(beside)
        value(await store.set('a1', { ...EVERY_GRANT, shared: ['s3', 'gone'] }))
        expect(await has()).toEqual({ ...EVERY_GRANT, shared: ['s3'] })
        value(await store.set('a1', { ...EVERY_GRANT, skill: ['s1'], shared: ['s2'] }))
        expect(await has()).toEqual({ ...EVERY_GRANT, skill: ['s1'] })
        value(await store.set('a1', EVERY_GRANT))
        expect(await has()).toEqual(EVERY_GRANT)
        await close()
      })

      test('leaves out a thing that is gone, and refuses an unknown Wicamarade', async () => {
        const { store, close } = await open()
        value(await store.set('a1', EVERY_GRANT))
        value(
          await store.set('a1', { ...NO_GRANT, connector: ['nothing'], machine: ['m2', 'gone'] }),
        )
        expect(value(await store.of(['a1'])).get('a1')).toEqual({ ...NO_GRANT, machine: ['m2'] })
        const none = await store.set('no-agent', NO_GRANT)
        expect(none.ok ? 'set' : none.failure._tag).toBe('NotFound')
        await close()
      })

      test('fails with StorageUnavailable when the storage is gone', async () => {
        const { store, close } = await open()
        await close()
        for (const done of [await store.of(['a1']), await store.set('a1', NO_GRANT)])
          expect(done.ok ? 'done' : done.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
