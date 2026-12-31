// The contract of the gifts module (ADR 0109): the links by which someone gives a ready-made
// Wicamarade, of which whoever opens one makes a copy of their own. What a copy is made from is kept
// with the link as it was when the link was made, so nothing is ever read from the Wicamarade itself.

import type {
  CopyLinkView,
  CrabWears,
  RoomDecor,
} from '@workers-intelligence-commons/wica-client/api'
import type { Result } from '../result.ts'

/** What leaves with the link, and all of it. */
export type GiftedParts = {
  readonly name: string
  /** What it is for, in the words of whoever gives it; empty when they said nothing. */
  readonly about: string
  /** The text whoever gives it read and could change before it left; empty for none. */
  readonly instructions: string
  /**
   * The skills it uses, by identifier, of which a copy keeps those its person may use; `null` for
   * every one its person may use.
   */
  readonly skills: readonly string[] | null
  /** The names of the services it works better with. */
  readonly needs: readonly string[]
  /**
   * What its crab wears and its room holds (ADR 0108), without the image of whoever gives it; `null`
   * when nobody chose anything.
   */
  readonly look: { readonly wears: CrabWears; readonly room: RoomDecor } | null
}

export type Gift = {
  readonly id: string
  /** What its address holds: enough to read what it gives. */
  readonly token: string
  /** The Wicamarade it was made from, with which it is erased. */
  readonly agentId: string
  readonly madeBy: string
  readonly parts: GiftedParts
  readonly createdAt: Date
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Storage of the links that give a copy. On failure nothing has changed. */
export interface GiftStore {
  /**
   * Keeps a link just made, unless its Wicamarade has `most` already, which answers false; it fails
   * with `NotFound` when the Wicamarade is unknown.
   */
  make(
    gift: Gift,
    most: number,
  ): Promise<Result<boolean, StorageUnavailable | { readonly _tag: 'NotFound' }>>
  byToken(token: string): Promise<Result<Gift | null, StorageUnavailable>>
  /** The links the person made, the oldest first. */
  of(personId: string): Promise<Result<readonly Gift[], StorageUnavailable>>
  /**
   * Whether the link opens now: not while whoever made it is deactivated, nor for someone one of the
   * two blocked. `personId` is `null` for someone nobody knows yet.
   */
  opensTo(id: string, personId: string | null): Promise<Result<boolean, StorageUnavailable>>
  /** Cuts a link the person made; false when they have no such link. */
  cut(personId: string, id: string): Promise<Result<boolean, StorageUnavailable>>
}

/** A link as whoever made it sees it. */
export const giftView = ({ id, token, agentId, parts, createdAt }: Gift): CopyLinkView => ({
  id,
  token,
  agent: agentId,
  name: parts.name,
  about: parts.about,
  instructions: parts.instructions,
  needs: parts.needs,
  since: createdAt.toISOString(),
})
