import type { Result } from '../result.ts'

/**
 * A place in the tree of caps, as the segments from the instance down, for example
 * `['organization:acme', 'person:ada', 'agent:a1']`. The instance is the empty path. A node is
 * its whole path, so the same person under two organizations is two nodes. Each segment is
 * non-empty and holds no `/`.
 */
export type QuotaPath = readonly string[]

/** The path of a person, under their organization when they spend for one, or of their agent. */
export function quotaPath(spender: {
  readonly organizationId?: string
  readonly personId: string
  readonly agentId?: string
}): QuotaPath {
  return [
    ...(spender.organizationId === undefined ? [] : [`organization:${spender.organizationId}`]),
    `person:${spender.personId}`,
    ...(spender.agentId === undefined ? [] : [`agent:${spender.agentId}`]),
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

/** The window usage counts in, in UTC. Every node of a tree shares it. */
export type QuotaPeriod =
  | { readonly kind: 'day' }
  /** Starts at midnight of `startsOn`, 0 being Sunday. */
  | { readonly kind: 'week'; readonly startsOn: 0 | 1 | 2 | 3 | 4 | 5 | 6 }
  | { readonly kind: 'month' }

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/**
 * Storage of caps, usage and wake-ups, by node, each node named by an opaque key. On failure
 * nothing has changed.
 */
export interface QuotaStore {
  /** Sets the cap of a node, or removes it with `null`. */
  setCap(node: string, cap: Cap | null): Promise<Result<void, StorageUnavailable>>
  /** The cap of each node, in the order given; `null` for a node without one. */
  caps(nodes: readonly string[]): Promise<Result<readonly (Cap | null)[], StorageUnavailable>>
  /** Adds `amount` to the usage of every node in the period that starts at `period`, at once. */
  record(
    nodes: readonly string[],
    period: Date,
    amount: number,
  ): Promise<Result<void, StorageUnavailable>>
  /** The usage of each node in the period that starts at `period`, in the order given. */
  usage(
    nodes: readonly string[],
    period: Date,
  ): Promise<Result<readonly number[], StorageUnavailable>>
  /** Sets the daily limit of wake-ups of a node, or removes it with `null`. */
  setWakeLimit(node: string, daily: number | null): Promise<Result<void, StorageUnavailable>>
  wakeLimit(node: string): Promise<Result<number | null, StorageUnavailable>>
  /**
   * Counts one wake-up of the node on `day` if fewer than `limit` were counted, as one step, and
   * returns the count after it.
   */
  takeWake(
    node: string,
    day: Date,
    limit: number,
  ): Promise<Result<number, StorageUnavailable | { readonly _tag: 'WakeLimitReached' }>>
  /**
   * Forgets the caps, usage, wake-up limits and wake-ups of every node whose key ends with `part`
   * or holds `part` followed by `/`.
   */
  forgetNodesWith(part: string): Promise<Result<void, StorageUnavailable>>
}

export type QuotaFailure =
  | StorageUnavailable
  | { readonly _tag: 'InvalidPath'; readonly path: QuotaPath }
  | { readonly _tag: 'InvalidCap'; readonly cap: Cap }
  | { readonly _tag: 'InvalidWakeLimit'; readonly daily: number }
  /** The node at `path` has spent `used` of its `limit` in the current period. */
  | {
      readonly _tag: 'QuotaExceeded'
      readonly path: QuotaPath
      readonly limit: number
      readonly used: number
    }
  /** The node at `path` woke up `limit` times today. */
  | { readonly _tag: 'WakeLimitReached'; readonly path: QuotaPath; readonly limit: number }

/** A node's limit in the current period, `null` when nothing above or at it caps it. */
export type Room = {
  readonly path: QuotaPath
  readonly limit: number | null
  readonly used: number
}

/**
 * What a node may spend and spent: its own cap, its limit once the levels above it count, and its
 * usage in the current period.
 */
export type Spending = Room & { readonly cap: Cap | null }

/**
 * The quotas of Wica, as other modules use them. A model call passes only if `check` finds
 * room at every level, and its cost is then recorded at every level with `record`. The check and
 * the record are two steps, so calls that run at the same time may together overshoot a cap by
 * what they cost.
 */
export interface Quotas {
  /** The room of every node from the instance down to `path`, or the first node without room. */
  check(path: QuotaPath, at: Date): Promise<Result<readonly Room[], QuotaFailure>>
  /** Adds `amount` to the usage of every node from the instance down to `path`. */
  record(path: QuotaPath, amount: number, at: Date): Promise<Result<void, QuotaFailure>>
  /**
   * The spending of the node at each of `paths`, in the order given, in the period that holds
   * `at`, as an administrator reads it; unlike `check`, a node without room is no failure.
   */
  spending(
    paths: readonly QuotaPath[],
    at: Date,
  ): Promise<Result<readonly Spending[], QuotaFailure>>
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
   * `person:<id>` once the person is erased (ADR 0027). Their parents keep what they recorded.
   */
  forget(segment: string): Promise<Result<void, QuotaFailure>>
}
