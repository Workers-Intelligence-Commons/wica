import { describe, expect, test } from 'bun:test'
import { withCast } from '../known-rows.ts'
import type { ConformanceDatabases } from '../storage.ts'
import { postgresSkillStore } from './adapters/postgres/store.ts'
import { sqliteSkillStore } from './adapters/sqlite/store.ts'
import type { Skill, SkillStore } from './port.ts'

type OpenStore = () => Promise<{ store: SkillStore; close: () => Promise<void> }>

const t0 = new Date('2026-12-06T10:00:00.123Z')
const t1 = new Date('2026-12-06T10:05:00.456Z')

/** A skill placed by short names: `ada`, `org:acme`, `instance`. */
function placed(id: string, name: string, owner = 'ada', visibility = 'private'): Skill {
  const ownerValue =
    owner === 'instance'
      ? ({ kind: 'instance' } as const)
      : owner.startsWith('org:')
        ? ({ kind: 'organization', organizationId: owner.slice(4) } as const)
        : ({ kind: 'person', personId: owner } as const)
  const visibilityValue =
    visibility === 'instance'
      ? ({ level: 'instance' } as const)
      : visibility.startsWith('org:')
        ? ({ level: 'organization', organizationId: visibility.slice(4) } as const)
        : ({ level: 'private' } as const)
  return {
    id,
    name,
    description: `Use ${name} when it fits.`,
    body: `# ${name}\n\nDo it well.`,
    placement: { owner: ownerValue, visibility: visibilityValue },
    createdBy: 'ada',
    createdAt: t0,
    updatedAt: t0,
  }
}

const value = <A>(result: { ok: true; value: A } | { ok: false; failure: unknown }): A => {
  if (!result.ok) throw new Error(`failed: ${JSON.stringify(result.failure)}`)
  return result.value
}

const ids = (skills: readonly Skill[]) => skills.map((s) => s.id)

/** Runs the behavior `SkillStore` promises against every adapter of the port. */
export function skillStoreConformance(bare: ConformanceDatabases): void {
  const databases = withCast(bare)
  const adapters: Record<string, OpenStore> = {
    postgres: async () => {
      const { db, close } = await databases.postgres()
      return { store: postgresSkillStore(db), close }
    },
    sqlite: async () => {
      const { db, close } = await databases.sqlite()
      return { store: sqliteSkillStore(db), close }
    },
    d1: async () => {
      const { db, close } = await databases.d1()
      return { store: sqliteSkillStore(db), close }
    },
  }
  for (const [name, open] of Object.entries(adapters)) {
    describe(`SkillStore on ${name}`, () => {
      test('returns a skill as created, with every field', async () => {
        const { store, close } = await open()
        const skill = placed('s1', 'review', 'org:acme', 'org:acme')
        expect(value(await store.create(skill))).toEqual(skill)
        expect(value(await store.get('s1'))).toEqual(skill)
        expect(value(await store.get('nope'))).toBeNull()
        await close()
      })

      test('holds a name once per owner', async () => {
        const { store, close } = await open()
        value(await store.create(placed('s1', 'review')))
        expect(await store.create(placed('s2', 'review'))).toEqual({
          ok: false,
          failure: { _tag: 'NameTaken', name: 'review' },
        })
        // Another owner may use the name.
        value(await store.create(placed('s3', 'review', 'bob')))
        value(await store.create(placed('s4', 'review', 'org:acme', 'org:acme')))
        await close()
      })

      test('changes what a patch names, and refuses a name its owner holds', async () => {
        const { store, close } = await open()
        value(await store.create(placed('s1', 'review')))
        value(await store.create(placed('s2', 'write')))
        const changed = value(
          await store.update(
            's1',
            {
              description: 'Review code.',
              body: 'Read every line.',
              placement: {
                owner: { kind: 'person', personId: 'ada' },
                visibility: { level: 'instance' },
              },
            },
            t1,
          ),
        )
        expect(changed).toEqual({
          ...placed('s1', 'review', 'ada', 'instance'),
          description: 'Review code.',
          body: 'Read every line.',
          updatedAt: t1,
        })
        expect(value(await store.get('s1'))).toEqual(changed)
        expect(await store.update('s1', { name: 'write' }, t1)).toEqual({
          ok: false,
          failure: { _tag: 'NameTaken', name: 'write' },
        })
        // Keeping its own name is no conflict.
        value(await store.update('s1', { name: 'review' }, t1))
        expect(await store.update('nope', { name: 'x' }, t1)).toEqual({
          ok: false,
          failure: { _tag: 'UnknownSkill', skillId: 'nope' },
        })
        await close()
      })

      test('removes a skill once', async () => {
        const { store, close } = await open()
        value(await store.create(placed('s1', 'review')))
        expect(value(await store.remove('s1'))).toBe(true)
        expect(value(await store.remove('s1'))).toBe(false)
        expect(value(await store.get('s1'))).toBeNull()
        await close()
      })

      test('finds what an audience may see by placement, ordered by name then id', async () => {
        const { store, close } = await open()
        for (const skill of [
          placed('a', 'mine'),
          placed('b', 'bobs', 'bob'),
          placed('c', 'bob-shares', 'bob', 'org:acme'),
          placed('d', 'acme-own', 'org:acme', 'org:acme'),
          placed('e', 'beta-own', 'org:beta', 'org:beta'),
          placed('f', 'for-all', 'instance', 'instance'),
          placed('g', 'bob-for-all', 'bob', 'instance'),
          placed('h', 'mine', 'org:acme', 'org:acme'),
        ])
          value(await store.create(skill))
        const seen = value(await store.visibleTo({ personId: 'ada', organizationIds: ['acme'] }))
        expect(ids(seen)).toEqual(['d', 'g', 'c', 'f', 'a', 'h'])
        expect(ids(value(await store.visibleTo({ personId: 'eve', organizationIds: [] })))).toEqual(
          ['g', 'f'],
        )
        await close()
      })

      test("lists a person's own skills only", async () => {
        const { store, close } = await open()
        value(await store.create(placed('a', 'one')))
        value(await store.create(placed('b', 'two', 'ada', 'org:acme')))
        value(await store.create(placed('c', 'three', 'bob')))
        value(await store.create(placed('d', 'four', 'org:acme', 'org:acme')))
        expect(ids(value(await store.ownedBy('ada')))).toEqual(['a', 'b'])
        await close()
      })
    })
  }
}
