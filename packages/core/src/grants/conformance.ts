import { describe, expect, test } from 'bun:test'
import { type SQL, sql } from 'drizzle-orm'
import { withCast } from '../known-rows.ts'
import { EVERY_GRANT, NO_GRANT } from '../authz/port.ts'
import { type ConformanceDatabases, rowsFrom } from '../storage.ts'
import { grantStore } from './adapters/store.ts'
import type { GrantStore } from './port.ts'

const value = <T>(result: { ok: true; value: T } | { ok: false; failure: unknown }): T => {
  if (!result.ok) throw new Error(JSON.stringify(result.failure))
  return result.value
}

/** A skill of the cast, once its text is `body`. */
const text = (body: string, id = 's2') => ({ name: id, description: id, body })
/** What is accepted of these skills as the cast holds them. */
const asShown = (...ids: readonly string[]) => new Map(ids.map((id) => [id, text(id, id)]))

/** Runs the behavior `GrantStore` promises against every adapter of the port, D1 included. */
export function grantStoreConformance(bare: ConformanceDatabases): void {
  // More than a hundred, which is as many values as D1 takes in one statement.
  const many = Array.from({ length: 120 }, (_, i) => `m${String(i).padStart(3, '0')}`)
  const databases = withCast(bare, {
    machines: Object.fromEntries(['m1', 'm2', ...many].map((id) => [id, 'ada'])),
    endpoints: { e1: 'ada' },
    skills: { s1: 'ada', s2: 'bob', s3: 'bob', s4: 'bob', s5: 'bob' },
  })
  type Opened = {
    store: GrantStore
    change: (statement: SQL) => Promise<unknown>
    close: () => Promise<void>
  }
  const adapters: Record<string, () => Promise<Opened>> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: grantStore(db), change: (it) => rowsFrom(db, sql`${it} returning 1`), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: grantStore(db), change: (it) => rowsFrom(db, sql`${it} returning 1`), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: grantStore(db), change: (it) => rowsFrom(db, sql`${it} returning 1`), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`GrantStore: ${name}`, () => {
      test('gives each Wicamarade exactly what was set, one by one or everything of a kind', async () => {
        const { store, close } = await open()
        const some = { ...NO_GRANT, machine: ['m1', 'm2', 'e1'], skill: null }
        value(await store.set('a1', some))
        value(await store.set('a2', EVERY_GRANT))
        expect(value(await store.of(['a1', 'a2', 'b1']))).toEqual(
          new Map([
            ['a1', some],
            ['a2', EVERY_GRANT],
          ]),
        )
        value(await store.set('a1', { ...NO_GRANT, machine: ['m2'] }))
        value(await store.set('a2', NO_GRANT))
        expect(value(await store.of(['a1', 'a2']))).toEqual(
          new Map([
            ['a1', { ...NO_GRANT, machine: ['m2'] }],
            ['a2', NO_GRANT],
          ]),
        )
        value(await store.set('a1', { ...NO_GRANT, machine: many }))
        expect(value(await store.of(['a1'])).get('a1')?.machine).toEqual(many)
        await close()
      })

      test('keeps the skills of others beside every skill, until the skills are a list', async () => {
        const { store, close } = await open()
        const has = async () => value(await store.of(['a1'])).get('a1')
        const beside = { ...EVERY_GRANT, shared: ['s2', 's3'] }
        value(await store.set('a1', beside, asShown('s2', 's3')))
        expect(await has()).toEqual(beside)
        value(await store.set('a1', { ...EVERY_GRANT, shared: ['s3', 'gone'] }))
        expect(await has()).toEqual({ ...EVERY_GRANT, shared: ['s3'] })
        value(await store.set('a1', { ...EVERY_GRANT, skill: ['s1'], shared: ['s2'] }))
        expect(await has()).toEqual({ ...EVERY_GRANT, skill: ['s1'] })
        value(await store.set('a1', EVERY_GRANT))
        expect(await has()).toEqual(EVERY_GRANT)
        await close()
      })

      test('keeps what was accepted of a skill of someone else, until another text is accepted', async () => {
        const { store, change, close } = await open()
        const kept = async () => value(await store.accepted('a1'))
        const grants = { ...EVERY_GRANT, shared: ['s2'] }
        value(await store.set('a1', { ...NO_GRANT, skill: ['s1', 's2'] }, asShown('s2')))
        expect(await kept()).toEqual(new Map([['s2', text('s2')]]))
        expect(value(await store.newer(['a1', 'a2']))).toEqual(new Map())
        await change(sql`update skills set body = 'second' where id in ('s1', 's2')`)
        value(await store.set('a1', grants))
        expect(await kept()).toEqual(new Map([['s2', text('s2')]]))
        expect(value(await store.newer(['a1', 'a2']))).toEqual(new Map([['a1', ['s2']]]))
        value(await store.set('a1', grants, new Map([['s2', text('second')]])))
        expect(await kept()).toEqual(new Map([['s2', text('second')]]))
        expect(value(await store.newer(['a1']))).toEqual(new Map())
        for (const column of ['name', 'description']) {
          await change(sql`update skills set ${sql.identifier(column)} = 'new' where id = 's2'`)
          expect(value(await store.newer(['a1']))).toEqual(new Map([['a1', ['s2']]]))
          await change(sql`update skills set ${sql.identifier(column)} = 's2' where id = 's2'`)
        }
        await change(sql`delete from skills where id = 's2'`)
        expect(await kept()).toEqual(new Map())
        await close()
      })

      test('leaves out a skill of someone else newly named without the text that was shown', async () => {
        const { store, close } = await open()
        const has = async () => value(await store.of(['a1'])).get('a1')
        value(await store.set('a1', { ...NO_GRANT, skill: ['s1', 's2'] }))
        expect(await has()).toEqual({ ...NO_GRANT, skill: ['s1'] })
        value(await store.set('a1', { ...EVERY_GRANT, shared: ['s2', 's3'] }, asShown('s3')))
        expect(await has()).toEqual({ ...EVERY_GRANT, shared: ['s3'] })
        expect(value(await store.accepted('a1'))).toEqual(asShown('s3'))
        await close()
      })

      test('takes back the skills of someone else that nobody shares any more, alone', async () => {
        const { store, change, close } = await open()
        const reach = (id: string, person: string | null, organization: string | null) =>
          change(sql`insert into skill_access
            (skill_id, person_id, organization_id, level, given_at, from_access)
            values (${id}, ${person}, ${organization}, 'use', (select created_at from skills where id = ${id}), false)`)
        const given = { ...NO_GRANT, skill: ['s1', 's2', 's3', 's4', 's5'] }
        await reach('s2', 'ada', null)
        await reach('s3', null, null)
        await reach('s4', null, 'acme')
        await reach('s5', 'carl', null)
        await change(
          sql`insert into memberships (organization_id, person_id, role) values ('acme', 'ada', 'member')`,
        )
        const left = async () => value(await store.of(['a1'])).get('a1')?.skill
        value(await store.set('a1', given, asShown('s2', 's3', 's4', 's5')))
        value(await store.dropUnshared({ skill: 's2' }))
        value(await store.dropUnshared({ personId: 'bob' }))
        expect(await left()).toEqual(given.skill)
        value(await store.dropUnshared({ personId: 'ada' }))
        expect(await left()).toEqual(['s1', 's2', 's3', 's4'])
        await change(sql`delete from memberships where person_id = 'ada'`)
        value(await store.dropUnshared({ skill: 's4' }))
        expect(await left()).toEqual(['s1', 's2', 's3'])
        expect([...value(await store.accepted('a1')).keys()].toSorted()).toEqual(['s2', 's3'])
        await close()
      })

      test('leaves out a thing that is gone, and refuses an unknown Wicamarade', async () => {
        const { store, close } = await open()
        value(await store.set('a1', EVERY_GRANT))
        value(
          await store.set('a1', { ...NO_GRANT, connector: ['nothing'], machine: ['m2', 'gone'] }),
        )
        expect(value(await store.of(['a1'])).get('a1')).toEqual({ ...NO_GRANT, machine: ['m2'] })
        const none = await store.set('no-agent', NO_GRANT)
        expect(none.ok ? 'set' : none.failure._tag).toBe('NotFound')
        await close()
      })

      test('fails with StorageUnavailable when the storage is gone', async () => {
        const { store, close } = await open()
        await close()
        for (const done of [
          await store.of(['a1']),
          await store.set('a1', NO_GRANT),
          await store.accepted('a1'),
          await store.newer(['a1']),
          await store.dropUnshared({ skill: 's2' }),
        ])
          expect(done.ok ? 'done' : done.failure._tag).toBe('StorageUnavailable')
      })
    })
  }
}
