// The contract of the skills module: instructions in the Agent Skills format (agentskills.io) that
// a person, an organization or the instance keeps in Wica, each with an owner and a visibility
// (ADR 0004). An agent receives the skills its person may use, and loads one when its task matches.

import { placed } from '../authz/port.ts'
import type { Audience, Placement } from '../orgs/port.ts'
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
  /** `null` once they are gone. */
  readonly createdBy: string | null
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** What a model reads of a skill, and what a person accepts of one someone else wrote. */
export type SkillText = Pick<Skill, 'name' | 'description' | 'body'>

/** Names exactly this text, so that what a person gives is what they were shown (ADR 0082). */
export async function skillVersion({ name, description, body }: SkillText): Promise<string> {
  const text = new TextEncoder().encode(JSON.stringify([name, description, body]))
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', text))
  return Array.from(digest.slice(0, 16), (it) => it.toString(16).padStart(2, '0')).join('')
}

/** A skill as the authorization sees it: its owner and its visibility. */
export function skillResource(skill: Pick<Skill, 'id' | 'placement'>): ReturnType<typeof placed> {
  return placed('skill', skill.id, skill.placement)
}

/** Whether another person than `personId` wrote the skill, so that it waits to be given (ADR 0082). */
export const writtenByAnother = (
  { placement: { owner } }: Pick<Skill, 'placement'>,
  personId: string,
): boolean => owner.kind === 'person' && owner.personId !== personId

/** The skill as an agent of `personId` reads it, and whether a newer text waits for the person. */
export type SkillRead = { readonly skill: Skill; readonly newer: boolean }

/**
 * The skill as an agent of the person reads it: one someone else wrote keeps the text the person
 * `accepted` for that agent, whatever its author writes since (ADR 0082). `null` for one of which
 * they accepted nothing.
 */
export function readAsAccepted(
  skill: Skill,
  personId: string,
  accepted: ReadonlyMap<string, SkillText>,
): SkillRead | null {
  if (!writtenByAnother(skill, personId)) return { skill, newer: false }
  const text = accepted.get(skill.id)
  if (text === undefined) return null
  const { name, description, body } = text
  return {
    skill: { ...skill, name, description, body },
    newer: name !== skill.name || description !== skill.description || body !== skill.body,
  }
}

/** What can change on a skill; absent fields stay as they are. Its owner never changes. */
export type SkillPatch = {
  readonly name?: string
  readonly description?: string
  readonly body?: string
}

export type { Audience }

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
