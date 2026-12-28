import { describe, expect, test } from 'bun:test'
import type { AccessStore } from '../authz/port.ts'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases, PostgresDatabase, SqliteDatabase } from '../storage.ts'
import { linkStore } from './adapters/store.ts'
import type { Link, LinkStore } from './port.ts'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}
const at = new Date(Date.UTC(2026, 0, 1))
const link = (over: Partial<Link> = {}): Link => ({
  id: 'l1',
  token: 't1',
  roomId: 'a1',
  kind: 'agent',
  level: 'use',
  madeBy: 'ada',
  fromAccess: false,
  createdAt: at,
  ...over,
})

/**
 * Runs the behavior `LinkStore` promises against every adapter of the port, D1 included, with the
 * accesses that name the links, which end with them.
 */
export function linkStoreConformance(
  bare: ConformanceDatabases,
  accessStore: (db: PostgresDatabase | SqliteDatabase) => AccessStore,
): void {
  const databases = withCast(bare, {
    people: ['ada', 'bob', 'cy', 'dee'],
    rooms: { a1: 'ada', a2: 'ada' },
  })
  type Opened = { store: LinkStore; access: AccessStore; close: () => Promise<void> }
  const adapters: Record<string, () => Promise<Opened>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: linkStore(db), access: accessStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: linkStore(db), access: accessStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: linkStore(db), access: accessStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`LinkStore: ${name}`, () => {
      test('finds a link by what its address holds, and lists those of a room', async () => {
        const { store, close } = await open()
        const later = link({ id: 'l2', token: 't2', level: 'see', createdAt: new Date(+at + 1) })
        value(await store.make(later))
        value(await store.make(link({ fromAccess: true })))
        value(await store.make(link({ id: 'l3', token: 't3', roomId: 'a2' })))
        expect(value(await store.byToken('t1'))).toEqual(link({ fromAccess: true }))
        expect(value(await store.byToken('l1'))).toBeNull()
        expect(value(await store.get('l2'))).toEqual(later)
        expect(value(await store.of(['a1'])).map(({ id }) => id)).toEqual(['l1', 'l2'])
        expect(value(await store.of([]))).toEqual([])
        expect(await store.make(link({ id: 'l4', token: 't4', roomId: 'gone' }))).toMatchObject({
          ok: false,
          failure: { _tag: 'NotFound' },
        })
        await close()
      })

      test('ends, as it closes, the access of everyone who came by it, and no other', async () => {
        const { store, access, close } = await open()
        value(await store.make(link()))
        value(await store.make(link({ id: 'l2', token: 't2' })))
        const give = async (personId: string, by?: string) =>
          value(
            await access.give('agent', 'a1', {
              to: { kind: 'person', personId },
              level: 'use',
              givenBy: 'ada',
              givenAt: at,
              ...(by === undefined ? {} : { link: by }),
            }),
          )
        await give('bob', 'l1')
        await give('cy', 'l1')
        await give('cy')
        await give('dee', 'l2')
        expect(value(await access.through('l1'))).toEqual(['bob', 'cy'])
        expect(value(await store.close('l1'))).toBe(true)
        expect(value(await store.close('l1'))).toBe(false)
        const left = value(await access.of('agent', 'a1'))
        expect(left.map(({ to, link: by }) => [to, by])).toEqual([
          [{ kind: 'person', personId: 'cy' }, undefined],
          [{ kind: 'person', personId: 'dee' }, 'l2'],
        ])
        // Someone who was on their way in finds it closed.
        const late = await access.give('agent', 'a1', {
          to: { kind: 'person', personId: 'bob' },
          level: 'use',
          givenBy: 'ada',
          givenAt: at,
          link: 'l1',
        })
        expect(late).toMatchObject({ ok: false, failure: { _tag: 'NotFound' } })
        await close()
      })

      test('hands over to an account what a guest had by links alone', async () => {
        const { store, access, close } = await open()
        value(await store.make(link()))
        value(await store.make(link({ id: 'l2', token: 't2', roomId: 'a2' })))
        const give = async (id: string, personId: string, by?: string) =>
          value(
            await access.give('agent', id, {
              to: { kind: 'person', personId },
              level: 'see',
              givenBy: 'ada',
              givenAt: at,
              ...(by === undefined ? {} : { link: by }),
            }),
          )
        await give('a1', 'bob', 'l1')
        await give('a1', 'cy', 'l1')
        await give('a2', 'bob', 'l2')
        await give('a2', 'bob')
        value(await access.handOver('bob', 'cy'))
        expect(value(await access.through('l1'))).toEqual(['cy'])
        expect(value(await access.through('l2'))).toEqual(['cy'])
        expect(value(await access.of('agent', 'a2')).map(({ to }) => to)).toContainEqual({
          kind: 'person',
          personId: 'bob',
        })
        await close()
      })
    })
  }
}
