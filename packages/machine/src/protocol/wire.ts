// One end of the connection between the hub and a machine: it turns frames into socket text through
// the channel, in order, checks the heartbeat, and carries MCP messages as `mcp` frames.

import type { JSONRPCMessage, Transport } from '@modelcontextprotocol/server'
import { type Channel, plainChannel } from './channel.ts'
import { type Frame, parseFrame } from './frames.ts'

/** The socket under a wire. The owner of the socket hands incoming text to `Wire.receive`. */
export interface FrameSocket {
  send(text: string): void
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
  #channel: Channel = plainChannel
  #sending: Promise<void> = Promise.resolve()
  #receiving: Promise<void> = Promise.resolve()
  #closed = false
  #lastHeard = Date.now()
  #heartbeat: ReturnType<typeof setInterval> | undefined

  constructor(socket: FrameSocket, handlers: WireHandlers) {
    this.#socket = socket
    this.#handlers = handlers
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
    const channel = this.#channel
    this.#sending = this.#sending.then(async () => {
      const text = await channel.seal(JSON.stringify(frame))
      if (!this.#closed) this.#socket.send(text)
    })
    return this.#sending
  }

  /** Text that arrived on the socket. A frame that cannot be read closes the connection. */
  receive(text: string): void {
    this.#lastHeard = Date.now()
    this.#receiving = this.#receiving.then(async () => {
      if (this.#closed) return
      const opened = await this.#channel.open(text)
      let frame: Frame | null = null
      try {
        frame = opened === null ? null : parseFrame(JSON.parse(opened))
      } catch {
        frame = null
      }
      if (frame === null) return this.close(PROTOCOL_ERROR, 'unreadable frame')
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
