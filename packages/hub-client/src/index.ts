// @workers-intelligence-commons/wica-hub-client, the client of ADR 0008: the hub's actions, and
// its streams kept current in TanStack DB collections.

/** The package's published name. */
export const packageName = '@workers-intelligence-commons/wica-hub-client'

export {
  type AgentRow,
  type ClientFailure,
  type ClientResult,
  createHubClient,
  type HubClient,
  type HubClientOptions,
  type ItemRow,
  type Session,
} from './client.ts'
export * from './api/protocol.ts'
export { fail, ok, type Result } from './result.ts'
export { streamCollectionOptions, type StreamCollectionOptions } from './sync/collection.ts'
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
  type Change,
  type Entry,
  type Json,
} from './sync/protocol.ts'
export { Replica, type AppliedChange, type ReplicaSnapshot } from './sync/replica.ts'
export { type SharedStream, sharedStream } from './sync/shared.ts'
export {
  type DeviceReplicaStore,
  type KeyValueStorage,
  memoryReplicaStore,
  storageReplicaStore,
} from './sync/stores.ts'
export { webSocketConnect } from './sync/websocket.ts'
