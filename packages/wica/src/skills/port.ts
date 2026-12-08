// The contract of the skills module: instructions in the Agent Skills format (agentskills.io) that
// a person, an organization or the instance keeps in Wica, each with an owner and a visibility
// (ADR 0004). An agent receives the skills its person may use, and loads one when its task matches.

import type { Resource } from '../authz/port.ts'
import type { Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'

export type Skill = {
  readonly id: string
  /** 1 to 64 lowercase letters, digits and single hyphens, unique among its owner's skills. */
  readonly name: string
  /** What the skill does and when to use it: the only part the model sees before loading it. */
  readonly description: string
  /** The instructions, in Markdown, which the model reads when it loads the skill. */
  readonly body: string
  readonly placement: Placement
  /** The person who created it. */
  readonly createdBy: string
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** A skill as the authorization sees it: its owner and its visibility. */
export function skillResource(skill: Pick<Skill, 'id' | 'placement'>): Resource {
  return { kind: 'skill', id: skill.id, placement: skill.placement }
}

/** What can change on a skill; absent fields stay as they are. */
export type SkillPatch = {
  readonly name?: string
  readonly description?: string
  readonly body?: string
  readonly placement?: Placement
}

/** Where to look for the skills a person may see: theirs, their organizations', the instance's. */
export type Audience = {
  readonly personId: string
  readonly organizationIds: readonly string[]
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
/** Another skill of the same owner has this name. */
export type NameTaken = { readonly _tag: 'NameTaken'; readonly name: string }
export type UnknownSkill = { readonly _tag: 'UnknownSkill'; readonly skillId: string }

export type SkillStoreFailure = StorageUnavailable | NameTaken | UnknownSkill

/** Storage of skills. On failure nothing has changed. */
export interface SkillStore {
  /** Fails with `NameTaken` when the owner already has a skill of this name. */
  create(skill: Skill): Promise<Result<Skill, StorageUnavailable | NameTaken>>
  /** The skill, or `null` when there is none with this id. */
  get(id: string): Promise<Result<Skill | null, StorageUnavailable>>
  /**
   * Changes the skill and sets its `updatedAt` to `at`. Fails with `UnknownSkill` when it does not
   * exist, and with `NameTaken` when its owner has another one of the new name.
   */
  update(id: string, patch: SkillPatch, at: Date): Promise<Result<Skill, SkillStoreFailure>>
  /** Removes the skill; `false` when there was none. */
  remove(id: string): Promise<Result<boolean, StorageUnavailable>>
  /**
   * The skills `audience` may see by their placement: owned by the person, owned by or shared with
   * one of the organizations, or shared with the instance. Ordered by name, then id.
   */
  visibleTo(audience: Audience): Promise<Result<readonly Skill[], StorageUnavailable>>
  /** The skills the person owns, ordered by name, then id. */
  ownedBy(personId: string): Promise<Result<readonly Skill[], StorageUnavailable>>
}
