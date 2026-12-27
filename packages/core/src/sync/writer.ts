import type { Result } from '../result.ts'
import type { ChangeInput, SyncLog, SyncStorageFailure, Wake } from './port.ts'

/** A wake event carries at most this many characters of live text, under Postgres' payload limit. */
const livePieceLength = 1500

/**
 * What a module calls when a stream changes. A wake that fails is not reported: readers look at
 * the log at each heartbeat, so a lost wake only delays them.
 */
export type SyncWriter = {
  /** Appends `changes` to `stream`, then wakes its readers. */
  append(
    stream: string,
    changes: readonly ChangeInput[],
  ): Promise<Result<{ readonly head: number }, SyncStorageFailure>>
  /** Wakes the readers of `stream` after a module appended inside its own transaction. */
  changed(stream: string): Promise<void>
  /** Wakes the readers of `stream` so they check their rights again. */
  rightsChanged(stream: string): Promise<void>
  /** Sends text the model wrote at `offset` of `channel`. The text is never stored. */
  live(stream: string, channel: string, offset: number, text: string): Promise<void>
  /** Tells the readers that `channel` stopped streaming. */
  liveEnd(stream: string, channel: string): Promise<void>
  /** Calls `again` each time a reader lacks what already streamed, until the returned function. */
  liveWanted(stream: string, again: () => void): () => void
}

export function syncWriter(log: SyncLog, wake: Wake): SyncWriter {
  const changed = async (stream: string) => void (await wake.notify(stream, { kind: 'changed' }))
  return {
    async append(stream, changes) {
      const result = await log.append(stream, changes)
      if (result.ok && changes.length > 0) await changed(stream)
      return result
    },
    changed,
    rightsChanged: async (stream) => void (await wake.notify(stream, { kind: 'rights' })),
    async live(stream, channel, offset, text) {
      for (let i = 0; i < text.length; i += livePieceLength) {
        const piece = text.slice(i, i + livePieceLength)
        await wake.notify(stream, { kind: 'live', channel, offset: offset + i, text: piece })
      }
    },
    liveEnd: async (stream, channel) =>
      void (await wake.notify(stream, { kind: 'live-end', channel })),
    liveWanted: (stream, again) =>
      wake.listen(stream, (event) => {
        if (event.kind === 'live-wanted') again()
      }),
  }
}
