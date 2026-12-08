import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresQuotaStore } from './adapters/postgres/store.ts'
import { sqliteQuotaStore } from './adapters/sqlite/store.ts'
import type { QuotaStore } from './port.ts'

type OpenStore = () => Promise<{ store: QuotaStore; close: () => Promise<void> }>

const monday = new Date('2026-11-30T00:00:00Z')
const nextMonday = new Date('2026-12-07T00:00:00Z')

/** Runs the behavior `QuotaStore` promises against every adapter of the port. */
export function quotaStoreConformance(databases: ConformanceDatabases): void {
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresQuotaStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteQuotaStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteQuotaStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`QuotaStore on ${name}`, () => {
      test('keeps, replaces and removes the cap of a node', async () => {
        const { store, close } = await open()
        await store.setCap('/', { kind: 'amount', amount: 1000.5 })
        await store.setCap('/o', { kind: 'share', share: 0.25 })
        await store.setCap('/o', { kind: 'share', share: 0.5 })
        expect(await store.caps(['/o', '/', '/o/p'])).toEqual({
          ok: true,
          value: [{ kind: 'share', share: 0.5 }, { kind: 'amount', amount: 1000.5 }, null],
        })
        await store.setCap('/o', null)
        expect(await store.caps(['/o'])).toEqual({ ok: true, value: [null] })
        await close()
      })

      test('adds usage to every node given, within its period only', async () => {
        const { store, close } = await open()
        expect(await store.usage(['/', '/o'], monday)).toEqual({ ok: true, value: [0, 0] })
        await store.record(['/', '/o', '/o/p'], monday, 1.5)
        await store.record(['/', '/o'], monday, 2.25)
        await store.record(['/'], nextMonday, 7)
        expect(await store.usage(['/o/p', '/o', '/', '/x'], monday)).toEqual({
          ok: true,
          value: [1.5, 3.75, 3.75, 0],
        })
        expect(await store.usage(['/'], nextMonday)).toEqual({ ok: true, value: [7] })
        await close()
      })

      test('keeps, replaces and removes the daily wake-up limit of a node', async () => {
        const { store, close } = await open()
        expect(await store.wakeLimit('/p/a')).toEqual({ ok: true, value: null })
        await store.setWakeLimit('/p/a', 5)
        await store.setWakeLimit('/p/a', 3)
        expect(await store.wakeLimit('/p/a')).toEqual({ ok: true, value: 3 })
        await store.setWakeLimit('/p/a', null)
        expect(await store.wakeLimit('/p/a')).toEqual({ ok: true, value: null })
        await close()
      })

      test('counts wake-ups up to the limit of each day', async () => {
        const { store, close } = await open()
        const reached = { ok: false, failure: { _tag: 'WakeLimitReached' } } as const
        expect(await store.takeWake('/a', monday, 2)).toEqual({ ok: true, value: 1 })
        expect(await store.takeWake('/a', monday, 2)).toEqual({ ok: true, value: 2 })
        expect(await store.takeWake('/a', monday, 2)).toEqual(reached)
        expect(await store.takeWake('/a', monday, 3)).toEqual({ ok: true, value: 3 })
        expect(await store.takeWake('/a', nextMonday, 2)).toEqual({ ok: true, value: 1 })
        expect(await store.takeWake('/b', monday, 0)).toEqual(reached)
        expect(await store.takeWake('/b', monday, 1)).toEqual({ ok: true, value: 1 })
        await close()
      })

      test('never counts more wake-ups than the limit, even when asked at once', async () => {
        const { store, close } = await open()
        const results = await Promise.all(
          Array.from({ length: 10 }, () => store.takeWake('/a', monday, 4)),
        )
        expect(results.filter((r) => r.ok).length).toBe(4)
        await close()
      })

      test('forgets every node that holds a segment, and the nodes under it only', async () => {
        const { store, close } = await open()
        const nodes = [
          '/person:ada',
          '/person:ada/agent:a1',
          '/organization:acme/person:ada',
          '/person:ada_b',
          '/person:adam',
          '/organization:acme',
        ]
        for (const node of nodes) {
          await store.setCap(node, { kind: 'amount', amount: 5 })
          await store.setWakeLimit(node, 3)
          await store.takeWake(node, monday, 10)
        }
        await store.record(nodes, monday, 2)
        expect(await store.forgetNodesWith('/person:ada')).toEqual({ ok: true, value: undefined })
        const caps = await store.caps(nodes)
        expect(caps.ok && caps.value.map((cap) => cap !== null)).toEqual([
          false,
          false,
          false,
          true,
          true,
          true,
        ])
        expect(await store.usage(nodes, monday)).toEqual({ ok: true, value: [0, 0, 0, 2, 2, 2] })
        expect(await store.wakeLimit('/person:ada/agent:a1')).toEqual({ ok: true, value: null })
        expect(await store.wakeLimit('/person:adam')).toEqual({ ok: true, value: 3 })
        // The wake-ups counted are forgotten too: the day starts again from one.
        expect(await store.takeWake('/person:ada', monday, 10)).toEqual({ ok: true, value: 1 })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        const result = await store.record(['/'], monday, 1)
        expect(result.ok ? undefined : result.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
