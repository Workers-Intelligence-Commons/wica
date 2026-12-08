import { describe, expect, test } from 'bun:test'
import type { ConformanceDatabases } from '../storage.ts'
import {
  durableObjectWake,
  receiveWake,
  type StreamObjects,
} from './adapters/durable-object/wake.ts'
import { inProcessWake } from './adapters/in-process/wake.ts'
import { postgresSyncLog } from './adapters/postgres/log.ts'
import { type PostgresNotifications, postgresWake } from './adapters/postgres-notify/wake.ts'
import { sqliteSyncLog } from './adapters/sqlite/log.ts'
import type { ChangeInput, SyncLog, Wake, WakeEvent } from './port.ts'

/** A new, empty log of one adapter. */
export type OpenLog = () => Promise<{
  log: SyncLog
  /** Runs `write` on a log built over a transaction of the same database, then rolls it back. */
  rolledBack: (write: (log: SyncLog) => Promise<unknown>) => Promise<void>
  close: () => Promise<void>
}>

class Rollback extends Error {}

const puts = (...keys: string[]): ChangeInput[] => keys.map((key) => ({ key, value: { key } }))

/** Runs the behavior `SyncLog` promises against every adapter of the port. */
export function syncLogConformance(
  databases: ConformanceDatabases,
  /** Logs whose adapters run apart from the suite, such as in a Durable Object, by name. */
  remote: Readonly<Record<string, OpenLog>> = {},
): void {
  const adapters: Record<string, OpenLog> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return {
        log: postgresSyncLog(db),
        rolledBack: (write) =>
          db
            .transaction(async (tx) => {
              await write(postgresSyncLog(tx))
              throw new Rollback()
            })
            .catch((error: unknown) => {
              if (!(error instanceof Rollback)) throw error
            }),
        close,
      }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return {
        log: sqliteSyncLog(db),
        rolledBack: async (write) => {
          try {
            db.transaction((tx) => {
              // On a synchronous driver the log has written before its promise settles.
              void write(sqliteSyncLog(tx))
              throw new Rollback()
            })
          } catch (error) {
            if (!(error instanceof Rollback)) throw error
          }
        },
        close,
      }
    },
    ...remote,
  }

  for (const [name, open] of Object.entries(adapters)) {
    describe(`SyncLog on ${name}`, () => {
      test('a stream that never changed is at head 0 with no entry', async () => {
        const { log, close } = await open()
        expect(await log.read('s', 0, 10)).toEqual({
          ok: true,
          value: { kind: 'changes', changes: [], head: 0 },
        })
        expect(await log.snapshot('s')).toEqual({ ok: true, value: { head: 0, entries: [] } })
        await close()
      })

      test('numbers changes from 1, one after another across appends, and reads them back', async () => {
        const { log, close } = await open()
        expect(await log.append('s', puts('a', 'b'))).toEqual({ ok: true, value: { head: 2 } })
        expect(
          await log.append('s', [
            { key: 'a', value: { text: 'é', n: 1.5, list: [true, null] } },
            { key: 'b', value: null },
          ]),
        ).toEqual({ ok: true, value: { head: 4 } })
        expect(await log.read('s', 0, 10)).toEqual({
          ok: true,
          value: {
            kind: 'changes',
            head: 4,
            changes: [
              { position: 1, key: 'a', op: 'put', value: { key: 'a' } },
              { position: 2, key: 'b', op: 'put', value: { key: 'b' } },
              {
                position: 3,
                key: 'a',
                op: 'put',
                value: { text: 'é', n: 1.5, list: [true, null] },
              },
              { position: 4, key: 'b', op: 'delete' },
            ],
          },
        })
        await close()
      })

      test('reads at most the limit, after the position asked', async () => {
        const { log, close } = await open()
        await log.append('s', puts('a', 'b', 'c', 'd'))
        const read = await log.read('s', 1, 2)
        expect(
          read.ok && read.value.kind === 'changes' && read.value.changes.map((c) => c.position),
        ).toEqual([2, 3])
        await close()
      })

      test('an empty append changes nothing', async () => {
        const { log, close } = await open()
        await log.append('s', puts('a'))
        expect(await log.append('s', [])).toEqual({ ok: true, value: { head: 1 } })
        expect(await log.append('t', [])).toEqual({ ok: true, value: { head: 0 } })
        await close()
      })

      test('the snapshot holds the entries the changes lead to, ordered by key', async () => {
        const { log, close } = await open()
        await log.append('s', puts('b', 'a', 'B', '_', 'gone'))
        await log.append('s', [
          { key: 'a', value: 'second' },
          { key: 'gone', value: null },
          { key: 'never', value: null },
        ])
        expect(await log.snapshot('s')).toEqual({
          ok: true,
          value: {
            head: 8,
            entries: [
              { key: 'B', value: { key: 'B' } },
              { key: '_', value: { key: '_' } },
              { key: 'a', value: 'second' },
              { key: 'b', value: { key: 'b' } },
            ],
          },
        })
        await close()
      })

      test('streams are numbered and read apart', async () => {
        const { log, close } = await open()
        await log.append('s', puts('a', 'b'))
        await log.append('t', puts('x'))
        expect(await log.snapshot('t')).toEqual({
          ok: true,
          value: { head: 1, entries: [{ key: 'x', value: { key: 'x' } }] },
        })
        const read = await log.read('t', 0, 10)
        expect(read.ok && read.value.kind === 'changes' && read.value.changes).toEqual([
          { position: 1, key: 'x', op: 'put', value: { key: 'x' } },
        ])
        await close()
      })

      test('a reader behind the trimmed history or ahead of the head reloads', async () => {
        const { log, close } = await open()
        await log.append('s', puts('a', 'b', 'c', 'd', 'e'))
        expect(await log.trim('s', 2)).toEqual({ ok: true, value: undefined })
        expect(await log.read('s', 2, 10)).toEqual({ ok: true, value: { kind: 'reload' } })
        const read = await log.read('s', 3, 10)
        expect(
          read.ok && read.value.kind === 'changes' && read.value.changes.map((c) => c.position),
        ).toEqual([4, 5])
        expect(await log.read('s', 6, 10)).toEqual({ ok: true, value: { kind: 'reload' } })
        const snapshot = await log.snapshot('s')
        expect(snapshot.ok && snapshot.value.entries.map((e) => e.key)).toEqual([
          'a',
          'b',
          'c',
          'd',
          'e',
        ])
        // Trimming to more than is kept forgets nothing more.
        await log.trim('s', 4)
        expect((await log.read('s', 3, 10)).ok).toBe(true)
        expect(await log.read('s', 2, 10)).toEqual({ ok: true, value: { kind: 'reload' } })
        await close()
      })

      test('appends after a trim go on from the head', async () => {
        const { log, close } = await open()
        await log.append('s', puts('a', 'b', 'c'))
        await log.trim('s', 0)
        expect(await log.append('s', puts('d'))).toEqual({ ok: true, value: { head: 4 } })
        expect(await log.read('s', 3, 10)).toEqual({
          ok: true,
          value: {
            kind: 'changes',
            head: 4,
            changes: [{ position: 4, key: 'd', op: 'put', value: { key: 'd' } }],
          },
        })
        await close()
      })

      // On PGlite, which the tests use for Postgres, each transaction holds the database alone, so
      // this checks that concurrent appends number in order, not that the row lock behind the
      // numbering holds under real concurrency: that needs a Postgres server.
      test('appends that run together get distinct positions', async () => {
        const { log, close } = await open()
        const heads = await Promise.all(
          [1, 2, 3, 4].map((n) => log.append('s', puts(`k${n}`, `l${n}`))),
        )
        expect(heads.map((h) => (h.ok ? h.value.head : 0)).toSorted()).toEqual([2, 4, 6, 8])
        const read = await log.read('s', 0, 100)
        expect(
          read.ok && read.value.kind === 'changes' && read.value.changes.map((c) => c.position),
        ).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
        await close()
      })

      test('a log built over a transaction commits with it, and leaves nothing when it rolls back', async () => {
        const { log, rolledBack, close } = await open()
        await log.append('s', puts('a'))
        await rolledBack((inside) => inside.append('s', puts('b', 'c')))
        expect(await log.snapshot('s')).toEqual({
          ok: true,
          value: { head: 1, entries: [{ key: 'a', value: { key: 'a' } }] },
        })
        expect(await log.append('s', puts('d'))).toEqual({ ok: true, value: { head: 2 } })
        await close()
      })

      test('an erased stream holds nothing, starts again from 1, and leaves the others', async () => {
        const { log, close } = await open()
        await log.append('s', puts('a', 'b', 'c'))
        await log.append('t', puts('x'))
        expect(await log.erase('s')).toEqual({ ok: true, value: undefined })
        expect(await log.snapshot('s')).toEqual({ ok: true, value: { head: 0, entries: [] } })
        expect(await log.read('s', 0, 10)).toEqual({
          ok: true,
          value: { kind: 'changes', changes: [], head: 0 },
        })
        // A reader that had read the erased history reloads.
        expect(await log.read('s', 2, 10)).toEqual({ ok: true, value: { kind: 'reload' } })
        expect(await log.append('s', puts('d'))).toEqual({ ok: true, value: { head: 1 } })
        expect(await log.snapshot('t')).toEqual({
          ok: true,
          value: { head: 1, entries: [{ key: 'x', value: { key: 'x' } }] },
        })
        expect(await log.erase('never')).toEqual({ ok: true, value: undefined })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { log, close } = await open()
        await close()
        const results = await Promise.all([
          log.append('s', puts('a')),
          log.read('s', 0, 10),
          log.snapshot('s'),
          log.trim('s', 1),
          log.erase('s'),
        ])
        expect(results.map((r) => (r.ok ? 'ok' : r.failure._tag))).toEqual(
          Array.from({ length: 5 }, () => 'StorageUnavailable'),
        )
      })
    })
  }
}

