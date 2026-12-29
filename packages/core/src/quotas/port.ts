import type { Result } from '../result.ts'

/** One step of a path of the tree of caps. */
export type QuotaSegment = {
  readonly kind: 'organization' | 'person' | 'agent'
  readonly id: string
}

/**
 * A place in the tree of caps, as the segments from the instance down: an organization, a person,
 * then an agent, each when there is one. The instance is the empty path. A node is its whole path,
 * so the same person under two organizations is two nodes.
 */
export type QuotaPath = readonly QuotaSegment[]

/** The path of a person, under their organization when they spend for one, or of their agent. */
export function quotaPath(spender: {
  readonly organizationId?: string
  readonly personId: string
  readonly agentId?: string
}): QuotaPath {
  return [
    ...(spender.organizationId === undefined
      ? []
      : [{ kind: 'organization', id: spender.organizationId } as const]),
    { kind: 'person', id: spender.personId },
    ...(spender.agentId === undefined ? [] : [{ kind: 'agent', id: spender.agentId } as const]),
  ]
}

/**
 * The most a node may spend in a period: an amount, or a share of its parent's limit. Shares are
 * caps, not reservations, so the shares of siblings may add up to more than one.
 */
export type Cap =
  | { readonly kind: 'amount'; readonly amount: number }
  | { readonly kind: 'share'; readonly share: number }

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

/** A cap as JSON gives it, `{ kind: 'amount', amount }` or `{ kind: 'share', share }`, or `null`. */
export function parseCap(value: unknown): Cap | null {
  if (typeof value !== 'object' || value === null) return null
  const cap = value as Record<string, unknown>
  if (cap.kind === 'amount' && isNumber(cap.amount)) return { kind: 'amount', amount: cap.amount }
  if (cap.kind === 'share' && isNumber(cap.share)) return { kind: 'share', share: cap.share }
  return null
}

/** The first day of the month that holds `at`, in UTC, when the limits start again. */
export const monthOf = (at: Date): Date =>
  new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))
export const nextMonth = (at: Date): Date =>
  new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth() + 1, 1))

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/**
 * Storage of caps and wake-ups, by node, each node named by an opaque key. On failure
 * nothing has changed.
 */
export interface QuotaStore {
  /** Sets the cap of a node, or removes it with `null`. */
  setCap(node: QuotaPath, cap: Cap | null): Promise<Result<void, StorageUnavailable>>
  /** The cap of each node, in the order given; `null` for a node without one. */
  caps(nodes: readonly QuotaPath[]): Promise<Result<readonly (Cap | null)[], StorageUnavailable>>
  /** Sets the daily limit of wake-ups of a node, or removes it with `null`. */
  setWakeLimit(node: QuotaPath, daily: number | null): Promise<Result<void, StorageUnavailable>>
  wakeLimit(node: QuotaPath): Promise<Result<number | null, StorageUnavailable>>
  /**
   * Counts one wake-up of the node on `day` if fewer than `limit` were counted, as one step, and
   * returns the count after it.
   */
  takeWake(
    node: QuotaPath,
    day: Date,
    limit: number,
  ): Promise<Result<number, StorageUnavailable | { readonly _tag: 'WakeLimitReached' }>>
  /**
   * Forgets the caps, wake-up limits and wake-ups of every node whose path holds `segment`.
   */
  forgetNodesWith(segment: QuotaSegment): Promise<Result<void, StorageUnavailable>>
}

export type QuotaFailure =
  | StorageUnavailable
  | { readonly _tag: 'InvalidPath'; readonly path: QuotaPath }
  | { readonly _tag: 'InvalidCap'; readonly cap: Cap }
  | { readonly _tag: 'InvalidWakeLimit'; readonly daily: number }
  /** The node at `path` woke up `limit` times today. */
  | { readonly _tag: 'WakeLimitReached'; readonly path: QuotaPath; readonly limit: number }

/** What a node may spend in a month: its own cap, and its limit once the levels above it count. */
export type Limit = {
  readonly path: QuotaPath
  readonly cap: Cap | null
  /** `null` when nothing at it or above it caps it. */
  readonly limit: number | null
}

/**
 * The limits of Wica, as other modules use them. What was spent is in the ledger of spending, which
 * holds each call to the limits of the key that pays for it (ADR 0088).
 */
export interface Quotas {
  /** The limit of the node at each of `paths`, in the order given. */
  limits(paths: readonly QuotaPath[]): Promise<Result<readonly Limit[], QuotaFailure>>
  /** Sets the cap of the node at `path`; a share needs a parent, so the instance has none. */
  setCap(path: QuotaPath, cap: Cap | null): Promise<Result<void, QuotaFailure>>
  /** The cap and the daily limit of wake-ups set on the node at `path` itself; `null` for none. */
  ownLimits(
    path: QuotaPath,
  ): Promise<Result<{ readonly cap: Cap | null; readonly dailyWakes: number | null }, QuotaFailure>>
  /** Counts one wake-up of the agent at `path`, or fails once its daily limit is reached. */
  takeWake(path: QuotaPath, at: Date): Promise<Result<number, QuotaFailure>>
  /** Sets the agent's own daily limit of wake-ups, or returns it to Wica's default with `null`. */
  setWakeLimit(path: QuotaPath, daily: number | null): Promise<Result<void, QuotaFailure>>
  /**
   * Forgets every node whose path holds the segment `segment`, and the nodes under them, such as
   * a person's once they are erased (ADR 0027).
   */
  forget(segment: QuotaSegment): Promise<Result<void, QuotaFailure>>
}
