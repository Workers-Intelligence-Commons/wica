import type { CollectionConfig } from '@tanstack/db'
import type { StreamEvent } from './follower.ts'
import type { Json } from './protocol.ts'

export type StreamCollectionOptions<T extends object> = {
  readonly id: string
  /** Starts following the stream, with `onEvent` as the follower's listener. */
  readonly follow: (onEvent: (event: StreamEvent) => void) => { close(): void }
  /** The row of the collection that the entry `key` holding `value` becomes. */
  readonly toRow: (key: string, value: Json) => T
  /** The key of a row, which is the key of its entry. */
  readonly getKey: (row: T) => string
}

/**
 * The options of a TanStack DB collection that holds one stream: a row per entry, replaced as a
 * whole at each reload, and changed by each change the follower applies.
 */
export function streamCollectionOptions<T extends object>(
  options: StreamCollectionOptions<T>,
): CollectionConfig<T, string> {
  const { id, follow, toRow, getKey } = options
  return {
    id,
    getKey,
    sync: {
      rowUpdateMode: 'full',
      sync({ begin, write, commit, markReady }) {
        const follower = follow((event) => {
          if (event.type === 'reset') {
            begin({ snapshot: true })
            for (const [key, value] of event.entries)
              write({ type: 'insert', value: toRow(key, value) })
            void commit()
            markReady()
          } else if (event.type === 'changes') {
            begin()
            for (const change of event.changes) {
              if (change.op === 'delete') {
                if (change.existed) write({ type: 'delete', key: change.key })
              } else {
                const type = change.existed ? 'update' : 'insert'
                write({ type, value: toRow(change.key, change.value) })
              }
            }
            void commit()
          }
        })
        return () => follower.close()
      },
    },
  }
}
