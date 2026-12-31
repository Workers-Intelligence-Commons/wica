import { type ClientMessage, type WicaMessage, type Json, parseWicaMessage } from './protocol.ts'
import {
  type AppliedChange,
  Replica,
  type ReplicaOutcome,
  type ReplicaSnapshot,
} from './replica.ts'

/** The clock and the timers of the client, given so a simulation drives them. */
export interface Timers {
  /** Milliseconds since an origin that never moves back. */
  now(): number
  /** Calls `run` after `ms` milliseconds unless the returned function was called first. */
  setTimeout(run: () => void, ms: number): () => void
}

/** What the follower calls on a socket it opened. */
export type SocketHandlers = {
  open(): void
  message(text: string): void
  /**
   * The socket closed or failed, whichever side closed it. Wica never opened it when `why` is given:
   * `forbidden` when the person may not read the stream, and `refused` when asking again would be
   * refused again, so that the follower waits to be woken.
   */
  close(why?: 'forbidden' | 'refused'): void
}

/** The client side of one socket. */
export type ClientSocket = { send(text: string): void; close(): void }

/** Opens a socket to Wica for `stream`. The handlers are called until the socket closes. */
export type Connect = (stream: string, handlers: SocketHandlers) => ClientSocket

/** Where the client keeps each stream's replica between two runs, for example across a reload. */
export interface ReplicaStore {
  load(stream: string): Promise<ReplicaSnapshot | null>
  /** Keeps `snapshot`, or forgets the stream when it is `null`. */
  save(stream: string, snapshot: ReplicaSnapshot | null): Promise<void>
}

/**
 * - `connecting`: the follower has no confirmed reading yet; its entries may be old.
 * - `live`: Wica serves the stream and the follower applies its changes.
 * - `forbidden`: the person may not read the stream; the follower holds nothing until it may.
 * - `closed`: `close` was called.
 */
export type StreamStatus = 'connecting' | 'live' | 'forbidden' | 'closed'

export type StreamEvent =
  /** The entries were replaced as a whole. */
  | { readonly type: 'reset'; readonly entries: ReadonlyMap<string, Json> }
  | { readonly type: 'changes'; readonly changes: readonly AppliedChange[] }
  | { readonly type: 'live'; readonly live: ReadonlyMap<string, string> }
  | { readonly type: 'status'; readonly status: StreamStatus }

export type FollowerOptions = {
  /** Time between two pings. */
  readonly heartbeatMs: number
  /** A socket that brings nothing for this long is taken as dead, even if it never closed. */
  readonly deadAfterMs: number
  /** The first wait before connecting again; it doubles up to `maxBackoffMs`. */
  readonly backoffMs: number
  readonly maxBackoffMs: number
}

const noop = () => {}

export const defaultFollowerOptions: FollowerOptions = {
  heartbeatMs: 15_000,
  deadAfterMs: 40_000,
  backoffMs: 500,
  maxBackoffMs: 30_000,
}

export type FollowOptions = {
  readonly stream: string
  readonly connect: Connect
  readonly timers: Timers
  /** A number in [0, 1), which spreads the reconnections of many clients. */
  readonly random: () => number
  readonly store: ReplicaStore
  readonly onEvent: (event: StreamEvent) => void
  readonly options?: Partial<FollowerOptions>
}

/** A stream the client follows. */
export type Follower = {
  /** The entries, the position and the live text the follower holds now. */
  readonly replica: Replica
  status(): StreamStatus
  /** Asks again for a stream Wica refused. */
  retry(): void
  /** Asks once whether a stream Wica refused may be read now; it stays `forbidden` until then. */
  look(): void
  /** Connects now rather than at the end of the wait, once Wica is known to answer again. */
  wake(): void
  /** Stops following and closes the socket. The kept replica stays in the store. */
  close(): void
}

/**
 * Follows one stream: keeps a replica of it from the store, Wica's reload and its changes,
 * reconnects with backoff, detects a dead socket with heartbeats, and resumes from its position
 * when it finds a gap.
 */
