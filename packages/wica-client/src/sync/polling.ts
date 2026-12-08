import type { StreamRead } from '../api/protocol.ts'
import type { Result } from '../result.ts'
import type { Connect, Timers } from './follower.ts'
import { parseClientMessage, type WicaMessage } from './protocol.ts'

const noop = () => {}

/** Reads a stream over HTTP after a position, or from a reload when it is `null`. */
export type ReadStream = (
  stream: string,
  after: number | null,
) => Promise<Result<StreamRead, { readonly _tag: string }>>

/**
 * Follows a stream by reading it over HTTP every `everyMs`, for a client whose credential a socket
 * cannot carry, such as a guest's key in a browser. It speaks the socket's protocol to the
 * follower, so the follower and every collection work the same on both. It carries no live text:
 * the person sees each reply once Wica wrote it.
 */
export function pollingConnect(read: ReadStream, timers: Timers, everyMs: number): Connect {
  return (stream, handlers) => {
    let closed = false
    /** The reading the follower asked for last, and the last position sent for it. */
    let attempt: number | null = null
    let sent: number | null = null
    let cancel: () => void = noop

    const deliver = (message: WicaMessage) => {
      if (!closed) handlers.message(JSON.stringify(message))
    }
    const close = () => {
      if (closed) return
      closed = true
      cancel()
      handlers.close()
    }

    async function poll(mine: number) {
      if (closed || mine !== attempt) return
      const answer = await read(stream, sent)
      if (closed || mine !== attempt) return
      if (!answer.ok) {
        if (answer.failure._tag === 'Forbidden' || answer.failure._tag === 'Unauthenticated')
          return deliver({ t: 'closed', attempt: mine, reason: 'forbidden' })
        // The follower opens a new connection later, with its backoff.
        return close()
      }
      const found = answer.value
      if (found.kind === 'reload') {
        deliver({
          t: 'reload',
          attempt: mine,
          head: found.head,
          part: 0,
          parts: 1,
          entries: found.entries,
        })
        sent = found.head
      } else {
        deliver({ t: 'changes', attempt: mine, changes: found.changes })
        sent = found.changes.at(-1)?.position ?? sent
      }
      cancel = timers.setTimeout(() => void poll(mine), everyMs)
    }

    // Opens on the next turn, as a socket does, so the follower holds this connection first.
    cancel = timers.setTimeout(() => {
      if (!closed) handlers.open()
    }, 0)

    return {
      send(text) {
        const message = parseClientMessage(text)
        if (message === null || closed) return
        if (message.t === 'ping') {
          deliver({ t: 'pong', attempt, sent, live: [] })
          return
        }
        cancel()
        attempt = message.attempt
        sent = message.after
        void poll(message.attempt)
      },
      close() {
        closed = true
        cancel()
      },
    }
  }
}