/** Two ends of a platform's wake: listeners of `stream` on `near`, a notifier anywhere on `far`. */
type OpenWakes = (stream: string) => Promise<{ near: Wake; far: Wake; close: () => Promise<void> }>

/** The objects of a Cloudflare namespace, one per stream, each with its own process. */
function fakeStreamObjects(): StreamObjects & { local(stream: string): Wake } {
  const locals = new Map<string, Wake>()
  const local = (stream: string) => {
    const existing = locals.get(stream)
    if (existing !== undefined) return existing
    const created = inProcessWake()
    locals.set(stream, created)
    return created
  }
  return {
    local,
    get: (stream) => ({ fetch: (request) => receiveWake(request, local(stream)) }),
  }
}

async function waitFor(done: () => boolean) {
  const until = Date.now() + 2000
  while (!done()) {
    if (Date.now() > until) throw new Error('the wake event did not arrive')
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
}

/** Runs the behavior `Wake` promises against every adapter of the port. */
export function wakeConformance(
  postgres: () => Promise<{ pg: PostgresNotifications; close: () => Promise<void> }>,
): void {
  const adapters: Record<string, OpenWakes> = {
    'in-process': async () => {
      const wake = inProcessWake()
      return { near: wake, far: wake, close: async () => {} }
    },
    'postgres LISTEN/NOTIFY': async () => {
      const { pg, close } = await postgres()
      const near = await postgresWake(pg)
      const far = await postgresWake(pg)
      if (!near.ok || !far.ok) throw new Error('the Postgres wake did not start')
      return {
        near: near.value.wake,
        far: far.value.wake,
        close: async () => {
          await near.value.close()
          await far.value.close()
          await close()
        },
      }
    },
    'Durable Object': async (stream) => {
      const objects = fakeStreamObjects()
      return {
        near: durableObjectWake(objects, objects.local(stream)),
        far: durableObjectWake(objects, inProcessWake()),
        close: async () => {},
      }
    },
  }

  const events: WakeEvent[] = [
    { kind: 'changed' },
    { kind: 'rights' },
    { kind: 'live', channel: 'c1', offset: 12, text: 'Bonjour, “monde” ✓' },
    { kind: 'live-end', channel: 'c1' },
  ]

  for (const [name, open] of Object.entries(adapters)) {
    describe(`Wake on ${name}`, () => {
      test('brings every event of a stream to its listeners, in the order sent', async () => {
        const { near, far, close } = await open('conversation:1')
        const first: WakeEvent[] = []
        const second: WakeEvent[] = []
        near.listen('conversation:1', (e) => first.push(e))
        near.listen('conversation:1', (e) => second.push(e))
        for (const event of events)
          expect(await far.notify('conversation:1', event)).toEqual({ ok: true, value: undefined })
        await waitFor(() => first.length === events.length && second.length === events.length)
        expect(first).toEqual(events)
        expect(second).toEqual(events)
        await close()
      })

      test('a listener hears neither other streams nor anything after it stops', async () => {
        const { near, far, close } = await open('index:p')
        const stopped: WakeEvent[] = []
        const staying: WakeEvent[] = []
        const stop = near.listen('index:p', (e) => stopped.push(e))
        near.listen('index:p', (e) => staying.push(e))
        await far.notify('index:p', { kind: 'changed' })
        await waitFor(() => stopped.length === 1 && staying.length === 1)
        stop()
        await far.notify('index:other', { kind: 'changed' })
        await far.notify('index:p', { kind: 'rights' })
        await waitFor(() => staying.length === 2)
        expect(stopped).toEqual([{ kind: 'changed' }])
        expect(staying).toEqual([{ kind: 'changed' }, { kind: 'rights' }])
        await close()
      })

      test('a stream without listeners takes events', async () => {
        const { far, close } = await open('index:q')
        expect(await far.notify('index:q', { kind: 'changed' })).toEqual({
          ok: true,
          value: undefined,
        })
        await close()
      })
    })
  }
}
