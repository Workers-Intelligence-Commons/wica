import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import { shelfStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { ConformanceDatabases, PostgresDatabase, SqliteSyncDatabase } from '../storage.ts'
import type { SyncLog, SyncLogOn } from '../sync/port.ts'
import { postgresShelfStore } from './adapters/postgres/store.ts'
import { sqliteShelfStore } from './adapters/sqlite/store.ts'
import type { ShelfStore, WholeThing } from './port.ts'

type Changed = (stream: string) => Promise<void>
type Opened = {
  readonly store: ShelfStore
  readonly log: SyncLog
  readonly close: () => Promise<void>
}

const at = (minutes: number) => new Date(Date.UTC(2026, 11, 5, 10, minutes))

const thing = (overrides: Partial<WholeThing> = {}): WholeThing => ({
  id: 't1',
  room: 'r1',
  kind: 'text',
  name: 'Letter',
  folder: null,
  source: null,
  fileId: null,
  mediaType: null,
  size: null,
  revision: 1,
  version: 1,
  by: 'person:ada',
  askedBy: null,
  excerpt: 'Dear all',
  body: 'Dear all',
  data: null,
  createdAt: at(0),
  updatedAt: at(0),
  takenAt: null,
  openedAt: null,
  ...overrides,
})

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

const entries = async (log: SyncLog, room = 'r1') =>
  value(await log.snapshot(shelfStream(room))).entries

/** Runs the behavior `ShelfStore` promises against every adapter of the port. */
export function shelfStoreConformance(
  bare: ConformanceDatabases,
  logs: {
    readonly postgres: SyncLogOn<PostgresDatabase>
    readonly sqlite: SyncLogOn<SqliteSyncDatabase>
  },
  /** Adapters that run apart from the suite, such as inside a Durable Object, by name. */
  remote: Readonly<
    Record<
      string,
      (changed?: Changed) => Promise<{
        readonly shelf: ShelfStore
        readonly log: SyncLog
        readonly close: () => Promise<void>
      }>
    >
  > = {},
): void {
  const databases = withCast(bare)
  const adapters: Record<string, (changed?: Changed) => Promise<Opened>> = {
    postgres: async (changed) => {
      const { db, close } = await databases.postgres()
      return {
        store: postgresShelfStore(db, logs.postgres, changed),
        log: logs.postgres(db),
        close,
      }
    },
    sqlite: async (changed) => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteShelfStore(db, logs.sqlite, changed), log: logs.sqlite(db), close }
    },
  }
  for (const [name, open] of Object.entries(remote))
    adapters[name] = async (changed) => {
      const { shelf, log, close } = await open(changed)
      return { store: shelf, log, close }
    }

  for (const [name, open] of Object.entries(adapters)) {
    describe(`ShelfStore on ${name}`, () => {
      test('keeps things of every kind, and tells the readers of the shelf without the text', async () => {
        const woken: string[] = []
        const { store, log, close } = await open(async (stream) => void woken.push(stream))
        const page = thing({
          id: 'p1',
          kind: 'page',
          source: 'call:c1',
          version: 0,
          excerpt: '',
          body: '<p>Hi</p>',
          data: '{"n":1}',
          createdAt: at(1),
        })
        const file = thing({
          id: 'f1',
          kind: 'file',
          source: 'file:x',
          fileId: 'x',
          mediaType: 'image/png',
          size: 5_000_000_000,
          version: 0,
          excerpt: '',
          body: null,
          createdAt: at(2),
        })
        for (const one of [thing(), page, file])
          expect(value(await store.add(one, null))).toBe(true)
        value(await store.add(thing({ id: 'other', room: 'r2' }), null))
        for (const one of [thing(), page, file]) expect(value(await store.get(one.id))).toEqual(one)
        expect(value(await store.get('nothing'))).toBeNull()
        const { body: _body, data: _data, ...head } = file
        const listed = value(await store.of(['r1']))
        expect(listed.map(({ id }) => id)).toEqual(['t1', 'p1', 'f1'])
        expect(listed[2]).toEqual(head)
        expect(value(await store.of(['r1', 'r2'])).length).toBe(4)
        expect(value(await store.of([]))).toEqual([])
        expect(value(await store.from('r1', 'call:c1'))?.id).toBe('p1')
        expect(value(await store.from('r2', 'call:c1'))).toBeNull()
        const told = await entries(log)
        expect(told.map(({ key }) => key).toSorted()).toEqual(['f1', 'p1', 't1'])
        expect(told.find(({ key }) => key === 't1')?.value).toMatchObject({
          name: 'Letter',
          version: 1,
          by: { kind: 'person', id: 'ada' },
          excerpt: 'Dear all',
        })
        expect(JSON.stringify(told)).not.toContain('<p>Hi</p>')
        expect(woken).toEqual([...Array(3).fill(shelfStream('r1')), shelfStream('r2')])
        await close()
      })

      test('keeps once what comes from one source, or under one identifier', async () => {
        const { store, close } = await open()
        const page = thing({ id: 'p1', kind: 'page', source: 'call:c1', askedBy: ['bob', 'dora'] })
        value(await store.add(page, null))
        expect(value(await store.add({ ...page, id: 'p2' }, null))).toBe(false)
        expect(value(await store.add({ ...page, source: null, name: 'Again' }, null))).toBe(false)
        expect(value(await store.of(['r1'])).map((it) => it.name)).toEqual(['Letter'])
        // The same source may be kept in another room, and things without one never meet.
        expect(value(await store.add({ ...page, id: 'p3', room: 'r2' }, null))).toBe(true)
        expect(value(await store.add(thing({ id: 't2' }), null))).toBe(true)
        expect(value(await store.add(thing({ id: 't3' }), null))).toBe(true)
        await close()
      })

      test('changes a thing only at the revision its writer read', async () => {
        const { store, log, close } = await open()
        value(await store.add(thing(), 'made'))
        const second = {
          version: 2,
          text: 'Dear friends',
          by: 'agent:a1' as const,
          at: at(3),
        }
        const patch = {
          body: second.text,
          excerpt: second.text,
          version: 2,
          by: second.by,
          updatedAt: at(3),
        }
        const changed = value(
          await store.change('t1', 1, patch, { version: second, action: 'save' }),
        )
        expect(changed).toEqual(thing({ ...patch, revision: 2 }))
        expect(value(await store.get('t1'))).toEqual(changed)
        const stale = await store.change(
          't1',
          1,
          { ...patch, body: 'lost' },
          { version: { ...second, version: 3 }, action: 'late' },
        )
        expect(stale.ok ? null : stale.failure._tag).toBe('Stale')
        const gone = await store.change('nothing', 1, { name: 'x' })
        expect(gone.ok ? null : gone.failure._tag).toBe('Stale')
        expect(value(await store.get('t1'))?.body).toBe('Dear friends')
        expect(value(await store.versions('t1'))).toEqual([
          { version: 2, by: 'agent:a1', at: at(3) },
          { version: 1, by: 'person:ada', at: at(0) },
        ])
        expect(value(await store.version('t1', 1))).toEqual({
          version: 1,
          text: 'Dear all',
          by: 'person:ada',
          at: at(0),
        })
        expect(value(await store.version('t1', 9))).toBeNull()
        expect(value(await store.acted('t1', 'save'))).toBe(true)
        expect(value(await store.acted('t1', 'made'))).toBe(true)
        expect(value(await store.acted('t1', 'late'))).toBe(false)
        expect((await entries(log))[0]?.value).toMatchObject({
          version: 2,
          excerpt: 'Dear friends',
        })
        // A version that is passed over leaves the history with the change that made it so.
        const third = { ...second, version: 3, text: 'Dear friends,' }
        value(
          await store.change(
            't1',
            2,
            { body: third.text, version: 3 },
            { version: third, without: [2] },
          ),
        )
        expect(value(await store.versions('t1')).map(({ version }) => version)).toEqual([3, 1])
        // The save that made it is known all the same, should it come again.
        expect(value(await store.acted('t1', 'save'))).toBe(true)
        await close()
      })

      test('moves, takes off and puts back things together', async () => {
        const { store, log, close } = await open()
        for (const id of ['folder', 'a', 'b'])
          value(await store.add(thing({ id, kind: id === 'folder' ? 'folder' : 'text' }), null))
        value(await store.arrange(['a', 'b'], { folder: 'folder' }))
        expect(value(await store.of(['r1'])).map(({ folder }) => folder)).toEqual([
          'folder',
          'folder',
          null,
        ])
        value(await store.arrange(['a', 'folder'], { takenAt: at(5) }))
        expect(value(await store.get('a'))).toMatchObject({ takenAt: at(5), revision: 3 })
        expect(value(await store.get('b'))?.takenAt).toBeNull()
        expect(value(await store.firstTakenAt())).toEqual(at(5))
        expect(value(await store.takenBefore(at(4), 10))).toEqual([])
        expect(value(await store.takenBefore(at(5), 1)).length).toBe(1)
        expect(value(await store.takenBefore(at(6), 10)).map(({ id }) => id)).toEqual([
          'a',
          'folder',
        ])
        const taken = (await entries(log)).find(({ key }) => key === 'a')
        expect(taken?.value).toMatchObject({ takenAt: at(5).toISOString() })
        value(await store.arrange(['a', 'folder'], { takenAt: null }))
        expect(value(await store.firstTakenAt())).toBeNull()
        value(await store.arrange([], { takenAt: at(5) }))
        await close()
      })

      test('says what is open, one thing at a time in each room', async () => {
        const { store, close } = await open()
        for (const [id, room] of [
          ['a', 'r1'],
          ['b', 'r1'],
          ['c', 'r2'],
        ] as const)
          value(await store.add(thing({ id, room }), null))
        value(await store.open('r1', 'a', at(1)))
        value(await store.open('r2', 'c', at(2)))
        value(await store.open('r1', 'b', at(3)))
        const openIn = async (room: string) =>
          value(await store.of([room])).flatMap((it) => (it.openedAt ? [[it.id, it.openedAt]] : []))
        expect(await openIn('r1')).toEqual([['b', at(3)]])
        // A thing of another room is not opened in this one.
        value(await store.open('r1', 'c', at(4)))
        expect(await openIn('r1')).toEqual([])
        expect(await openIn('r2')).toEqual([['c', at(2)]])
        value(await store.open('r2', null, at(5)))
        expect(await openIn('r2')).toEqual([])
        await close()
      })

      test('erases things and shelves, their versions and what the streams said', async () => {
        const { store, log, close } = await open()
        for (const id of ['a', 'b']) value(await store.add(thing({ id }), null))
        for (const room of ['r2', 'r3']) value(await store.add(thing({ id: room, room }), null))
        value(await store.erase('r1', ['a', 'r2']))
        expect(value(await store.get('a'))).toBeNull()
        expect(value(await store.versions('a'))).toEqual([])
        // Only what is in the room named goes.
        expect(value(await store.get('r2'))).not.toBeNull()
        expect((await entries(log)).map(({ key }) => key)).toEqual(['b'])
        const history = value(await log.read(shelfStream('r1'), 0, 100))
        expect(history.kind).toBe('reload')
        value(await store.eraseRooms(['r2', 'r1', 'nowhere']))
        expect(value(await store.of(['r1', 'r2', 'r3'])).map(({ id }) => id)).toEqual(['r3'])
        expect(value(await store.versions('b'))).toEqual([])
        expect(value(await log.snapshot(shelfStream('r1')))).toEqual({ head: 0, entries: [] })
        await close()
      })

      test('fails with StorageUnavailable when the database is gone', async () => {
        const { store, close } = await open()
        await close()
        const results = await Promise.all([
          store.of(['r1']),
          store.get('t1'),
          store.from('r1', 's'),
          store.add(thing(), null),
          store.change('t1', 1, { name: 'x' }),
          store.arrange(['t1'], { folder: null }),
          store.versions('t1'),
          store.version('t1', 1),
          store.acted('t1', 'x'),
          store.open('r1', null, at(0)),
          store.takenBefore(at(0), 1),
          store.firstTakenAt(),
          store.erase('r1', ['t1']),
          store.eraseRooms(['r1']),
        ])
        expect(results.map((r) => (r.ok ? 'ok' : r.failure._tag))).toEqual(
          results.map(() => 'StorageUnavailable'),
        )
      })
    })
  }
}
