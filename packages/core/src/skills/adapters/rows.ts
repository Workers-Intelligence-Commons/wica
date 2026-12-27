// Conversions between rows and the port's records, which both dialects share. An owner and a
// visibility are kept as one key each, so one unique index holds a name per owner and one
// comparison finds what an audience may see.

import {
  ownerKey,
  ownerOfKey,
  type Placement,
  visibilityKey,
  visibilityOfKey,
} from '../../orgs/port.ts'
import type { Skill, SkillPatch } from '../port.ts'

export { audienceKeys, ownerKey } from '../../orgs/port.ts'

export type SkillRow = {
  id: string
  name: string
  description: string
  body: string
  ownerKey: string
  visibilityKey: string
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

export const toSkill = (row: SkillRow): Skill => ({
  id: row.id,
  name: row.name,
  description: row.description,
  body: row.body,
  placement: { owner: ownerOfKey(row.ownerKey), visibility: visibilityOfKey(row.visibilityKey) },
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
})

const placementColumns = (placement: Placement) => ({
  ownerKey: ownerKey(placement.owner),
  visibilityKey: visibilityKey(placement.visibility),
})

export const skillRow = (skill: Skill): SkillRow => ({
  id: skill.id,
  name: skill.name,
  description: skill.description,
  body: skill.body,
  ...placementColumns(skill.placement),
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
    ...(patch.placement === undefined ? {} : placementColumns(patch.placement)),
    updatedAt: at,
  }
}

/** The owner key a patch leaves the skill with. */
export const ownerKeyAfter = (row: SkillRow, placement: Placement | undefined): string =>
  placement === undefined ? row.ownerKey : ownerKey(placement.owner)
