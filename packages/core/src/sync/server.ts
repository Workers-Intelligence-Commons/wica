import {
  type CloseReason,
  type ClientMessage,
  type WicaMessage,
  parseClientMessage,
} from '@workers-intelligence-commons/wica-client/protocol'
import type { ServerSocket, StreamRights, SyncLog, Timers, Wake, WakeEvent } from './port.ts'

export type SyncServerOptions = {
  /** A connection that sends nothing for this long is closed: the client pings more often. */
  readonly idleTimeoutMs: number
  /** Changes read from the log and sent in one message, at most. */
  readonly pageSize: number
  /** Entries in one message of a reload, at most. */
  readonly reloadPartSize: number
  /** Above this many unsent bytes, the connection stops sending changes until the socket drains. */
  readonly highWaterBytes: number
  /** Above this many unsent bytes, live text is dropped. */
  readonly liveHighWaterBytes: number
  /** How long to wait before looking at a full socket again. */
  readonly drainRetryMs: number
  /** A live channel that sent nothing for this long is taken as ended. */
  readonly liveTimeoutMs: number
  /** Rights are checked again at a ping when the last check is older than this. */
  readonly rightsRecheckMs: number
}

const noop = () => {}

export const defaultSyncServerOptions: SyncServerOptions = {
  idleTimeoutMs: 60_000,
  pageSize: 500,
  reloadPartSize: 500,
  highWaterBytes: 1 << 20,
  liveHighWaterBytes: 64 << 10,
  drainRetryMs: 250,
  liveTimeoutMs: 60_000,
  rightsRecheckMs: 30_000,
}

export type SyncServerDependencies<Viewer = string> = {
  readonly log: Pick<SyncLog, 'read' | 'snapshot'>
  readonly wake: Wake
  readonly rights: StreamRights<Viewer>
  /** The stream whose `rights` events have a viewer's readings checked again, whatever they read. */
  readonly rightsStreamOf?: (viewer: Viewer) => string
  readonly timers: Timers
  readonly options?: Partial<SyncServerOptions>
}

/** The server side of one stream's socket: the platform hands it each text the socket receives. */
export type SyncConnection = {
  receive(text: string): void
  /** The socket closed: the connection stops. */
  closed(): void
}

/** Serves the streams of one server process to the sockets it accepts. */
/**
 * Whether the credential a reader opened its socket with still holds: `false` once it was revoked
 * or its person deactivated, `null` when that cannot be checked now.
 */
export type CredentialCheck = () => Promise<boolean | null>

export type SyncServer<Viewer = string> = {
  /**
   * Serves `stream` to `viewer`, already authenticated, over `socket`. With `credential`, each
   * check of the rights also checks that the credential still holds.
   */
  accept(
    viewer: Viewer,
    stream: string,
    socket: ServerSocket,
    credential?: CredentialCheck,
  ): SyncConnection
}

/** The connections of one stream in this process, and its live channels. */
type StreamPeers = {
  readonly connections: Set<Connection>
  /** The time each channel last streamed. */
  readonly live: Map<string, number>
  readonly unlisten: () => void
}

type Connection = { onWake(event: WakeEvent): void; liveChannels(): readonly string[] }

