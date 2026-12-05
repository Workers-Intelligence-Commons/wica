import type { SharedStream, StreamStatus } from '@workers-intelligence-commons/wica-hub-client'

/** What an interface shows of a stream beyond its entries: whether it is current, and live text. */
export type StreamSnapshot = {
  readonly status: StreamStatus
  /** The text each channel streams now, which the settled items replace. */
  readonly live: ReadonlyMap<string, string>
}

/**
 * A stream as React's `useSyncExternalStore` reads it: the snapshot is a new object only when the
 * status or the live text changed, so a component renders again only then.
 */
export function streamStore(stream: SharedStream) {
  let snapshot: StreamSnapshot = { status: stream.status(), live: new Map(stream.live()) }
  const listeners = new Set<() => void>()
  let following: { close(): void } | null = null

  const refresh = () => {
    const status = stream.status()
    const live = stream.live()
    const same =
      status === snapshot.status &&
      live.size === snapshot.live.size &&
      [...live].every(([channel, text]) => snapshot.live.get(channel) === text)
    if (same) return
    snapshot = { status, live: new Map(live) }
    for (const listener of listeners) listener()
  }

  return {
    subscribe(listener: () => void) {
      listeners.add(listener)
      following ??= stream.listen(refresh)
      return () => {
        listeners.delete(listener)
        if (listeners.size > 0) return
        following?.close()
        following = null
      }
    },
    getSnapshot: () => snapshot,
  }
}
