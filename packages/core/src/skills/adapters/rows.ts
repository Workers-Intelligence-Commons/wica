// Conversions between rows and the port's records, which both dialects share.

import { type Access, visibilityOf } from '../../access-rows.ts'
import { type Owner, ownerColumns, ownerOfColumns, type Placement } from '../../orgs/port.ts'
import type { Skill, SkillPatch } from '../port.ts'

export { ownerColumns } from '../../orgs/port.ts'

export type SkillRow = {
  id: string
  name: string
  description: string
  body: string
  ownerPersonId: string | null
  ownerOrganizationId: string | null
  createdBy: string | null
  createdAt: Date
  updatedAt: Date
}

export const toSkill = (row: SkillRow, accesses: readonly Access[] = []): Skill => ({
  id: row.id,
  name: row.name,
  description: row.description,
  body: row.body,
  placement: { owner: ownerOfColumns(row), visibility: visibilityOf(accesses) },
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
})

export const skillRow = (skill: Skill): SkillRow => ({
  id: skill.id,
  name: skill.name,
  description: skill.description,
  body: skill.body,
  ...ownerColumns(skill.placement.owner),
  createdBy: skill.createdBy,
  createdAt: skill.createdAt,
  updatedAt: skill.updatedAt,
})

/** The columns a patch changes. */
export function patchColumns(patch: SkillPatch, at: Date): Partial<SkillRow> {
  return {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.description === undefined ? {} : { description: patch.description }),
    ...(patch.body === undefined ? {} : { body: patch.body }),
    ...(patch.placement === undefined ? {} : ownerColumns(patch.placement.owner)),
    updatedAt: at,
  }
}

/** The owner a patch leaves the skill with. */
export const ownerAfter = (row: SkillRow, placement: Placement | undefined): Owner =>
  placement === undefined ? ownerOfColumns(row) : placement.owner
