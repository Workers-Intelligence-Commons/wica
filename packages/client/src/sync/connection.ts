import type { Timers } from './follower.ts'

/**
 * Whether Wica answers: `ok` until a request or a socket shows that it does not. `refused`: it
 * answers requests and refuses every socket, so nothing new comes by itself until someone asks again.
 */
export type ConnectionStatus = 'ok' | 'lost' | 'refused'

/**
 * Whether the client reaches Wica, known in one place for every request and stream. Each of them
 * reports what it sees; once Wica is out of reach, the connection asks again by itself until it
 * answers, and says so, so that nothing that failed for that reason stays failed.
 */
export type Connection = {
  status(): ConnectionStatus
  /** Calls `listener` each time the status changes, until the returned function is called. */
  subscribe(listener: () => void): () => void
  /** Asks now whether Wica answers, as when the device says its network left or came back. */
  check(): void
}

export type ConnectionReports = {
  /** Wica answered, whatever it answered. */
  answered(): void
  /** A request did not reach Wica. */
  failed(): void
  /** Wica answers, and refused a socket again and again. */
  refused(): void
}

/** The first wait before asking again; it doubles up to the longest. */
const FIRST_WAIT_MS = 1000
const LONGEST_WAIT_MS = 10_000
/** A connection that held this long forgets its failures, so the next loss is asked again soon. */
const STEADY_MS = 60_000

/** An answer that takes longer than this is no answer, as on a network that drops everything. */
const PATIENCE_MS = 10_000

export type ConnectionOptions = {
  /** Tells whether Wica answers now. */
  readonly ask: () => Promise<boolean>
  readonly timers: Timers
  /** Called when Wica answers again, before anyone who listens hears of it. */
  readonly onReturn: () => void
}

/**
 * The connection of a client. It asks again and again only while someone listens, so a client
 * nobody watches starts no timer.
 */
export function connectionTo(options: ConnectionOptions): Connection & ConnectionReports {
  const { ask, timers, onReturn } = options
  const listeners = new Set<() => void>()
  let status: ConnectionStatus = 'ok'
  let failures = 0
  let returnedAt = Number.NEGATIVE_INFINITY
  let asking = false
  let cancel: (() => void) | null = null

  const set = (next: ConnectionStatus) => {
    if (status === next) return
    status = next
    if (next === 'ok') onReturn()
    for (const listener of listeners) listener()
  }
  const stopWaiting = () => {
    cancel?.()
    cancel = null
  }
  const answered = () => {
    // An answer to a request says nothing of the sockets.
    if (status !== 'lost') return
    stopWaiting()
    returnedAt = timers.now()
    set('ok')
  }
  const askLater = () => {
    if (cancel !== null || listeners.size === 0) return
    const wait = Math.min(LONGEST_WAIT_MS, FIRST_WAIT_MS * 2 ** failures)
    failures += 1
    cancel = timers.setTimeout(() => {
      cancel = null
      check()
    }, wait)
  }
  const failed = () => {
    if (status === 'ok' && timers.now() - returnedAt > STEADY_MS) failures = 0
    set('lost')
    if (!asking) askLater()
  }
  function check() {
    // The streams ask for their sockets again, which says whether they are still refused.
    if (status === 'refused') return set('ok')
    if (asking) return
    asking = true
    stopWaiting()
    const late = new Promise<false>((resolve) => {
      cancel = timers.setTimeout(() => resolve(false), PATIENCE_MS)
    })
    void Promise.race([ask(), late]).then((answers) => {
      asking = false
      stopWaiting()
      if (answers) answered()
      else failed()
    })
  }

  return {
    status: () => status,
    subscribe(listener) {
      listeners.add(listener)
      if (status === 'lost' && !asking) askLater()
      return () => {
        listeners.delete(listener)
        if (listeners.size === 0) stopWaiting()
      }
    },
    check,
    answered,
    failed,
    refused() {
      if (status === 'ok') set('refused')
    },
  }
}
