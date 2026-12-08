import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresModelAccessStore } from './adapters/postgres/store.ts'
import { sqliteModelAccessStore } from './adapters/sqlite/store.ts'
import type { ModelAccessStore, PendingModelSignIn } from './port.ts'

type OpenStore = () => Promise<{ store: ModelAccessStore; close: () => Promise<void> }>

const t = (minute: number) => new Date(Date.UTC(2026, 11, 8, 10, minute, 0, 123))

const signIn = (id: string, expiresMinute = 10): PendingModelSignIn => ({
  id,
  ownerKey: 'person:ada',
  provider: 'anthropic',
  personId: 'ada',
  createdAt: t(0),
  expiresAt: t(expiresMinute),
})

/** Runs the behavior `ModelAccessStore` promises against every adapter of the port. */
export function modelAccessStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresModelAccessStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteModelAccessStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteModelAccessStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`ModelAccessStore on ${name}`, () => {
      test('keeps a sign-in until it expires or is closed', async () => {
        const { store, close } = await open()
        expect(await store.signIn('s1', t(1))).toEqual({ ok: true, value: null })
        await store.openSignIn(signIn('s1'))
        expect(await store.signIn('s1', t(1))).toEqual({ ok: true, value: signIn('s1') })
        expect(await store.signIn('s1', t(10))).toEqual({ ok: true, value: null })
        await store.openSignIn(signIn('s2'))
        await store.closeSignIn('s2')
        expect(await store.signIn('s2', t(1))).toEqual({ ok: true, value: null })
        await close()
      })

      test("takes the starter's answer once, and only while the sign-in waits for one", async () => {
        const { store, close } = await open()
        await store.openSignIn(signIn('s1'))
        expect(await store.reply('s1', 'ada', 'too early', t(1))).toEqual({
          ok: true,
          value: false,
        })
        await store.ask('s1')
        expect(await store.takeAnswer('s1')).toEqual({ ok: true, value: null })
        expect(await store.reply('s1', 'bob', 'not mine', t(1))).toEqual({ ok: true, value: false })
        expect(await store.reply('s1', 'ada', 'code#state', t(1))).toEqual({
          ok: true,
          value: true,
        })
        // The answer was given: a second one waits for the next prompt.
        expect(await store.reply('s1', 'ada', 'again', t(1))).toEqual({ ok: true, value: false })
        const taken = await Promise.all([store.takeAnswer('s1'), store.takeAnswer('s1')])
        expect(taken.map((r) => (r.ok ? r.value : 'failed')).toSorted()).toEqual([
          'code#state',
          null,
        ])
        expect(await store.takeAnswer('s1')).toEqual({ ok: true, value: null })
        await close()
      })

      test('a new prompt drops the answer given to the one before', async () => {
        const { store, close } = await open()
        await store.openSignIn(signIn('s1'))
        await store.ask('s1')
        await store.reply('s1', 'ada', 'first', t(1))
        await store.ask('s1')
        expect(await store.takeAnswer('s1')).toEqual({ ok: true, value: null })
        await close()
      })

      test('refuses the answer to an expired sign-in', async () => {
        const { store, close } = await open()
        await store.openSignIn(signIn('s1', 2))
        await store.ask('s1')
        expect(await store.reply('s1', 'ada', 'late', t(2))).toEqual({ ok: true, value: false })
        await close()
      })

      test('warns each owner about each provider once', async () => {
        const { store, close } = await open()
        expect(await store.markWarned('person:ada', 'anthropic', t(1))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.markWarned('person:ada', 'anthropic', t(2))).toEqual({
          ok: true,
          value: false,
        })
        expect(await store.markWarned('organization:acme', 'anthropic', t(2))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.markWarned('person:ada', 'openai-codex', t(2))).toEqual({
          ok: true,
          value: true,
        })
        await close()
      })

      test('keeps the first installation identifier it is given', async () => {
        const { store, close } = await open()
        expect(await store.installationId('first')).toEqual({ ok: true, value: 'first' })
        expect(await store.installationId('second')).toEqual({ ok: true, value: 'first' })
        await close()
      })

      test("forgets the sign-ins a person started and the warnings of the person's access", async () => {
        const { store, close } = await open()
        const bobs = { ...signIn('s2'), personId: 'bob', ownerKey: 'person:bob' }
        await store.openSignIn(signIn('s1'))
        await store.openSignIn(bobs)
        await store.markWarned('person:ada', 'openai', t(0))
        await store.markWarned('person:bob', 'openai', t(0))
        expect(await store.forget('ada', 'person:ada')).toEqual({ ok: true, value: undefined })
        expect(await store.signIn('s1', t(1))).toEqual({ ok: true, value: null })
        expect(await store.signIn('s2', t(1))).toEqual({ ok: true, value: bobs })
        // Forgotten, the warning is given again; the other person's is kept.
        expect(await store.markWarned('person:ada', 'openai', t(2))).toEqual({
          ok: true,
          value: true,
        })
        expect(await store.markWarned('person:bob', 'openai', t(2))).toEqual({
          ok: true,
          value: false,
        })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        const result = await store.openSignIn(signIn('s1'))
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
