import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { ConformanceDatabases, PostgresDatabase, SqliteSyncDatabase } from '../storage.ts'
import type { SyncLog, SyncLogOn } from '../sync/port.ts'
import { postgresSeenStore } from './adapters/postgres/store.ts'
import { sqliteSeenStore } from './adapters/sqlite/store.ts'
import type { SeenMark, SeenStore } from './port.ts'

type Changed = (stream: string) => Promise<void>
type Opened = {
  readonly seen: SeenStore
  readonly log: SyncLog
  readonly close: () => Promise<void>
}

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`failed: ${JSON.stringify(result.failure)}`)
  return result.value
}
const mark = (journal: string, upTo: number, alone: readonly number[] = []): SeenMark => ({
  journal,
  upTo,
  alone,
})

/**
 * Runs the behavior `SeenStore` promises against every adapter of the port (ADR 0075). `remote`:
 * the adapters that run apart from the suite, such as inside a Durable Object, by name.
 */
export function seenStoreConformance(
  bare: ConformanceDatabases,
  logs: {
    readonly postgres: SyncLogOn<PostgresDatabase>
    readonly sqlite: SyncLogOn<SqliteSyncDatabase>
  },
  remote: Readonly<Record<string, (changed?: Changed) => Promise<Opened>>> = {},
): void {
  const databases = withCast(bare)
  const adapters: Record<string, (changed?: Changed) => Promise<Opened>> = {
    postgres: async (changed) => {
      const { db, close } = await databases.postgres()
      return {
        seen: postgresSeenStore(db, logs.postgres, changed),
        log: logs.postgres(db),
        close,
      }
    },
    sqlite: async (changed) => {
      const { db, close } = await databases.sqlite()
      return { seen: sqliteSeenStore(db, logs.sqlite, changed), log: logs.sqlite(db), close }
    },
    ...remote,
  }
  for (const [name, open] of Object.entries(adapters)) {
    /** What the clients of the person read of what they have seen. */
    const inIndex = async (log: SyncLog, personId: string) =>
      value(await log.snapshot(indexStream(personId)))
        .entries.filter(({ key }) => key.startsWith('seen:'))
        .map((entry) => entry.value as unknown as SeenMark)

    describe(`SeenStore on ${name}`, () => {
      test('keeps what each person has seen, for them alone, and gives it to their index', async () => {
        const { seen, log, close } = await open()
        value(await seen.mark('ada', [mark('garden', 3), mark('papers', 0, [4, 2])]))
        value(await seen.mark('bob', [mark('garden', 1)]))
        const ofAda = [mark('garden', 3), mark('papers', 0, [2, 4])]
        expect(value(await seen.of('ada'))).toEqual(ofAda)
        expect(value(await seen.of('bob'))).toEqual([mark('garden', 1)])
        expect(value(await seen.of('eve'))).toEqual([])
        expect(await inIndex(log, 'ada')).toEqual(ofAda)
        expect(await inIndex(log, 'bob')).toEqual([mark('garden', 1)])
        await close()
      })

      test('keeps what a person saw of a room someone else has, wherever that room is kept', async () => {
        const { seen, log, close } = await open()
        const kept = [mark('elsewhere', 4), mark('share:garden', 1), mark('share:elsewhere', 1)]
        value(await seen.mark('bob', kept))
        value(await seen.mark('bob', [mark('elsewhere', 6)]))
        const now = [mark('elsewhere', 6), mark('share:elsewhere', 1), mark('share:garden', 1)]
        expect(value(await seen.of('bob'))).toEqual(now)
        expect(await inIndex(log, 'bob')).toEqual(now)
        await close()
      })

      test('never makes unseen what was seen, whatever comes late', async () => {
        const { seen, log, close } = await open()
        value(await seen.mark('ada', [mark('garden', 5, [8])]))
        // A device that was away since long before tells what it knows.
        value(await seen.mark('ada', [mark('garden', 2, [3, 7])]))
        expect(value(await seen.of('ada'))).toEqual([mark('garden', 5, [7, 8])])
        // What everything before it covers is not kept twice.
        value(await seen.mark('ada', [mark('garden', 7)]))
        expect(value(await seen.of('ada'))).toEqual([mark('garden', 7, [8])])
        expect(await inIndex(log, 'ada')).toEqual([mark('garden', 7, [8])])
        await close()
      })

      test('keeps all that several devices write at once', async () => {
        const { seen, log, close } = await open()
        const places = Array.from({ length: 12 }, (_, i) => i + 2)
        const wrote = await Promise.all(
          places.map((place, i) =>
            seen.mark('ada', [mark('garden', i % 3, [place]), mark(`room${i % 2}`, i)]),
          ),
        )
        for (const one of wrote) value(one)
        const all = [mark('garden', 2, places.slice(1)), mark('room0', 10), mark('room1', 11)]
        expect(value(await seen.of('ada'))).toEqual(all)
        expect(await inIndex(log, 'ada')).toEqual(all)
        await close()
      })

      test('takes several marks of one journal as one', async () => {
        const { seen, close } = await open()
        value(await seen.mark('ada', [mark('garden', 1, [5]), mark('garden', 3, [4, 6])]))
        expect(value(await seen.of('ada'))).toEqual([mark('garden', 3, [4, 5, 6])])
        await close()
      })

      test('wakes the readers of the index once they can read the change, and only for a change', async () => {
        const read: unknown[] = []
        let log: SyncLog | undefined
        const opened = await open(async (stream) => {
          const { head } = value(await log!.snapshot(stream))
          read.push([stream, head])
        })
        ;({ log } = opened)
        const { seen, close } = opened
        value(await seen.mark('ada', [mark('garden', 3)]))
        value(await seen.mark('ada', [mark('garden', 3), mark('garden', 1, [2])]))
        value(await seen.mark('ada', []))
        expect(read).toEqual([[indexStream('ada'), 1]])
        await close()
      })

      test('forgets the journals it is told, of that person alone', async () => {
        const { seen, log, close } = await open()
        value(await seen.mark('ada', [mark('garden', 3), mark('garden~1', 2), mark('papers', 1)]))
        value(await seen.mark('bob', [mark('garden', 1)]))
        value(await seen.forget('ada', ['garden', 'garden~1', 'nothing']))
        expect(value(await seen.of('ada'))).toEqual([mark('papers', 1)])
        expect(await inIndex(log, 'ada')).toEqual([mark('papers', 1)])
        expect(value(await seen.of('bob'))).toEqual([mark('garden', 1)])
        await close()
      })

      test('says that its storage does not answer', async () => {
        const { seen, close } = await open()
        await close()
        for (const result of [
          await seen.mark('ada', [mark('garden', 1)]),
          await seen.of('ada'),
          await seen.forget('ada', ['garden']),
        ])
          expect(result).toMatchObject({ ok: false, failure: { _tag: 'StorageUnavailable' } })
      })
    })
  }
}
