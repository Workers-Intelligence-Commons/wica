import type { Change, Entry, Json } from '@workers-intelligence-commons/wica-client/protocol'
import type { Result } from '../result.ts'

export type { Change, Entry, Json }

/** A change before the log numbers it: `value` replaces the entry, `null` deletes it. */
export type ChangeInput = { readonly key: string; readonly value: Json | null }

export type SyncStorageFailure = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/**
 * What a reader gets after a position: the changes after it, at most the limit asked, or `reload`
 * when the log no longer holds them all (the position is older than the history kept, or ahead of
 * the head).
 */
export type ReadAfter =
  | { readonly kind: 'changes'; readonly changes: readonly Change[]; readonly head: number }
  | { readonly kind: 'reload' }

/**
 * The numbered log of every stream, with the current entries the changes lead to. A stream that
 * never changed is at head 0 with no entry.
 *
 * Each operation is atomic: on failure nothing has changed. A module that changes its own data
 * builds the log over its transaction (see `SyncLogOn`), so its data and its changes commit
 * together.
 */
export interface SyncLog {
  /**
   * Numbers `changes` after the head of `stream`, in order, and applies them to its entries.
   * Returns the new head. No change leaves the stream as it was.
   */
  append(
    stream: string,
    changes: readonly ChangeInput[],
  ): Promise<Result<{ readonly head: number }, SyncStorageFailure>>
  /** The changes of `stream` after `after`, oldest first, at most `limit` of them. */
  read(stream: string, after: number, limit: number): Promise<Result<ReadAfter, SyncStorageFailure>>
  /** Every entry of `stream`, ordered by key, and the head they reflect, read at one instant. */
  snapshot(
    stream: string,
  ): Promise<
    Result<{ readonly head: number; readonly entries: readonly Entry[] }, SyncStorageFailure>
  >
  /**
   * Forgets the changes of `stream` except the last `keep` ones. A reader behind what is kept
   * then reloads.
   */
  trim(stream: string, keep: number): Promise<Result<void, SyncStorageFailure>>
  /**
   * Erases `stream`: its changes, its entries and its head, so that nothing it held stays. It is
   * then at head 0 with no entry, as a stream that never changed, and a reader reloads it.
   * Erasing a stream that holds nothing changes nothing.
   */
  erase(stream: string): Promise<Result<void, SyncStorageFailure>>
}

/**
 * Builds the log over a database handle of a dialect, which may be a transaction. A composition
 * root hands it to a module whose writes must carry their changes.
 */
export type SyncLogOn<D> = (db: D) => SyncLog

/**
 * What wakes the readers of a stream.
 * - `changed`: the log of the stream grew.
 * - `rights`: who may read the stream may have changed.
 * - `live` and `live-end`: text that streams while the model writes, never stored.
 * - `live-wanted`: a reader just opened the stream, and lacks what already streamed. Whoever writes
 *   the text now sends it again from its start.
 */
export type WakeEvent =
  | { readonly kind: 'changed' }
  | { readonly kind: 'rights' }
  | {
      readonly kind: 'live'
      readonly channel: string
      readonly offset: number
      readonly text: string
    }
  | { readonly kind: 'live-end'; readonly channel: string }
  | { readonly kind: 'live-wanted' }

export type WakeFailure = { readonly _tag: 'WakeUnavailable'; readonly cause: unknown }

/**
 * Carries wake events from where streams change to where their readers are, on one platform. A
 * wake event is a hint that may be lost: readers also look at the log at each heartbeat.
 */
export interface Wake {
  /** Sends `event` to the listeners of `stream`, wherever they run. */
  notify(stream: string, event: WakeEvent): Promise<Result<void, WakeFailure>>
  /** Calls `listener` with each event of `stream` until the returned function is called. */
  listen(stream: string, listener: (event: WakeEvent) => void): () => void
}

export type RightsFailure = { readonly _tag: 'RightsUnavailable'; readonly cause: unknown }

/**
 * Who may read which stream, as the module that owns rights decides. The viewer is whatever the
 * server that accepted the reader authenticated, passed through unchanged.
 */
export interface StreamRights<Viewer = string> {
  canRead(viewer: Viewer, stream: string): Promise<Result<boolean, RightsFailure>>
}

/** The clock and the timers of Wica, given so a simulation drives them. */
export interface Timers {
  /** Milliseconds since an origin that never moves back. */
  now(): number
  /** Calls `run` after `ms` milliseconds unless the returned function was called first. */
  setTimeout(run: () => void, ms: number): () => void
}

/** The server side of one WebSocket. */
export interface ServerSocket {
  send(text: string): void
  /** Bytes sent but not yet handed to the network. */
  bufferedAmount(): number
  close(): void
}

/**
 * Whether the credential a reader opened its socket with still holds: `false` once it was revoked
 * or its person deactivated, `null` when that cannot be checked now.
 */
export type CredentialCheck = () => Promise<boolean | null>

/** The credential of a reader, and the name under which `Wake` tells that it may have ended. */
export type ReaderCredential = { readonly holds: CredentialCheck; readonly topic: string }
