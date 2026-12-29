import { describe, expect, test } from 'bun:test'
import type { AccessStore } from '../authz/port.ts'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases, PostgresDatabase, SqliteDatabase } from '../storage.ts'
import type { ContactStore } from '../contacts/port.ts'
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
  contactStore: (db: PostgresDatabase | SqliteDatabase) => ContactStore,
): void {
  const databases = withCast(bare, {
    people: ['ada', 'bob', 'cy', 'dee'],
    rooms: { a1: 'ada', a2: 'ada', c1: 'cy' },
  })
  type Opened = {
    store: LinkStore
    access: AccessStore
    db: PostgresDatabase | SqliteDatabase
    close: () => Promise<void>
  }
  const adapters: Record<string, () => Promise<Opened>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: linkStore(db), access: accessStore(db), db, close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: linkStore(db), access: accessStore(db), db, close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: linkStore(db), access: accessStore(db), db, close }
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

      test('opens to nobody its maker or the owner blocked, nor whoever was taken out', async () => {
        const { store, db, close } = await open()
        const contacts = contactStore(db)
        value(await store.make(link({ madeBy: 'bob', fromAccess: true })))
        const opens = async (id: string | null) => value(await store.opensTo('l1', id))
        expect(await opens(null)).toBe(true)
        expect(await opens('cy')).toBe(true)
        value(await contacts.block('ada', 'cy', at))
        value(await contacts.block('bob', 'dee', at))
        expect([await opens('cy'), await opens('dee'), await opens(null)]).toEqual([
          false,
          false,
          true,
        ])
        value(await contacts.unblock('ada', 'cy'))
        expect(await opens('cy')).toBe(true)
        // Nor to whoever blocked the owner, who finds nothing of it once the two are no longer apart.
        value(await contacts.block('cy', 'ada', at))
        expect(await opens('cy')).toBe(false)
        value(await contacts.unblock('cy', 'ada'))
        value(await store.remove(['l1', 'gone'], 'cy'))
        value(await store.remove(['l1'], 'cy'))
        expect(await opens('cy')).toBe(false)
        expect(await store.opensTo('gone', null)).toEqual({ ok: true, value: false })
        // The account of someone who was taken out as a guest does not come in either.
        value(await contacts.unblock('bob', 'dee'))
        value(await store.removeToo('cy', 'dee'))
        expect(await opens('dee')).toBe(false)
        await close()
      })

      test('names the rooms someone linked from an access, and closes their links to an owner’s', async () => {
        const { store, close } = await open()
        value(await store.make(link({ madeBy: 'bob', fromAccess: true })))
        value(await store.make(link({ id: 'l2', token: 't2', roomId: 'a2', madeBy: 'bob' })))
        value(await store.make(link({ id: 'l3', token: 't3', roomId: 'a2' })))
        value(await store.make(link({ id: 'l4', token: 't4', roomId: 'c1', madeBy: 'bob' })))
        expect(value(await store.madeFromAccess('bob'))).toEqual([{ kind: 'agent', id: 'a1' }])
        expect(value(await store.madeFromAccess('ada'))).toEqual([])
        const closed = value(await store.part('ada', 'bob'))
        expect(closed.map(({ id }) => id).toSorted()).toEqual(['a1', 'a2'])
        expect(value(await store.of(['a1', 'a2', 'c1'])).map(({ id }) => id)).toEqual(['l3', 'l4'])
        await close()
      })

      test('hands over nothing of a room whose owner blocked the account', async () => {
        const { store, access, db, close } = await open()
        value(await store.make(link()))
        value(
          await access.give('agent', 'a1', {
            to: { kind: 'person', personId: 'cy' },
            level: 'use',
            givenBy: 'ada',
            givenAt: at,
            link: 'l1',
          }),
        )
        value(await contactStore(db).block('ada', 'dee', at))
        value(await access.handOver('cy', 'dee'))
        expect(value(await access.of('agent', 'a1'))).toEqual([])
        await close()
      })
    })
  }
}
