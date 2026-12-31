import type { Follower, FollowOptions, StreamEvent, StreamStatus } from './follower.ts'
import { followStream } from './follower.ts'
import type { Json } from './protocol.ts'

/**
 * One stream followed once for every reader in the client: the follower starts with the first
 * listener and stops with the last. A listener that arrives once entries are held receives them
 * at once as a reset, so it never waits for the next change.
 */
export type SharedStream = {
  readonly stream: string
  listen(onEvent: (event: StreamEvent) => void): { close(): void }
  status(): StreamStatus
  /** The text each channel streams now, never stored. */
  live(): ReadonlyMap<string, string>
  entries(): ReadonlyMap<string, Json>
  /** Asks again for a stream Wica refused. */
  retry(): void
  /** Asks once whether a stream Wica refused may be read now. */
  look(): void
  /** Connects now a stream that waits to connect again. */
  wake(): void
}

const empty = new Map<string, never>()

export function sharedStream(follow: Omit<FollowOptions, 'onEvent'>): SharedStream {
  const listeners = new Set<(event: StreamEvent) => void>()
  let follower: Follower | null = null

  return {
    stream: follow.stream,
    listen(onEvent) {
      listeners.add(onEvent)
      if (follower === null) {
        follower = followStream({
          ...follow,
          onEvent: (event) => {
            for (const listener of listeners) listener(event)
          },
        })
      } else if (follower.replica.position !== null) {
        onEvent({ type: 'reset', entries: follower.replica.entries })
        onEvent({ type: 'status', status: follower.status() })
        if (follower.replica.live.size > 0) onEvent({ type: 'live', live: follower.replica.live })
      }
      return {
        close() {
          if (!listeners.delete(onEvent) || listeners.size > 0) return
          follower?.close()
          follower = null
        },
      }
    },
    status: () => follower?.status() ?? 'connecting',
    live: () => follower?.replica.live ?? empty,
    entries: () => follower?.replica.entries ?? empty,
    retry: () => follower?.retry(),
    look: () => follower?.look(),
    wake: () => follower?.wake(),
  }
}
