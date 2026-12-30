import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresFileStore } from './adapters/postgres/store.ts'
import { sqliteFileStore } from './adapters/sqlite/store.ts'
import type { FileStore, ObjectStore, StoredFile } from './port.ts'

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`failed: ${Bun.inspect(result.failure)}`)
  return result.value
}

const streamOf = (chunks: readonly Uint8Array<ArrayBuffer>[], failure?: Error) => {
  let next = 0
  return new ReadableStream<Uint8Array<ArrayBuffer>>({
    pull(controller) {
      const chunk = chunks[next++]
      if (chunk) controller.enqueue(chunk)
      else if (failure) controller.error(failure)
      else controller.close()
    },
  })
}

/** Bytes that no compression or text decoding leaves the same, in pieces of uneven sizes. */
function pieces(size: number): Uint8Array<ArrayBuffer>[] {
  const bytes = new Uint8Array(size)
  for (let at = 0; at < size; at += 65_536)
    crypto.getRandomValues(bytes.subarray(at, Math.min(size, at + 65_536)))
  const cut: Uint8Array<ArrayBuffer>[] = []
  for (let at = 0, step = 1; at < size; at += step, step = (step * 7) % 100_003)
    cut.push(bytes.subarray(at, at + step))
  return cut
}

const read = async (objects: ObjectStore, key: string) => {
  const found = value(await objects.get(key))
  return found === null ? null : new Uint8Array(await new Response(found).arrayBuffer())
}

export type OpenObjects = () => Promise<{
  readonly objects: ObjectStore
  readonly close: () => Promise<void>
}>

const idsOf = (files: readonly StoredFile[]) => files.map(({ id }) => id)

/** Runs the behavior `ObjectStore` promises against each adapter, on the runtime Wica runs it on. */
export function objectStoreConformance(stores: Readonly<Record<string, OpenObjects>>): void {
  for (const [name, open] of Object.entries(stores)) {
    describe(`ObjectStore: ${name}`, () => {
      test('gives back the bytes it was given, and nothing once they are removed', async () => {
        const { objects, close } = await open()
        const key = crypto.randomUUID()
        expect(await read(objects, key)).toBeNull()
        const file = pieces(3_000_000)
        const whole = new Uint8Array(await new Blob(file).arrayBuffer())
        value(await objects.put(key, streamOf(file), whole.length))
        expect(Buffer.compare((await read(objects, key)) as Uint8Array, whole)).toBe(0)
        // Another key is another object.
        expect(await read(objects, crypto.randomUUID())).toBeNull()
        value(await objects.remove(key))
        expect(await read(objects, key)).toBeNull()
        value(await objects.remove(key))
        await close()
      })

      test('keeps an empty object, and replaces one', async () => {
        const { objects, close } = await open()
        const key = crypto.randomUUID()
        value(await objects.put(key, streamOf([]), 0))
        expect(await read(objects, key)).toEqual(new Uint8Array())
        value(await objects.put(key, streamOf([new Uint8Array([1, 2])]), 2))
        expect(await read(objects, key)).toEqual(new Uint8Array([1, 2]))
        await close()
      })

      test('shows nothing of a body that fails half-way', async () => {
        const { objects, close } = await open()
        const key = crypto.randomUUID()
        const cut = await objects.put(
          key,
          streamOf(pieces(1_000_000), new Error('the sender is gone')),
          3_000_000,
        )
        expect(cut.ok).toBe(false)
        expect(await read(objects, key)).toBeNull()
        value(await objects.remove(key))
        await close()
      })

      test('gives an object to a reader who leaves before its end', async () => {
        const { objects, close } = await open()
        const key = crypto.randomUUID()
        const file = pieces(2_000_000)
        value(await objects.put(key, streamOf(file), 2_000_000))
        const reader = value(await objects.get(key))?.getReader()
        expect((await reader?.read())?.value?.length).toBeGreaterThan(0)
        await reader?.cancel()
        expect((await read(objects, key))?.length).toBe(2_000_000)
        await close()
      })
    })
  }
}

