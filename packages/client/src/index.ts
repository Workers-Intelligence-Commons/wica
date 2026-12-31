// @workers-intelligence-commons/wica-client, the client of ADR 0008: Wica's actions, and
// its streams kept current in TanStack DB collections.

/** The package's published name. */
export const packageName = '@workers-intelligence-commons/wica-client'

export {
  type AgentRow,
  type SeenRow,
  type CheckRow,
  type SheetRow,
  type TimerRow,
  type ChannelRow,
  type ConversationRow,
  type ClientFailure,
  type ClientResult,
  createWicaClient,
  isPassing,
  type WicaClient,
  type WicaClientOptions,
  type KeptAnswers,
  type ItemRow,
  type Session,
} from './client.ts'
export * from './api/index.ts'
export { fail, ok, type Result } from './result.ts'
export { streamCollectionOptions, type StreamCollectionOptions } from './sync/collection.ts'
export type { Connection, ConnectionStatus } from './sync/connection.ts'
export { defaultTimers } from './sync/clock.ts'
export {
  defaultFollowerOptions,
  followStream,
  type ClientSocket,
  type Connect,
  type Follower,
  type FollowerOptions,
  type FollowOptions,
  type ReplicaStore,
  type SocketHandlers,
  type StreamEvent,
  type StreamStatus,
  type Timers,
} from './sync/follower.ts'
export {
  conversationStream,
  indexStream,
  isReasoningChannel,
  journalId,
  journalOf,
  seatId,
  shelfStream,
  reasoningChannel,
  replyChannel,
  type Change,
  type Entry,
  type Json,
} from './sync/protocol.ts'
export { changesBetween, type Merged, mergeTexts, type Piece, placeAfter } from './text/merge.ts'
export { Replica, type AppliedChange, type ReplicaSnapshot } from './sync/replica.ts'
export { type SharedStream, sharedStream } from './sync/shared.ts'
export {
  type DeviceReplicaStore,
  type KeyValueStorage,
  memoryReplicaStore,
  storageReplicaStore,
} from './sync/stores.ts'
export { pollingConnect, type ReadStream } from './sync/polling.ts'
export { webSocketConnect } from './sync/websocket.ts'
