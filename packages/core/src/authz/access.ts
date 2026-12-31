// What keeps who each thing is shared with (ADR 0082).

import {
  ACCESS_LEVELS,
  type Access,
  type AccessLevel,
  type AccessTo,
  type Reaching,
  type SharedKind,
} from '../access-rows.ts'
import type { Audience } from '../orgs/port.ts'
import type { Result } from '../result.ts'

export type AccessFailure = {
  readonly _tag: 'StorageUnavailable'
  readonly cause: unknown
}

/**
 * Who each thing is shared with (ADR 0082). It says what was given, and decides nothing: the
 * authorization reads it.
 */
export interface AccessStore {
  /**
   * The accesses to a thing, everyone's first, then organizations' and people's by identifier. What
   * several people gave the same ones is one access for each giver.
   */
  of(kind: SharedKind, id: string): Promise<Result<readonly Access[], AccessFailure>>
  /** The same for several things of one kind, by identifier; one shared with nobody is left out. */
  ofAll(
    kind: SharedKind,
    ids: readonly string[],
  ): Promise<Result<ReadonlyMap<string, readonly Access[]>, AccessFailure>>
  /** Those of them that reach the audience: theirs, their organizations' and everyone's. */
  reaching(
    kind: SharedKind,
    id: string,
    audience: Audience,
  ): Promise<Result<readonly Pick<Access, 'to' | 'level'>[], AccessFailure>>
  /** Everything shared with the audience, by kind, then by identifier. */
  sharedWith(
    audience: Audience,
    /** Only of these kinds, when given. */
    kinds?: readonly SharedKind[],
  ): Promise<Result<readonly ({ readonly kind: SharedKind } & Reaching)[], AccessFailure>>
  /** The things the person shared with someone from an access of theirs, not for the owner. */
  givenFromAccess(
    personId: string,
  ): Promise<Result<readonly { readonly kind: SharedKind; readonly id: string }[], AccessFailure>>
  /**
   * Shares a thing, or changes how far the same giver shares it with the same ones. `room` is the room of a
   * folder. It fails when the thing, the person or the organization is unknown.
   */
  give(
    kind: SharedKind,
    id: string,
    access: Access,
    room?: string,
  ): Promise<Result<void, AccessFailure | { readonly _tag: 'NotFound' }>>
  /**
   * Takes back what was given, whoever gave it, or only what `by` gave; whether there was something.
   */
  take(
    kind: SharedKind,
    id: string,
    to: AccessTo,
    by?: string | null,
  ): Promise<Result<boolean, AccessFailure>>
  /** Those who came by a link, and still have what it opened. */
  through(link: string): Promise<Result<readonly string[], AccessFailure>>
  /**
   * Gives a person what someone else got by links: a guest who signs in to their account keeps what
   * they were reading.
   */
  handOver(from: string, to: string): Promise<Result<void, AccessFailure>>
  /** Takes back everything `givenBy` gave the person, of every kind; what it was. */
  takeAll(
    givenBy: string,
    personId: string,
  ): Promise<Result<readonly { readonly kind: SharedKind; readonly id: string }[], AccessFailure>>
  /**
   * Takes back what the person has of the things `owner` owns, whoever gave it, and what they gave
   * of them to others. What an organization or everyone was given by someone else stays. Returns
   * the things this took back, and those shared with many, which the person may have reached too.
   */
  part(
    owner: string,
    personId: string,
  ): Promise<Result<readonly { readonly kind: SharedKind; readonly id: string }[], AccessFailure>>
  /** Forgets the folders of shelves that are gone, and who they were shared with. */
  forgetFolders(ids: readonly string[]): Promise<Result<void, AccessFailure>>
}

const rank = (level: AccessLevel) => ACCESS_LEVELS.indexOf(level)

/** A thing that can be shared, and how far someone must reach it. */
export type ThingAtLevel = {
  readonly kind: SharedKind
  readonly id: string
  readonly level: AccessLevel
}

/**
 * Those of `things` shared with someone that far, or further; all of them when that cannot be read,
 * since what they decide is what is not trusted.
 */
export async function sharedThatFar<T extends ThingAtLevel>(
  access: Pick<AccessStore, 'ofAll'>,
  things: readonly T[],
): Promise<readonly T[]> {
  const kinds = [...new Set(things.map(({ kind }) => kind))]
  const given = new Map(
    await Promise.all(
      kinds.map(async (kind) => {
        const ids = things.filter((it) => it.kind === kind).map(({ id }) => id)
        return [kind, await access.ofAll(kind, [...new Set(ids)])] as const
      }),
    ),
  )
  return things.filter(({ kind, id, level }) => {
    const found = given.get(kind)
    return !found?.ok || (found.value.get(id) ?? []).some((it) => rank(it.level) >= rank(level))
  })
}
