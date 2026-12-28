import { accessRows } from '../../../access-rows.ts'
import { and, asc, eq, inArray, ne, or, sql } from 'drizzle-orm'
import { fail, ok } from '../../../result.ts'
import { holds, type PostgresDatabase } from '../../../storage.ts'
import type { OwnerColumns } from '../../../orgs/port.ts'
import type { Skill, SkillStore, StorageUnavailable } from '../../port.ts'
import {
  ownerAfter,
  ownerColumns,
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
  const nameHeld = async (owner: OwnerColumns, name: string, id: string) =>
    (
      await db
        .select({ id: skills.id })
        .from(skills)
        .where(and(holds(skills, owner), eq(skills.name, name), ne(skills.id, id)))
    ).length > 0
  const accesses = accessRows(db, 'skill')
  const shown = async (rows: readonly SkillRow[]) => {
    const shared = await accesses.of(rows.map(({ id }) => id))
    return rows.map((row) => toSkill(row, shared.get(row.id)))
  }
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
        if (rows.length > 0) {
          const { placement, createdBy, createdAt } = skill
          await accesses.publish(row.id, placement.visibility, createdBy, createdAt)
          return ok(skill)
        }
        if (await nameHeld(ownerColumns(skill.placement.owner), row.name, row.id))
          return fail({ _tag: 'NameTaken', name: row.name })
        return unavailable(new Error(`a skill already has the id ${row.id}`))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async get(id) {
      try {
        const row = await rowOf(id)
        return ok(row === null ? null : ((await shown([row]))[0] ?? null))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async update(id, patch, at) {
      try {
        const row = await rowOf(id)
        if (row === null) return fail({ _tag: 'UnknownSkill', skillId: id })
        const owner = ownerColumns(ownerAfter(row, patch.placement))
        const name = patch.name ?? row.name
        if (await nameHeld(owner, name, id)) return fail({ _tag: 'NameTaken', name })
        const [changed] = await db
          .update(skills)
          .set(patchColumns(patch, at))
          .where(eq(skills.id, id))
          .returning()
        if (!changed) return fail({ _tag: 'UnknownSkill', skillId: id })
        if (patch.placement !== undefined)
          await accesses.publish(id, patch.placement.visibility, patch.by ?? null, at)
        const [skill] = await shown([changed as SkillRow])
        return ok(skill as Skill)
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
      try {
        const rows = await db
          .select()
          .from(skills)
          .where(
            or(
              eq(skills.ownerPersonId, audience.personId),
              inArray(skills.ownerOrganizationId, [...audience.organizationIds]),
              accesses.shared(sql`${skills.id}`, audience),
            ),
          )
          .orderBy(asc(skills.name), asc(skills.id))
        return ok(await shown(rows as SkillRow[]))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async ownedBy(personId) {
      try {
        const rows = await db
          .select()
          .from(skills)
          .where(eq(skills.ownerPersonId, personId))
          .orderBy(asc(skills.name), asc(skills.id))
        return ok(await shown(rows as SkillRow[]))
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
