// The contract of the contacts module (ADR 0085): the username each person is found by, who accepted
// whom, who asked, who blocked whom, and who has Wica open now. What people share with each other is
// the authorization's.

import type { AccessLevel, PaidBy } from '../access-rows.ts'
import type { Result } from '../result.ts'
import type { Refusal } from '../services/port.ts'
import type { PersonView } from '@workers-intelligence-commons/wica-client/api'

export * from './usernames.ts'

export type ContactsFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** What two people are to each other, seen by the first one. */
export type Between = {
  readonly contact: boolean
  /** The first asked the second, who did not accept: refused or not, it reads the same. */
  readonly asked: boolean
  /** The second asked the first, who neither accepted nor refused. */
  readonly asks: boolean
  /** The first blocked the second. */
  readonly blocked: boolean
  /** The second blocked the first, which nothing the first receives may say. */
  readonly blocks: boolean
}

/** A Wicamarade or a channel that opens to someone once they accept the request. */
export type RequestShare = {
  readonly roomId: string
  readonly level: AccessLevel
  /** The bank that is to pay for what they ask there (ADR 0089). */
  readonly paidBy?: PaidBy
}

export type Circle = {
  readonly contacts: readonly string[]
  /** Those the person asked and who did not accept. */
  readonly asked: readonly string[]
  /** Those who ask the person, the first who asked first. */
  readonly asks: readonly string[]
  readonly blocked: readonly string[]
}

export interface ContactStore {
  /**
   * Makes `username` the one of the person; false when it, or one that looks like it, is or was
   * someone else's. The one they had stays theirs too.
   */
  take(personId: string, username: string, at: Date): Promise<Result<boolean, ContactsFailure>>
  /** The username each of them has now; those without one are left out. */
  usernames(
    personIds: readonly string[],
  ): Promise<Result<ReadonlyMap<string, string>, ContactsFailure>>
  /** Whose the username is, or was. */
  whose(username: string): Promise<Result<string | null, ContactsFailure>>
  /** The people with an account and no username, at most `limit`. */
  nameless(
    limit: number,
  ): Promise<Result<readonly { readonly id: string; readonly name: string }[], ContactsFailure>>

  between(personId: string, otherId: string): Promise<Result<Between, ContactsFailure>>
  circle(personId: string): Promise<Result<Circle, ContactsFailure>>
  /**
   * Asks the other one to be a contact, with what opens once they accept. Asking again adds to what
   * opens, and a refusal younger than `again` still holds, untold.
   */
  ask(
    personId: string,
    otherId: string,
    at: Date,
    again: Date,
    share?: RequestShare,
  ): Promise<Result<void, ContactsFailure>>
  /**
   * Makes them contacts because `otherId` had asked, and gives what was to open then; `null`,
   * changing nothing, when nobody asked.
   */
  accept(
    personId: string,
    otherId: string,
    at: Date,
  ): Promise<Result<readonly RequestShare[] | null, ContactsFailure>>
  /** Refuses what the other one asked; false when they ask nothing. */
  refuse(personId: string, otherId: string, at: Date): Promise<Result<boolean, ContactsFailure>>
  /** Takes back what the person asked the other one. */
  withdraw(personId: string, otherId: string): Promise<Result<boolean, ContactsFailure>>
  /** Neither has the other as a contact any more. */
  remove(personId: string, otherId: string): Promise<Result<boolean, ContactsFailure>>
  /** Blocks the other one, which also ends what they are to each other and what either asked. */
  block(personId: string, otherId: string, at: Date): Promise<Result<void, ContactsFailure>>
  unblock(personId: string, otherId: string): Promise<Result<boolean, ContactsFailure>>

  /** Says that the person has Wica open at `at`. */
  here(personId: string, at: Date): Promise<Result<void, ContactsFailure>>
  /** Those of them who had Wica open at `since` or later. */
  whoIsHere(
    personIds: readonly string[],
    since: Date,
  ): Promise<Result<ReadonlySet<string>, ContactsFailure>>
}

export type Usernames = {
  /** The username of each of them who has an account, given now to whoever had none. */
  of(personIds: readonly string[]): Promise<Result<ReadonlyMap<string, string>, ContactsFailure>>
  /** Whose the username is, or was, once everyone who came before usernames has one. */
  whose(username: string): Promise<Result<string | null, ContactsFailure>>
}

/** What the rest of Wica asks about people who find each other. */
export type Knowing = {
  /** Whose the username is, when the person may find them. */
  readonly find: (person: string, username: string) => Promise<string | Refusal>
  readonly between: (
    person: string,
    other: string,
  ) => Promise<Result<Between, { readonly _tag: string }>>
  /** Asks them to be a contact, with what opens then; `met` when they had asked too. */
  readonly ask: (
    person: string,
    other: string,
    share: RequestShare,
  ) => Promise<'met' | 'asked' | Refusal>
  /** How others see each of them. */
  readonly views: (ids: readonly string[]) => Promise<ReadonlyMap<string, PersonView> | null>
}