export function followStream(follow: FollowOptions): Follower {
  const { stream, connect, timers, random, store, onEvent } = follow
  const options = { ...defaultFollowerOptions, ...follow.options }
  const replica = new Replica()
  let status: StreamStatus = 'connecting'
  let socket: ClientSocket | null = null
  /** Each socket gets a generation, so the handlers of an older socket do nothing. */
  let generation = 0
  let attempt = 0
  let opened = false
  let openSentAt = 0
  let lastHeard = 0
  let failures = 0
  /** Set when a pong showed changes the replica lacks, so the next one confirms the gap. */
  let behind = false
  let cancelTimer: () => void = noop
  let saving = Promise.resolve()

  const setStatus = (next: StreamStatus) => {
    if (next === 'live') failures = 0
    if (status === next) return
    status = next
    onEvent({ type: 'status', status })
  }

  const persist = () => {
    const snapshot = replica.snapshot()
    saving = saving.then(() => store.save(stream, snapshot)).catch(() => {})
  }

  const send = (message: ClientMessage) => socket?.send(JSON.stringify(message))

  function sendOpen() {
    attempt += 1
    opened = true
    openSentAt = timers.now()
    behind = false
    send({ t: 'open', attempt, after: replica.position })
  }

  function dropSocket() {
    generation += 1
    const old = socket
    socket = null
    opened = false
    old?.close()
  }

  function schedule(run: () => void, ms: number) {
    cancelTimer()
    cancelTimer = timers.setTimeout(run, ms)
  }

  function reconnectLater() {
    dropSocket()
    if (status === 'closed' || status === 'forbidden') return
    setStatus('connecting')
    const ceiling = Math.min(options.maxBackoffMs, options.backoffMs * 2 ** failures)
    failures += 1
    schedule(connectNow, ceiling * (0.5 + random() / 2))
  }

  function heartbeat() {
    if (socket === null) return
    if (timers.now() - lastHeard > options.deadAfterMs) return reconnectLater()
    send({ t: 'ping' })
    schedule(heartbeat, options.heartbeatMs)
  }

  function connectNow() {
    dropSocket()
    const mine = generation
    lastHeard = timers.now()
    const handlers: SocketHandlers = {
      open() {
        if (mine !== generation) return
        lastHeard = timers.now()
        sendOpen()
      },
      message(text) {
        if (mine !== generation) return
        lastHeard = timers.now()
        const message = parseWicaMessage(text)
        if (message !== null) receive(message)
      },
      close(why) {
        if (mine !== generation) return
        if (why === 'forbidden') return forbid()
        if (why === undefined) return reconnectLater()
        dropSocket()
        cancelTimer()
        setStatus('connecting')
      },
    }
    socket = connect(stream, handlers)
    schedule(heartbeat, options.heartbeatMs)
  }

  function outcome(result: ReplicaOutcome) {
    if (result.kind === 'none') return
    setStatus('live')
    if (result.kind === 'reset') onEvent({ type: 'reset', entries: replica.entries })
    else if (result.changes.length > 0) onEvent({ type: 'changes', changes: result.changes })
    persist()
    if (result.kind === 'changes' && result.gap) sendOpen()
  }

  function receive(message: WicaMessage) {
    if (message.t === 'pong') return pong(message)
    if (message.attempt !== attempt) return
    switch (message.t) {
      case 'reload':
        return outcome(replica.reload(message))
      case 'changes':
        // Any answer to the current opening, even empty, shows Wica serves the stream.
        if (replica.position !== null) setStatus('live')
        return outcome(replica.apply(message.changes))
      case 'live':
        if (replica.addLive(message.channel, message.offset, message.text))
          onEvent({ type: 'live', live: replica.live })
        return
      case 'live-end':
        if (replica.live.delete(message.channel)) onEvent({ type: 'live', live: replica.live })
        return
      case 'closed':
        // A new socket carries the credential the platform holds now.
        return message.reason === 'forbidden' ? forbid() : reconnectLater()
    }
  }

  /** Keeps nothing of a stream the person may not read, and asks for it no more until `retry` or `look`. */
  function forbid() {
    if (status !== 'forbidden') {
      replica.clear()
      persist()
      onEvent({ type: 'reset', entries: replica.entries })
    }
    setStatus('forbidden')
    dropSocket()
    cancelTimer()
  }

  function pong(message: Extract<WicaMessage, { t: 'pong' }>) {
    if (replica.keepLive(message.live)) onEvent({ type: 'live', live: replica.live })
    if (!opened) return
    if (message.attempt !== attempt) {
      // Wica has no reading for this opening: the open was lost on the way.
      if (timers.now() - openSentAt >= options.heartbeatMs) sendOpen()
      return
    }
    const lacking =
      message.sent !== null && (replica.position === null || message.sent > replica.position)
    // Changes still on the way explain one such pong; two in a row mean they were lost.
    if (lacking && behind) sendOpen()
    else behind = lacking
    // Wica serves this opening and the replica lacks nothing it sent, even if its first answer
    // was lost.
    if (!lacking && message.sent !== null && replica.position !== null) setStatus('live')
  }

  void store
    .load(stream)
    .catch(() => null)
    .then((snapshot) => {
      if (status === 'closed') return
      if (snapshot !== null) {
        replica.restore(snapshot)
        onEvent({ type: 'reset', entries: replica.entries })
      }
      connectNow()
    })

  return {
    replica,
    status: () => status,
    retry() {
      if (status !== 'forbidden') return
      setStatus('connecting')
      failures = 0
      connectNow()
    },
    look() {
      if (status === 'forbidden' && socket === null) connectNow()
    },
    wake() {
      if (status !== 'connecting' || opened) return
      failures = 0
      connectNow()
    },
    close() {
      setStatus('closed')
      cancelTimer()
      dropSocket()
    },
  }
}
