import type { Result } from '../result.ts'

/** The record the hub writes and reads back to show that its storage answers. */
export type HealthProbe = {
  readonly checkedAt: Date
  /** How many probes the hub has recorded since its storage was created. */
  readonly count: number
}

export type HealthFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Storage of the health probe. */
export interface HealthStore {
  /** Records a probe made at `at` and returns it as stored. On failure nothing has changed. */
  probe(at: Date): Promise<Result<HealthProbe, HealthFailure>>
  /** The last recorded probe, or `null` before the first one. */
  last(): Promise<Result<HealthProbe | null, HealthFailure>>
}
