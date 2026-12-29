import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases, PostgresDatabase, SqliteDatabase } from '../storage.ts'
import { buttonStore } from './adapters/store.ts'
import type { OwnButton } from './port.ts'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const at = (minute: number) => new Date(Date.UTC(2026, 0, 1, 0, minute))
const button = (id: string, room = 'garden'): OwnButton => ({
  id,
  room,
  name: `Name of ${id}`,
  text: `What ${id} asks`,
})

const on =
  (open: () => Promise<{ db: PostgresDatabase | SqliteDatabase; close: () => Promise<void> }>) =>
  async () => {
    const { db, close } = await open()
    return { store: buttonStore(db), close }
  }

/** Runs the behavior `ButtonStore` promises against every database it is on (ADR 0100). */
export function buttonStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare, { people: ['ada', 'bob'], rooms: {} })
  const adapters = {
    postgres: on(databases.postgres),
    sqlite: on(databases.sqlite),
    d1: on(databases.d1),
  }
  for (const [name, open] of Object.entries(adapters))
    describe(`ButtonStore on ${name}`, () => {
      test('gives each person their own, in the order they were made', async () => {
        const { store, close } = await open()
        for (const [id, minute] of [
          ['b2', 2],
          ['b1', 1],
        ] as const)
          expect(value(await store.add('ada', button(id), at(minute), 9))).toBe(true)
        expect(value(await store.add('bob', button('b3', 'attic'), at(0), 9))).toBe(true)
        expect(value(await store.of('ada'))).toEqual([button('b1'), button('b2')])
        expect(value(await store.of('bob'))).toEqual([button('b3', 'attic')])
        await close()
      })

      test('adds none beyond the most a person may have', async () => {
        const { store, close } = await open()
        expect(value(await store.add('ada', button('b1'), at(1), 1))).toBe(true)
        expect(value(await store.add('ada', button('b2'), at(2), 1))).toBe(false)
        expect(value(await store.add('bob', button('b3'), at(3), 1))).toBe(true)
        expect(value(await store.of('ada'))).toEqual([button('b1')])
        await close()
      })

      test('changes and removes only what is the person’s', async () => {
        const { store, close } = await open()
        value(await store.add('ada', button('b1'), at(1), 9))
        const to = { name: 'Mail', text: 'Sort my mail' }
        expect(value(await store.change('bob', 'b1', to))).toBe(false)
        expect(value(await store.remove('bob', 'b1'))).toBe(false)
        expect(value(await store.of('ada'))).toEqual([button('b1')])
        expect(value(await store.change('ada', 'b1', to))).toBe(true)
        expect(value(await store.of('ada'))).toEqual([{ ...button('b1'), ...to }])
        expect(value(await store.remove('ada', 'b1'))).toBe(true)
        expect(value(await store.remove('ada', 'b1'))).toBe(false)
        await close()
      })

      test('forgets those of everyone that lead to rooms that are erased', async () => {
        const { store, close } = await open()
        value(await store.add('ada', button('b1'), at(1), 9))
        value(await store.add('ada', button('b2', 'attic'), at(2), 9))
        value(await store.add('bob', button('b3'), at(3), 9))
        value(await store.forgetRooms(['garden', 'cellar']))
        expect(value(await store.of('ada'))).toEqual([button('b2', 'attic')])
        expect(value(await store.of('bob'))).toEqual([])
        await close()
      })

      test('says that its storage does not answer', async () => {
        const { store, close } = await open()
        await close()
        expect(await store.of('ada')).toMatchObject({
          ok: false,
          failure: { _tag: 'StorageUnavailable' },
        })
      })
    })
}
