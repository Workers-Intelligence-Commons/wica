// What each person has seen of their conversations (ADR 0072): the contract of its storage. A mark
// only grows, so that two devices that write at once, or one that comes back after a while, never
// make unseen what the person saw.

import type { SeenMark } from '@workers-intelligence-commons/wica-client/api'
import type { Result } from '../result.ts'

export type { SeenMark }

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Storage of what people have seen. On failure nothing has changed. */
export interface SeenStore {
  /**
   * Adds `marks` to what the person has seen, and writes each one that changed into the stream of
   * the person's index, in the same transaction. What was seen stays seen, whatever a mark says.
   */
  mark(personId: string, marks: readonly SeenMark[]): Promise<Result<void, StorageUnavailable>>
  /** What the person has seen, ordered by journal. */
  of(personId: string): Promise<Result<readonly SeenMark[], StorageUnavailable>>
  /** Forgets what the person has seen of these journals, which are being erased. */
  forget(personId: string, journals: readonly string[]): Promise<Result<void, StorageUnavailable>>
}
