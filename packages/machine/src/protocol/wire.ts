// One end of the connection between Wica and a machine: it turns frames into socket bytes through
// the channel, in order, checks the heartbeat, and carries MCP messages as `mcp` frames. Every
// frame is binary and written in the protocol version agreed when the socket opened (ADR 0046).

import type { JSONRPCMessage, Transport } from '@modelcontextprotocol/server'
import { type Channel, plainChannel } from './channel.ts'
import { decodeFrame, encodeFrame, type Frame } from './frames.ts'

/** The socket under a wire. The owner of the socket hands incoming bytes to `Wire.receive`. */
export interface FrameSocket {
  send(bytes: Uint8Array<ArrayBuffer>): void
  close(code?: number, reason?: string): void
}

// Close codes of this protocol. A WebSocket client may only close with 1000 or a code from 3000
// to 4999, so the protocol's own codes sit in the 4000 range.

/** Close code for a frame that cannot be opened or read. */
export const PROTOCOL_ERROR = 4002
/** Close code when the other side stopped answering heartbeats. */
export const HEARTBEAT_LOST = 4003

export type WireHandlers = {
  readonly frame: (frame: Frame) => void
  readonly closed: (code: number, reason: string) => void
}

export class Wire {
  readonly #socket: FrameSocket
  readonly #handlers: WireHandlers
  /** The versions this end accepts until the first frame fixes one. */
  readonly #accepted: readonly number[]
  #version: number | null
  #channel: Channel = plainChannel
  #sending: Promise<void> = Promise.resolve()
  #receiving: Promise<void> = Promise.resolve()
  #closed = false
  #lastHeard = Date.now()
  #heartbeat: ReturnType<typeof setInterval> | undefined

  /**
   * `version` is the version agreed when the socket opened, as Wica knows it. A machine, which
   * offered `accepted`, learns it from the first frame Wica sends; every later frame keeps it.
   */
  constructor(
    socket: FrameSocket,
    handlers: WireHandlers,
    version: { readonly agreed: number } | { readonly accepted: readonly number[] },
  ) {
    this.#socket = socket
    this.#handlers = handlers
    this.#version = 'agreed' in version ? version.agreed : null
    this.#accepted = 'agreed' in version ? [version.agreed] : version.accepted
  }

  /** The version of the frames, once it is known. */
  get version(): number | null {
    return this.#version
  }

  get isClosed(): boolean {
    return this.#closed
  }

  /** Seals every frame from now on, in both directions. */
  useChannel(channel: Channel): void {
    this.#channel = channel
  }

  send(frame: Frame): Promise<void> {
    if (this.#closed) return Promise.resolve()
    const version = this.#version
    if (version === null) return Promise.reject(new Error('no protocol version is agreed yet'))
    const channel = this.#channel
    this.#sending = this.#sending.then(async () => {
      const sealed = await channel.seal(encodeFrame(frame, version))
      if (!this.#closed) this.#socket.send(sealed)
    })
    return this.#sending
  }

  /** Bytes that arrived on the socket. A frame that cannot be read closes the connection. */
  receive(bytes: Uint8Array<ArrayBuffer>): void {
    this.#lastHeard = Date.now()
    this.#receiving = this.#receiving.then(async () => {
      if (this.#closed) return
      const opened = await this.#channel.open(bytes)
      const decoded = opened === null ? null : decodeFrame(opened)
      if (decoded === null || !this.#accepted.includes(decoded.version))
        return this.close(PROTOCOL_ERROR, 'unreadable frame')
      if (this.#version === null) this.#version = decoded.version
      else if (decoded.version !== this.#version)
        return this.close(PROTOCOL_ERROR, 'the frames changed version')
      const frame = decoded.frame
      if (frame.t === 'ping') return void this.send({ t: 'pong' })
      if (frame.t === 'pong') return
      this.#handlers.frame(frame)
    })
  }

  /**
   * Sends a ping every `intervalMs` and closes the connection when nothing came for three
   * intervals: a connection that died without closing is found that way.
   */
  startHeartbeat(intervalMs: number): void {
    clearInterval(this.#heartbeat)
    this.#lastHeard = Date.now()
    this.#heartbeat = setInterval(() => {
      if (Date.now() - this.#lastHeard > 3 * intervalMs)
        this.close(HEARTBEAT_LOST, 'heartbeat lost')
      else void this.send({ t: 'ping' })
    }, intervalMs)
  }

  /** Closes the socket; `closed` runs once, whoever closed first. */
  close(code = 1000, reason = ''): void {
    if (this.#closed) return
    this.#socket.close(code, reason)
    this.closedBySocket(code, reason)
  }

  /** The socket closed. */
  closedBySocket(code: number, reason: string): void {
    if (this.#closed) return
    this.#closed = true
    clearInterval(this.#heartbeat)
    this.#handlers.closed(code, reason)
  }
}

/**
 * An MCP transport over a wire. The wire's owner hands it the messages of `mcp` frames through
 * `deliver`, and tells it when the wire closed.
 */
export class WireTransport implements Transport {
  readonly #wire: Wire
  onclose?: (() => void) | undefined
  onerror?: ((error: Error) => void) | undefined
  onmessage?: (<T extends JSONRPCMessage>(message: T) => void) | undefined

  constructor(wire: Wire) {
    this.#wire = wire
  }

  async start(): Promise<void> {}

  async send(message: JSONRPCMessage): Promise<void> {
    if (this.#wire.isClosed) throw new Error('the connection to the machine is closed')
    await this.#wire.send({ t: 'mcp', message })
  }

  deliver(message: unknown): void {
    this.onmessage?.(message as JSONRPCMessage)
  }

  ended(): void {
    this.onclose?.()
  }

  async close(): Promise<void> {
    this.#wire.close()
  }
}
