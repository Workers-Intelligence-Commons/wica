// The contract of the links module (ADR 0087): the addresses that open a Wicamarade or a channel to
// whoever has them. What a link gives is in the accesses, each of which names its link, so this
// module only says which links there are.

import type { LinkedKind } from '../access-rows.ts'
import type { Result } from '../result.ts'
import type { RoomLinkView } from '@workers-intelligence-commons/wica-client/api'

export type LinksFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** What a link can let someone do. Nobody settles anything by a link. */
export const LINK_LEVELS = ['see', 'use'] as const
export type LinkLevel = (typeof LINK_LEVELS)[number]

export type Link = {
  readonly id: string
  /** What its address holds: enough to come in. */
  readonly token: string
  readonly roomId: string
  readonly kind: LinkedKind
  readonly level: LinkLevel
  readonly madeBy: string
  /** Whether it was made from an access of `madeBy`, with which it ends. */
  readonly fromAccess: boolean
  readonly createdAt: Date
}

export interface LinkStore {
  /** Keeps a link just made; it fails when its room is unknown. */
  make(link: Link): Promise<Result<void, LinksFailure | { readonly _tag: 'NotFound' }>>
  get(id: string): Promise<Result<Link | null, LinksFailure>>
  byToken(token: string): Promise<Result<Link | null, LinksFailure>>
  /** The open links of the rooms, the oldest first. */
  of(roomIds: readonly string[]): Promise<Result<readonly Link[], LinksFailure>>
  /** Closes the link, and every access someone got by it ends in the same step; false when gone. */
  close(id: string): Promise<Result<boolean, LinksFailure>>
}

/** A link as those who may close it see it; `came`: how many came by it. */
export const linkView = (link: Link, came: number): RoomLinkView => ({
  id: link.id,
  token: link.token,
  level: link.level,
  by: link.madeBy,
  since: link.createdAt.toISOString(),
  people: came,
})
