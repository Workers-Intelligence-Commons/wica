import { and, asc, eq, inArray, ne, or } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import type { PostgresDatabase } from '../../../storage.ts'
import type { SkillStore, StorageUnavailable } from '../../port.ts'
import {
  audienceKeys,
  ownerKey,
  ownerKeyAfter,
  patchColumns,
  skillRow,
  type SkillRow,
  toSkill,
} from '../rows.ts'
import { skills } from './schema.ts'

const unavailable = (cause: unknown) =>
  fail<StorageUnavailable>({ _tag: 'StorageUnavailable', cause })

export function postgresSkillStore(db: PostgresDatabase): SkillStore {
  /** Whether another skill than `id` of the owner holds `name`. */
  const nameHeld = async (owner: string, name: string, id: string) =>
    (
      await db
        .select({ id: skills.id })
        .from(skills)
        .where(and(eq(skills.ownerKey, owner), eq(skills.name, name), ne(skills.id, id)))
    ).length > 0
  const rowOf = async (id: string): Promise<SkillRow | null> =>
    ((await db.select().from(skills).where(eq(skills.id, id)))[0] as SkillRow | undefined) ?? null

  return {
    async create(skill) {
      const row = skillRow(skill)
      try {
        const rows = await db
          .insert(skills)
          .values(row)
          .onConflictDoNothing()
          .returning({ id: skills.id })
        if (rows.length > 0) return ok(skill)
        if (await nameHeld(row.ownerKey, row.name, row.id))
          return fail({ _tag: 'NameTaken', name: row.name })
        return unavailable(new Error(`a skill already has the id ${row.id}`))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async get(id) {
      try {
        const row = await rowOf(id)
        return ok(row === null ? null : toSkill(row))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async update(id, patch, at) {
      try {
        const row = await rowOf(id)
        if (row === null) return fail({ _tag: 'UnknownSkill', skillId: id })
        const owner = ownerKeyAfter(row, patch.placement)
        const name = patch.name ?? row.name
        if (await nameHeld(owner, name, id)) return fail({ _tag: 'NameTaken', name })
        const [changed] = await db
          .update(skills)
          .set(patchColumns(patch, at))
          .where(eq(skills.id, id))
          .returning()
        if (!changed) return fail({ _tag: 'UnknownSkill', skillId: id })
        return ok(toSkill(changed as SkillRow))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async remove(id) {
      try {
        const rows = await db.delete(skills).where(eq(skills.id, id)).returning({ id: skills.id })
        return ok(rows.length > 0)
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async visibleTo(audience) {
      const { owners, visibilities } = audienceKeys(audience)
      try {
        const rows = await db
          .select()
          .from(skills)
          .where(or(inArray(skills.ownerKey, owners), inArray(skills.visibilityKey, visibilities)))
          .orderBy(asc(skills.name), asc(skills.id))
        return ok(rows.map((row) => toSkill(row as SkillRow)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async ownedBy(personId) {
      try {
        const rows = await db
          .select()
          .from(skills)
          .where(eq(skills.ownerKey, ownerKey({ kind: 'person', personId })))
          .orderBy(asc(skills.name), asc(skills.id))
        return ok(rows.map((row) => toSkill(row as SkillRow)))
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
