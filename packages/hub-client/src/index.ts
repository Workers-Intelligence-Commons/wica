// @workers-intelligence-commons/wica-hub-client, the client of ADR 0008. The sources still to port
// are in legacy/.

/** The package's published name. */
export const packageName = '@workers-intelligence-commons/wica-hub-client'

export { streamCollectionOptions, type StreamCollectionOptions } from './sync/collection.ts'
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
export { memoryReplicaStore } from './sync/stores.ts'
export { webSocketConnect } from './sync/websocket.ts'
