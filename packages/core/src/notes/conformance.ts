import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresNoteStore } from './adapters/postgres/store.ts'
import { sqliteNoteStore } from './adapters/sqlite/store.ts'
import type { NoteReader, NoteRoot, NoteStore } from './port.ts'

type OpenStore = () => Promise<{ store: NoteStore; close: () => Promise<void> }>

const t0 = new Date('2026-12-20T10:00:00.123Z')
const t1 = new Date('2026-12-20T10:05:00.456Z')
const garden: NoteRoot = { kind: 'agent', id: 'garden' }
const ada: NoteRoot = { kind: 'person', id: 'ada' }

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`failed: ${JSON.stringify(result.failure)}`)
  return result.value
}
const failure = (result: { ok: true } | { ok: false; failure: unknown }) =>
  result.ok ? null : result.failure

/** Runs the behavior `NoteStore` promises against every adapter of the port. */
export function noteStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresNoteStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteNoteStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteNoteStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`NoteStore on ${name}`, () => {
      test('writes a note at version 1, then one more at each change it names', async () => {
        const { store, close } = await open()
        expect(value(await store.read(garden, 'general.md'))).toBeNull()
        const first = value(
          await store.write(
            {
              root: garden,
              path: 'general.md',
              text: 'Ada sows in February.',
              links: [],
              askedBy: [],
            },
            null,
            t0,
          ),
        )
        expect(first).toEqual({
          root: garden,
          path: 'general.md',
          text: 'Ada sows in February.',
          links: [],
          askedBy: [],
          version: 1,
          updatedAt: t0,
        })
        const second = value(
          await store.write(
            {
              root: garden,
              path: 'general.md',
              text: 'Ada sows in March.',
              links: ['c:1'],
              askedBy: ['bob'],
            },
            1,
            t1,
          ),
        )
        expect(second).toMatchObject({
          version: 2,
          links: ['c:1'],
          askedBy: ['bob'],
          updatedAt: t1,
        })
        expect(value(await store.read(garden, 'general.md'))).toEqual(second)
        // The same path under another root is another note.
        expect(value(await store.read(ada, 'general.md'))).toBeNull()
        await close()
      })

      test('refuses a write that names a version the note is no longer at', async () => {
        const { store, close } = await open()
        const note = { root: garden, path: 'a.md', text: 'one', links: [], askedBy: [] }
        value(await store.write(note, null, t0))
        value(await store.write({ ...note, text: 'two' }, 1, t0))
        expect(failure(await store.write({ ...note, text: 'three' }, 1, t1))).toEqual({
          _tag: 'Stale',
          path: 'a.md',
          current: 2,
        })
        expect(failure(await store.write({ ...note, text: 'again' }, null, t1))).toEqual({
          _tag: 'Stale',
          path: 'a.md',
          current: 2,
        })
        expect(failure(await store.write({ ...note, path: 'b.md' }, 3, t1))).toEqual({
          _tag: 'Stale',
          path: 'b.md',
          current: null,
        })
        expect(value(await store.read(garden, 'a.md'))?.text).toBe('two')
        await close()
      })

      test('lists the notes under a folder by path, without their text', async () => {
        const { store, close } = await open()
        for (const path of ['garden/b.md', 'garden/a.md', 'gardening.md', 'kitchen/x.md', 'g%_.md'])
          value(
            await store.write(
              { root: garden, path, text: 'four', links: [], askedBy: [] },
              null,
              t0,
            ),
          )
        value(
          await store.write(
            { root: ada, path: 'garden/c.md', text: 'x', links: [], askedBy: [] },
            null,
            t0,
          ),
        )
        const listed = value(await store.list(garden, 'garden/'))
        expect(listed.map((n) => n.path)).toEqual(['garden/a.md', 'garden/b.md'])
        expect(listed[0]).toEqual({
          root: garden,
          path: 'garden/a.md',
          links: [],
          askedBy: [],
          version: 1,
          updatedAt: t0,
          size: 4,
        })
        // The characters of a pattern match only themselves.
        expect(value(await store.list(garden, 'g%_')).map((n) => n.path)).toEqual(['g%_.md'])
        expect(value(await store.list(garden, '')).length).toBe(5)
        await close()
      })

      test('moves a note at the version it names, never onto another', async () => {
        const { store, close } = await open()
        value(
          await store.write(
            { root: garden, path: 'a.md', text: 'A', links: [], askedBy: [] },
            null,
            t0,
          ),
        )
        value(
          await store.write(
            { root: garden, path: 'b.md', text: 'B', links: [], askedBy: [] },
            null,
            t0,
          ),
        )
        expect(failure(await store.move(garden, 'a.md', 'b.md', 1, t1))).toEqual({
          _tag: 'PathTaken',
          path: 'b.md',
        })
        expect(failure(await store.move(garden, 'a.md', 'c.md', 2, t1))).toEqual({
          _tag: 'Stale',
          path: 'a.md',
          current: 1,
        })
        const moved = value(await store.move(garden, 'a.md', '.trash/a.md', 1, t1))
        expect(moved).toMatchObject({ path: '.trash/a.md', text: 'A', version: 2, updatedAt: t1 })
        expect(value(await store.read(garden, 'a.md'))).toBeNull()
        expect(value(await store.remove(garden, '.trash/a.md'))).toBe(true)
        expect(value(await store.remove(garden, '.trash/a.md'))).toBe(false)
        await close()
      })

      test('keeps the version of a note each reader last read', async () => {
        const { store, close } = await open()
        const first = { room: 'c1', branch: 0 }
        const other = { room: 'c2', branch: 0 }
        expect(value(await store.readVersion(first, garden, 'a.md'))).toBeNull()
        value(await store.markRead(first, garden, 'a.md', 1))
        value(await store.markRead(first, garden, 'a.md', 3))
        value(await store.markRead(other, garden, 'a.md', 2))
        expect(value(await store.readVersion(first, garden, 'a.md'))).toBe(3)
        expect(value(await store.readVersion(other, garden, 'a.md'))).toBe(2)
        expect(value(await store.readVersion(first, ada, 'a.md'))).toBeNull()
        await close()
      })

      test('keeps apart what each version of a conversation read', async () => {
        const { store, close } = await open()
        const [first, second, third] = [0, 1, 2].map((branch) => ({ room: 'c1', branch })) as [
          NoteReader,
          NoteReader,
          NoteReader,
        ]
        value(await store.markRead(first, garden, 'a.md', 1))
        expect(value(await store.readVersion(second, garden, 'a.md'))).toBeNull()
        value(await store.markRead(second, garden, 'a.md', 1))
        value(await store.markRead(second, garden, 'a.md', 2))
        value(await store.markRead(third, garden, '1/a.md', 5))
        expect(value(await store.readVersion(first, garden, 'a.md'))).toBe(1)
        expect(value(await store.readVersion(second, garden, 'a.md'))).toBe(2)
        expect(value(await store.readVersion(third, garden, 'a.md'))).toBeNull()
        expect(value(await store.readVersion(first, garden, '1/a.md'))).toBeNull()
        await close()
      })
    })
  }
}
