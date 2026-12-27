import type { Result } from '../result.ts'

/** A text a person accepts. A new version of the text replaces the one accepted before. */
export type ConsentText = {
  readonly id: string
  readonly version: string
  readonly title: string
  readonly body: string
}

/**
 * Whether Wica is the official instance of the association. Only the official instance holds
 * the association's texts, which every account accepts. A self-hosted instance asks for no consent.
 */
export type Instance =
  | { readonly kind: 'self-hosted' }
  | { readonly kind: 'official'; readonly texts: readonly ConsentText[] }

/** The version of a text a person accepted, and when. */
export type Acceptance = {
  readonly consentId: string
  readonly version: string
  readonly acceptedAt: Date
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Storage of acceptances. On failure nothing has changed. */
export interface ConsentStore {
  /** Records that the person accepted this version of the text at `at`. */
  accept(
    personId: string,
    consentId: string,
    version: string,
    at: Date,
  ): Promise<Result<void, StorageUnavailable>>
  /**
   * The acceptances in force for the person, one per text at most: the last version of each text
   * they accepted, ordered by text id.
   */
  acceptances(personId: string): Promise<Result<readonly Acceptance[], StorageUnavailable>>
  /** Forgets the person's answers, as when they delete their account (ADR 0027). */
  forget(personId: string): Promise<Result<void, StorageUnavailable>>
}

export type ConsentFailure =
  | StorageUnavailable
  | { readonly _tag: 'UnknownText'; readonly consentId: string }
  /** The person answered a version of the text that is no longer the current one. */
  | { readonly _tag: 'OutdatedVersion'; readonly current: ConsentText }

/** The consents of Wica, as other modules use them. */
export interface Consents {
  /** The association's texts the person has not accepted in their current version. */
  pending(personId: string): Promise<Result<readonly ConsentText[], ConsentFailure>>
  /** Accepts the current version of a text. */
  accept(
    personId: string,
    consentId: string,
    version: string,
    at: Date,
  ): Promise<Result<void, ConsentFailure>>
  /** The person's answers in force, one per text they accepted; none on a self-hosted instance. */
  answers(personId: string): Promise<Result<readonly Acceptance[], ConsentFailure>>
}