export function createSyncServer<Viewer = string>(
  dependencies: SyncServerDependencies<Viewer>,
): SyncServer<Viewer> {
  const { log, wake, rights, timers } = dependencies
  const options = { ...defaultSyncServerOptions, ...dependencies.options }
  const streams = new Map<string, StreamPeers>()

  function join(stream: string, connection: Connection): StreamPeers {
    let peers = streams.get(stream)
    if (peers === undefined) {
      const live = new Map<string, number>()
      const connections = new Set<Connection>()
      const unlisten = wake.listen(stream, (event) => {
        if (event.kind === 'live') live.set(event.channel, timers.now())
        if (event.kind === 'live-end') live.delete(event.channel)
        for (const c of connections) c.onWake(event)
      })
      peers = { connections, live, unlisten }
      streams.set(stream, peers)
    }
    peers.connections.add(connection)
    return peers
  }

  function leave(stream: string, connection: Connection) {
    const peers = streams.get(stream)
    if (peers === undefined) return
    peers.connections.delete(connection)
    if (peers.connections.size > 0) return
    peers.unlisten()
    streams.delete(stream)
  }

  function accept(
    viewer: Viewer,
    stream: string,
    socket: ServerSocket,
    credential?: CredentialCheck,
  ): SyncConnection {
    /** The reading the client asked for last; `null` before an open or once closed. */
    let attempt: number | null = null
    /** The last position sent for `attempt`, `null` while a reload is owed. */
    let sent: number | null = null
    /** The reading whose rights were checked at its opening. Nothing is sent for another. */
    let allowed: number | null = null
    /** Whether the current reading got its first answer, which an up-to-date client also needs. */
    let answered = false
    let rightsCheckedAt = Number.NEGATIVE_INFINITY
    let pumping = false
    let pumpAgain = false
    let cancelDrainRetry: (() => void) | null = null
    let cancelIdle: () => void = noop
    let stopped = false

    const send = (message: WicaMessage) => {
      if (!stopped) socket.send(JSON.stringify(message))
    }

    const connection: Connection = {
      onWake(event) {
        if (event.kind === 'changed') void pump()
        else if (event.kind === 'rights') void checkRights()
        else if (attempt !== null && allowed === attempt && sent !== null) {
          if (socket.bufferedAmount() > options.liveHighWaterBytes) return
          if (event.kind === 'live') send({ t: 'live', attempt, ...withoutKind(event) })
          else if (event.kind === 'live-end')
            send({ t: 'live-end', attempt, channel: event.channel })
        }
      },
      liveChannels() {
        const live = streams.get(stream)?.live
        if (live === undefined) return []
        const since = timers.now() - options.liveTimeoutMs
        for (const [channel, at] of live) if (at < since) live.delete(channel)
        return [...live.keys()]
      },
    }
    join(stream, connection)
    /** The same connection, as those who follow the rights of its viewer wake it. */
    const watching: Connection = {
      onWake: (event) => (event.kind === 'rights' ? void checkRights() : undefined),
      liveChannels: () => [],
    }
    const ownRights = dependencies.rightsStreamOf?.(viewer)
    if (ownRights !== undefined) join(ownRights, watching)

    function stop() {
      if (stopped) return
      stopped = true
      cancelIdle()
      cancelDrainRetry?.()
      leave(stream, connection)
      if (ownRights !== undefined) leave(ownRights, watching)
    }

    function heard() {
      cancelIdle()
      cancelIdle = timers.setTimeout(() => {
        stop()
        socket.close()
      }, options.idleTimeoutMs)
    }

    function closeReading(reason: CloseReason) {
      if (attempt === null) return
      send({ t: 'closed', attempt, reason })
      attempt = null
    }

    /** Checks the rights of the current reading, and closes it when they are gone. */
    async function checkRights(): Promise<boolean> {
      const current = attempt
      if (current === null) return false
      const result = await rights.canRead(viewer, stream)
      const holds = credential ? await credential() : true
      if (attempt !== current || stopped) return false
      rightsCheckedAt = timers.now()
      if (result.ok && result.value && holds === true) return true
      // A credential that no longer holds, such as an expired token, may be replaced by a fresh
      // one on a new socket; rights that are gone stay gone.
      closeReading(
        !result.ok || holds === null
          ? 'unavailable'
          : !result.value
            ? 'forbidden'
            : 'reauthenticate',
      )
      return false
    }

    async function open(message: Extract<ClientMessage, { t: 'open' }>) {
      attempt = message.attempt
      sent = message.after
      answered = false
      if (!(await checkRights())) return
      allowed = message.attempt
      await pump()
      // Only a reader that holds the stored items can place the text that streams after them.
      if (attempt === message.attempt && !stopped)
        await wake.notify(stream, { kind: 'live-wanted' })
    }

    /** Sends what the client lacks, from the log, as far as the socket takes it. */
    async function pump() {
      if (pumping) {
        pumpAgain = true
        return
      }
      pumping = true
      try {
        for (;;) {
          pumpAgain = false
          await pumpOnce()
          if (!pumpAgain || stopped) break
        }
      } finally {
        pumping = false
      }
    }

    async function pumpOnce() {
      for (;;) {
        const current = attempt
        if (current === null || allowed !== current || stopped) return
        if (socket.bufferedAmount() > options.highWaterBytes) {
          cancelDrainRetry ??= timers.setTimeout(() => {
            cancelDrainRetry = null
            void pump()
          }, options.drainRetryMs)
          return
        }
        if (sent === null) {
          const snapshot = await log.snapshot(stream)
          if (attempt !== current) continue
          if (!snapshot.ok) return closeReading('unavailable')
          const { head, entries } = snapshot.value
          const parts = Math.max(1, Math.ceil(entries.length / options.reloadPartSize))
          for (let part = 0; part < parts; part++) {
            const slice = entries.slice(
              part * options.reloadPartSize,
              (part + 1) * options.reloadPartSize,
            )
            send({ t: 'reload', attempt: current, head, part, parts, entries: slice })
          }
          sent = head
          answered = true
          continue
        }
        const read = await log.read(stream, sent, options.pageSize)
        if (attempt !== current) continue
        if (!read.ok) return closeReading('unavailable')
        if (read.value.kind === 'reload') {
          sent = null
          continue
        }
        const { changes } = read.value
        const last = changes.at(-1)
        if (last === undefined && answered) return
        send({ t: 'changes', attempt: current, changes })
        answered = true
        if (last === undefined) return
        sent = last.position
        if (changes.length < options.pageSize) return
      }
    }

    heard()
    return {
      receive(text) {
        if (stopped) return
        const message = parseClientMessage(text)
        if (message === null) return
        heard()
        if (message.t === 'open') {
          void open(message)
          return
        }
        // A ping is also when the connection looks at the log and the rights itself, in case a
        // wake was lost.
        if (attempt !== null && timers.now() - rightsCheckedAt >= options.rightsRecheckMs)
          void checkRights()
        void pump()
        send({
          t: 'pong',
          attempt,
          sent: attempt !== null && allowed === attempt ? sent : null,
          live: connection.liveChannels(),
        })
      },
      closed: stop,
    }
  }

  return { accept }
}

const withoutKind = ({ channel, offset, text }: Extract<WakeEvent, { kind: 'live' }>) => ({
  channel,
  offset,
  text,
})
