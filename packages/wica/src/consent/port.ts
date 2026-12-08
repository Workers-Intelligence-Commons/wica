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
 * the association's texts, which every account accepts, and the contributor text, which a person
 * accepts to give their conversations to the commons. A self-hosted instance asks for no consent.
 */
export type Instance =
  | { readonly kind: 'self-hosted' }
  | {
      readonly kind: 'official'
      readonly texts: readonly ConsentText[]
      readonly contribution: ConsentText
    }

/** The version of a text a person accepted, and when. */
export type Acceptance = {
  readonly consentId: string
  readonly version: string
  readonly acceptedAt: Date
}

/** A conversation given to the commons, by whom, when, and under which version of the text. */
export type Contribution = {
  readonly conversationId: string
  readonly personId: string
  readonly version: string
  readonly contributedAt: Date
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Storage of acceptances and contributions. On failure nothing has changed. */
export interface ConsentStore {
  /** Records that the person accepted this version of the text at `at`. */
  accept(
    personId: string,
    consentId: string,
    version: string,
    at: Date,
  ): Promise<Result<void, StorageUnavailable>>
  /** Records that the person withdrew their consent to the text, whatever its version. */
  withdraw(personId: string, consentId: string, at: Date): Promise<Result<void, StorageUnavailable>>
  /**
   * The acceptances in force for the person, one per text at most: the last acceptance of each
   * text that no later withdrawal ended, ordered by text id.
   */
  acceptances(personId: string): Promise<Result<readonly Acceptance[], StorageUnavailable>>
  /**
   * Marks the conversation as given to the commons. A conversation keeps its first mark, since a
   * CC0 dedication cannot be withdrawn; the mark in force is returned.
   */
  contribute(contribution: Contribution): Promise<Result<Contribution, StorageUnavailable>>
  /** The mark of the conversation, or `null` when it was never given. */
  contribution(conversationId: string): Promise<Result<Contribution | null, StorageUnavailable>>
  /** The conversations the person gave, oldest gift first. */
  contributionsOf(personId: string): Promise<Result<readonly Contribution[], StorageUnavailable>>
  /**
   * Forgets the person's answers and the marks of the conversations they gave, as when they
   * delete their account (ADR 0027). What the commons received stays where it went.
   */
  forget(personId: string): Promise<Result<void, StorageUnavailable>>
}

export type ConsentFailure =
  | StorageUnavailable
  /** A self-hosted instance has no contributor setting and no contribution marks. */
  | { readonly _tag: 'NotOfficialInstance' }
  | { readonly _tag: 'UnknownText'; readonly consentId: string }
  /** The person answered a version of the text that is no longer the current one. */
  | { readonly _tag: 'OutdatedVersion'; readonly current: ConsentText }
  /** The person has not accepted the current contributor text. */
  | { readonly _tag: 'NotContributor' }

/** The contributor setting as a person sees it: absent on a self-hosted instance. */
export type ContributorSetting =
  | { readonly shown: false }
  | { readonly shown: true; readonly on: boolean; readonly text: ConsentText }

/** The consents and contributions of Wica, as other modules use them. */
export interface Consents {
  /** The association's texts the person has not accepted in their current version. */
  pending(personId: string): Promise<Result<readonly ConsentText[], ConsentFailure>>
  /** Accepts the current version of a text, the contributor text included. */
  accept(
    personId: string,
    consentId: string,
    version: string,
    at: Date,
  ): Promise<Result<void, ConsentFailure>>
  /** Withdraws the consent to a text; withdrawing the contributor text turns contributing off. */
  withdraw(personId: string, consentId: string, at: Date): Promise<Result<void, ConsentFailure>>
  /**
   * The contributor setting: on while the person's acceptance of the current contributor text is
   * in force, so a new version of the text turns it off until they accept again.
   */
  contributor(personId: string): Promise<Result<ContributorSetting, ConsentFailure>>
  /** Gives the conversation to the commons, if its person contributes; the first mark stays. */
  markContributed(
    conversationId: string,
    personId: string,
    at: Date,
  ): Promise<Result<Contribution, ConsentFailure>>
  /** The contribution mark of the conversation, only on the official instance. */
  contribution(conversationId: string): Promise<Result<Contribution | null, ConsentFailure>>
  /**
   * The person's answers in force, one per text they accepted and did not withdraw; none on a
   * self-hosted instance.
   */
  answers(personId: string): Promise<Result<readonly Acceptance[], ConsentFailure>>
  /** The conversations the person gave to the commons, only on the official instance. */
  contributions(personId: string): Promise<Result<readonly Contribution[], ConsentFailure>>
}
