import type { ClientSocket, SocketHandlers } from '@workers-intelligence-commons/wica-client'
import type { ServerSocket } from '../../../src/sync/port.ts'
import type { World } from './world.ts'

/** How a link carries messages while faults are on. Once healed, only latency and bandwidth stay. */
export type LinkProfile = {
  readonly latencyMs: number
  readonly jitterMs: number
  readonly bytesPerMs: number
  readonly loss: number
  readonly duplicate: number
  readonly reorder: number
}

/** One direction of a connection. */
class Link {
  cut = false
  #busyUntil = 0
  #sending: { end: number; size: number }[] = []

  private readonly world: World
  private readonly profile: LinkProfile
  private readonly faults: () => boolean

  constructor(world: World, profile: LinkProfile, faults: () => boolean) {
    this.world = world
    this.profile = profile
    this.faults = faults
  }

  /** Bytes queued and not yet on the wire. */
  buffered() {
    this.#sending = this.#sending.filter((s) => s.end > this.world.now)
    return this.#sending.reduce((sum, s) => sum + s.size, 0)
  }

  send(text: string, deliver: () => void) {
    if (this.cut) return
    const { world, profile } = this
    const size = text.length
    const start = Math.max(world.now, this.#busyUntil)
    this.#busyUntil = start + size / profile.bytesPerMs
    this.#sending.push({ end: this.#busyUntil, size })
    const faulty = this.faults()
    if (faulty && world.rng.chance(profile.loss)) return
    const copies = faulty && world.rng.chance(profile.duplicate) ? 2 : 1
    for (let i = 0; i < copies; i++) {
      let delay = profile.latencyMs + world.rng.next() * profile.jitterMs
      if (faulty && (i > 0 || world.rng.chance(profile.reorder)))
        delay += world.rng.next() * 4 * (profile.latencyMs + 10)
      world.at(this.#busyUntil + delay, () => {
        if (!this.cut) deliver()
      })
    }
  }
}

/** The server process a connection reaches. */
export type Endpoint = {
  readonly alive: () => boolean
  readonly accept: (socket: ServerSocket) => { receive(text: string): void; closed(): void }
}

/** How a cut shows: which sides learn that the connection closed. */
export type CutMode = 'both' | 'client' | 'server' | 'none'

/** One WebSocket between a client and a server process. */
export class Connection {
  readonly #up: Link
  readonly #down: Link
  #clientOpen = true
  /** The server side opens once Wica accepted the connection. */
  #wicaOpen = false
  #wica: { receive(text: string): void; closed(): void } | null = null

  private readonly world: World
  private readonly handlers: SocketHandlers
  private readonly endpoint: Endpoint | null

  constructor(
    world: World,
    profile: LinkProfile,
    faults: () => boolean,
    handlers: SocketHandlers,
    endpoint: Endpoint | null,
  ) {
    this.world = world
    this.handlers = handlers
    this.endpoint = endpoint
    this.#up = new Link(world, profile, faults)
    this.#down = new Link(world, profile, faults)
    const latency = profile.latencyMs
    world.after(latency, () => {
      if (this.#up.cut) return
      if (endpoint === null || !endpoint.alive()) {
        // Nobody listens: the client learns it once the refusal comes back.
        world.after(latency, () => this.#closeClient())
        return
      }
      this.#wicaOpen = true
      this.#wica = endpoint.accept(this.#wicaSocket())
      world.after(latency, () => {
        if (!this.#down.cut && this.#clientOpen) handlers.open()
      })
    })
  }

  /** The client's end, which the follower holds. */
  clientSocket(): ClientSocket {
    return {
      send: (text) => {
        if (!this.#clientOpen) return
        this.#up.send(text, () => {
          if (this.#wicaOpen && this.endpoint?.alive()) this.#wica?.receive(text)
        })
      },
      close: () => {
        if (!this.#clientOpen) return
        this.#clientOpen = false
        this.#up.send('', () => this.#closeServer())
      },
    }
  }

  #wicaSocket(): ServerSocket {
    return {
      send: (text) => {
        if (!this.#wicaOpen) return
        this.#down.send(text, () => {
          if (this.#clientOpen) this.handlers.message(text)
        })
      },
      bufferedAmount: () => this.#down.buffered(),
      close: () => {
        if (!this.#wicaOpen) return
        this.#wicaOpen = false
        this.#wica?.closed()
        this.#down.send('', () => this.#closeClient())
      },
    }
  }

  #closeClient() {
    if (!this.#clientOpen) return
    this.#clientOpen = false
    this.handlers.close()
  }

  #closeServer() {
    if (!this.#wicaOpen) return
    this.#wicaOpen = false
    this.#wica?.closed()
  }

  /** The network between the two ends fails: nothing passes, and only `mode` learns of it. */
  cut(mode: CutMode) {
    this.#up.cut = true
    this.#down.cut = true
    if (mode === 'both' || mode === 'client') this.world.after(1, () => this.#closeClient())
    if (mode === 'both' || mode === 'server') this.world.after(1, () => this.#closeServer())
  }

  /** The server process died: its end stops at once, and the client hears of it or not. */
  wicaDied(clientHears: boolean) {
    this.#wicaOpen = false
    if (clientHears) this.world.after(1, () => this.#closeClient())
  }

  get open() {
    return this.#clientOpen || this.#wicaOpen
  }

  /** Wica still serves a connection the client no longer has. */
  get openOnWicaOnly() {
    return this.#wicaOpen && !this.#clientOpen && this.endpoint?.alive() === true
  }
}
