// The messages of conversations, kept a second time as a search reads them (ADR 0090): the contract
// of their storage. The conversations stay the only record: these rows are made from them, and can
// be made again.

import type { Result } from '../result.ts'

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** One message as a person reads it: its words, on one line. */
export type SaidMessage = {
  /** The item of the journal that holds it. */
  readonly item: string
  /** When it was written, an ISO 8601 date. */
  readonly at: string
  /** Who wrote it: a person, whoever answers in the conversation, or another agent. */
  readonly by: 'person' | 'answer' | 'agent'
  /** The person who is not the conversation's owner, or the other agent, by their id. */
  readonly sender: string | null
  readonly text: string
}

export type FoundMessage = SaidMessage & { readonly room: string; readonly journal: string }

/** What changed in a journal since it was last read. */
export type Reading = {
  readonly room: string
  readonly journal: string
  /** The position of the journal this reading goes up to. */
  readonly upTo: number
  /** The messages written or changed since. */
  readonly said: readonly SaidMessage[]
  /** The items that hold no message any more; `all` when `said` is all the journal holds. */
  readonly gone: readonly string[] | 'all'
}

/**
 * Storage of the messages that can be searched. A reading that fails half-way leaves the position
 * where it was, so that the next one makes the same rows again.
 */
export interface SaidStore {
  /** How far each of `journals` was read; one never read is left out. */
  readTo(
    journals: readonly string[],
  ): Promise<Result<ReadonlyMap<string, number>, StorageUnavailable>>
  /** Keeps a reading, and then its position. A room that is gone keeps nothing. */
  keep(reading: Reading): Promise<Result<void, StorageUnavailable>>
  /**
   * The messages of `journals` that hold every one of `words`, whatever their case and accents, the
   * newest first, at most `limit`.
   */
  find(
    journals: readonly string[],
    words: readonly string[],
    limit: number,
  ): Promise<Result<readonly FoundMessage[], StorageUnavailable>>
}
