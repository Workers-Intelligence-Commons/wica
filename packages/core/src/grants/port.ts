// What each Wicamarade is given of what its person may use (ADR 0084): Connectors, machines, skills
// and accesses to models, each kind one by one or every one there is. This module keeps it; the
// authorization reads it with the rights of the person.

import type { Grants } from '../auth/port.ts'
import type { Result } from '../result.ts'
import type { SkillText } from '../skills/port.ts'

export type GrantFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

export interface GrantStore {
  /** What each of these Wicamarades was given; one nobody settled anything for is absent. */
  of(agentIds: readonly string[]): Promise<Result<ReadonlyMap<string, Grants>, GrantFailure>>
  /**
   * Gives the Wicamarade exactly this. What it loses goes first, so a failure on the way leaves it
   * with less than asked. The skills of other people beside every skill are kept as the rest is, and
   * left out when the skills are named one by one. A thing that is gone is left out, and it fails with `NotFound` when the
   * Wicamarade is unknown.
   */
  set(
    agentId: string,
    grants: Grants,
    /**
     * What the person accepts now of skills someone else wrote, by the skill's identifier. One newly
     * named without it is left out, since nobody was shown its text, and one already given keeps
     * the text accepted before (ADR 0082).
     */
    accepts?: ReadonlyMap<string, SkillText>,
  ): Promise<Result<void, GrantFailure | { readonly _tag: 'NotFound' }>>
  /** What was accepted of each skill that someone else wrote and the Wicamarade was given. */
  accepted(agentId: string): Promise<Result<ReadonlyMap<string, SkillText>, GrantFailure>>
  /**
   * The skills whose author wrote another text since it was accepted, by Wicamarade; one without
   * any is absent.
   */
  newer(
    agentIds: readonly string[],
  ): Promise<Result<ReadonlyMap<string, readonly string[]>, GrantFailure>>
  /**
   * Takes back the skills of someone else that nobody shares with the Wicamarade's person any more,
   * with what was accepted of them: this skill, or those of this person's Wicamarades.
   */
  dropUnshared(
    of: { readonly skill: string } | { readonly personId: string },
  ): Promise<Result<void, GrantFailure>>
}