const t0 = new Date('2026-12-20T10:00:00.123Z')
const later = (ms: number) => new Date(t0.getTime() + ms)

const file = (id: string, change: Partial<StoredFile> = {}): StoredFile => ({
  id,
  person: 'ada',
  conversationId: 'garden',
  origin: 'call',
  name: 'plan.png',
  mediaType: 'image/png',
  // Larger than a 32-bit number.
  size: 3_999_999_999,
  state: 'arriving',
  createdAt: t0,
  place: 'here',
  copy: null,
  ...change,
})

/** Runs the behavior `FileStore` promises against every adapter of the port. */
export function fileStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
  const adapters: Record<string, () => Promise<{ store: FileStore; close: () => Promise<void> }>> =
    {
      postgres: async () => {
        const { db, close } = await databases.postgres()
        return { store: postgresFileStore(db), close }
      },
      sqlite: async () => {
        const { db, close } = await databases.sqlite()
        return { store: sqliteFileStore(db), close }
      },
      d1: async () => {
        const { db, close } = await databases.d1()
        return { store: sqliteFileStore(db), close }
      },
    }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`FileStore on ${name}`, () => {
      test('keeps a record as it was written, once', async () => {
        const { store, close } = await open()
        expect(value(await store.get('a'))).toBeNull()
        expect(value(await store.insert(file('a')))).toBe(true)
        expect(value(await store.get('a'))).toEqual(file('a'))
        expect((await store.insert(file('a', { person: 'bob' }))).ok).toBe(false)
        expect(value(await store.get('a'))?.person).toBe('ada')
        await close()
      })

      test('lists the files of conversations, the oldest first', async () => {
        const { store, close } = await open()
        value(await store.insert(file('b', { createdAt: later(1) })))
        value(await store.insert(file('c')))
        value(await store.insert(file('d', { conversationId: 'kitchen', createdAt: later(2) })))
        value(await store.insert(file('e', { conversationId: 'attic' })))
        const ids = async (...conversations: string[]) =>
          value(await store.of(conversations)).map(({ id }) => id)
        expect(await ids('garden')).toEqual(['c', 'b'])
        expect(await ids('garden', 'kitchen')).toEqual(['c', 'b', 'd'])
        expect(await ids()).toEqual([])
        // More conversations than one statement takes on D1.
        expect(await ids(...Array.from({ length: 150 }, (_, n) => `c${n}`), 'attic')).toEqual(['e'])
        await close()
      })

      test('changes a record only from the states and the age it is asked for', async () => {
        const { store, close } = await open()
        value(await store.insert(file('a')))
        const move = async (...asked: Parameters<FileStore['move']>) =>
          value(await store.move(...asked))
        expect(await move('a', { from: ['waiting'] }, { state: 'kept' })).toBe(false)
        expect(await move('b', { from: ['arriving'] }, { state: 'kept' })).toBe(false)
        const before = later(-1)
        expect(await move('a', { from: ['arriving'], before }, { state: 'leaving' })).toBe(false)
        expect(value(await store.get('a'))).toEqual(file('a'))
        const at = later(5)
        expect(
          await move('a', { from: ['leaving', 'arriving'] }, { state: 'waiting', createdAt: at }),
        ).toBe(true)
        expect(value(await store.get('a'))).toEqual(file('a', { state: 'waiting', createdAt: at }))
        expect(
          await move('a', { from: ['waiting'], before: at }, { state: 'leaving', name: '' }),
        ).toBe(true)
        expect(value(await store.get('a'))?.name).toBe('')
        await close()
      })

      test('lets a person’s files begin only while they fit together', async () => {
        const { store, close } = await open()
        const within = { person: 'ada', size: 40, most: 100, arrivingSince: later(-10) }
        const used = async () => value(await store.used('ada', within.arrivingSince))
        expect(await used()).toBe(0)
        // What no longer arrives, leaves or is lost does not count, nor what is someone else's.
        value(await store.insert(file('cut', { size: 40, createdAt: later(-10) })))
        value(await store.insert(file('leaving', { size: 40, state: 'leaving' })))
        value(await store.insert(file('lost', { size: 40, state: 'lost' })))
        value(await store.insert(file('other', { size: 40, state: 'kept', person: 'bob' })))
        expect(await used()).toBe(0)
        const three = await Promise.all(
          ['a', 'b', 'c'].map(async (id) =>
            value(await store.insert(file(id, { size: 40 }), within)),
          ),
        )
        expect(three.filter(Boolean)).toHaveLength(2)
        expect(await used()).toBe(80)
        const refused = ['a', 'b', 'c'][three.indexOf(false)]!
        expect(value(await store.get(refused))).toBeNull()
        // Exactly the limit fits, and a file whose record is there counts once.
        expect(value(await store.insert(file('d', { size: 40 }), { ...within, most: 120 }))).toBe(
          true,
        )
        expect(value(await store.get('d'))).toEqual(file('d', { size: 40 }))
        const again = { from: ['arriving', 'leaving'], within: { ...within, most: 120 } } as const
        expect(value(await store.move('d', again, { state: 'arriving' }))).toBe(true)
        expect(value(await store.move('leaving', again, { state: 'arriving' }))).toBe(false)
        expect(value(await store.get('leaving'))?.state).toBe('leaving')
        await close()
      })

      test('removes only the record of a file that is leaving', async () => {
        const { store, close } = await open()
        value(await store.insert(file('a')))
        value(await store.insert(file('b', { state: 'leaving' })))
        for (const id of ['a', 'b', 'c']) value(await store.remove(id))
        expect(value(await store.get('a'))).not.toBeNull()
        expect(value(await store.get('b'))).toBeNull()
        await close()
      })

      test('gives what is due page by page, everyone’s or one person’s', async () => {
        const { store, close } = await open()
        for (const id of ['a', 'b', 'c', 'd'])
          value(await store.insert(file(id, { person: id === 'c' ? 'bob' : 'ada' })))
        value(await store.insert(file('young', { createdAt: later(10) })))
        value(await store.insert(file('kept', { state: 'kept' })))
        const due = async (after: string, person?: string) =>
          value(
            await store.due({
              states: ['arriving', 'leaving'],
              before: later(1),
              after,
              limit: 2,
              ...(person === undefined ? {} : { person }),
            }),
          ).map(({ id }) => id)
        expect(await due('')).toEqual(['a', 'b'])
        expect(await due('b')).toEqual(['c', 'd'])
        expect(await due('d')).toEqual([])
        expect(await due('a', 'ada')).toEqual(['b', 'd'])
        await close()
      })

      test('follows each file from one place to another, and back', async () => {
        const { store, close } = await open()
        for (const id of ['a', 'b', 'c'])
          value(await store.insert(file(id, { state: id === 'c' ? 'waiting' : 'kept' })))
        value(await store.insert(file('arriving')))
        value(await store.insert(file('there', { state: 'kept', place: 'bucket' })))
        const missing = async (place: string, after = '', limit = 10) =>
          idsOf(value(await store.missing(place, after, limit)))
        // Only a whole file is copied, page by page.
        expect(await missing('bucket', '', 2)).toEqual(['a', 'b'])
        expect(await missing('bucket', 'b', 2)).toEqual(['c'])
        expect(value(await store.addCopy('a', 'bucket'))).toBe(true)
        expect(value(await store.addCopy('c', 'bucket'))).toBe(true)
        // One copy at most, of a file that is whole and not already there.
        expect(value(await store.addCopy('a', 'attic'))).toBe(false)
        expect(value(await store.addCopy('arriving', 'bucket'))).toBe(false)
        expect(value(await store.addCopy('nobody', 'bucket'))).toBe(false)
        expect(await missing('bucket')).toEqual(['b'])
        expect(value(await store.held('bucket'))).toEqual({ total: 4, whole: 3, named: 3 })
        expect(value(await store.held('here'))).toEqual({ total: 4, whole: 3, named: 4 })

        value(await store.readFrom('bucket'))
        expect(value(await store.get('a'))).toMatchObject({ place: 'bucket', copy: 'here' })
        expect(value(await store.get('b'))).toMatchObject({ place: 'here', copy: null })
        expect(idsOf(value(await store.copiesIn('here', '', 10))).toSorted()).toEqual(['a', 'c'])
        expect(value(await store.copiesIn('here', '', 1))).toHaveLength(1)
        expect(idsOf(value(await store.copiesIn('here', 'a', 10)))).toEqual(['c'])
        expect(value(await store.copiesIn('bucket', '', 10))).toEqual([])

        // A copy is forgotten only in the place it is in.
        value(await store.dropCopy('a', 'bucket'))
        expect(value(await store.get('a'))?.copy).toBe('here')
        value(await store.dropCopy('a', 'here'))
        expect(value(await store.get('a'))).toMatchObject({ place: 'bucket', copy: null })
        expect(value(await store.held('here'))).toEqual({ total: 4, whole: 2, named: 3 })
        await close()
      })

      test('reads the files a place holds alone from another one, once they are given up', async () => {
        const { store, close } = await open()
        value(await store.insert(file('alone', { state: 'kept' })))
        value(await store.insert(file('copied', { state: 'kept' })))
        value(await store.insert(file('arriving')))
        value(await store.insert(file('elsewhere', { state: 'kept', place: 'attic' })))
        value(await store.addCopy('copied', 'bucket'))
        value(await store.giveUp('here', 'bucket'))
        const places = async (...ids: string[]) =>
          Promise.all(ids.map(async (id) => value(await store.get(id))?.place))
        expect(await places('alone', 'copied', 'arriving', 'elsewhere')).toEqual([
          'bucket',
          'here',
          'here',
          'attic',
        ])
        // A record that begins again names one place.
        const again = { state: 'arriving', copy: null } as const
        expect(value(await store.move('copied', { from: ['kept'] }, again))).toBe(true)
        expect(value(await store.get('copied'))).toMatchObject(again)
        await close()
      })

      test('loses the files only a place holds, and finds them again', async () => {
        const { store, close } = await open()
        value(await store.insert(file('alone', { state: 'kept' })))
        value(await store.insert(file('copied', { state: 'kept' })))
        value(await store.insert(file('moved', { state: 'kept', place: 'bucket' })))
        value(await store.insert(file('arriving')))
        value(await store.insert(file('elsewhere', { state: 'waiting', place: 'attic' })))
        value(await store.addCopy('copied', 'bucket'))
        value(await store.addCopy('moved', 'here'))
        expect(value(await store.counted('here'))).toEqual({ alone: 1, lost: 0 })
        // Asked twice, it changes nothing more.
        for (let time = 0; time < 2; time++) value(await store.lose('here'))
        const now = async (id: string) => value(await store.get(id))
        expect(await now('alone')).toMatchObject({ state: 'lost', place: 'here' })
        expect(await now('copied')).toMatchObject({ state: 'kept', place: 'bucket', copy: null })
        expect(await now('moved')).toMatchObject({ state: 'kept', place: 'bucket', copy: null })
        expect(await now('arriving')).toMatchObject({ state: 'leaving', name: '' })
        expect(await now('elsewhere')).toMatchObject({ state: 'waiting', place: 'attic' })
        expect(value(await store.counted('here'))).toEqual({ alone: 0, lost: 1 })
        // A lost file is no whole one, so that no change of place waits for it.
        expect(idsOf(value(await store.missing('bucket', '', 10)))).toEqual(['elsewhere'])
        value(await store.regain('attic'))
        expect((await now('alone'))?.state).toBe('lost')
        value(await store.regain('here'))
        expect(await now('alone')).toMatchObject({
          state: 'waiting',
          place: 'here',
          name: 'plan.png',
        })
        await close()
      })

      test('counts no file when there is none', async () => {
        const { store, close } = await open()
        expect(value(await store.held('here'))).toEqual({ total: 0, whole: 0, named: 0 })
        await close()
      })

      test('says so when its database is gone', async () => {
        const { store, close } = await open()
        await close()
        const failed = await store.get('a')
        expect(failed.ok ? null : failed.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
