// What each Wicamarade is given of what its person may use (ADR 0084): Connectors, machines, skills
// and accesses to models, each kind one by one or every one there is. This module keeps it; the
// authorization reads it with the rights of the person.

import type { Grants } from '../auth/port.ts'
import type { Result } from '../result.ts'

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
  ): Promise<Result<void, GrantFailure | { readonly _tag: 'NotFound' }>>
}
