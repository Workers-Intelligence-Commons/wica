import type { ClientSocket, SocketHandlers } from '@workers-intelligence-commons/wica-hub-client'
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

/** The hub process a connection reaches. */
export type Endpoint = {
  readonly alive: () => boolean
  readonly accept: (socket: ServerSocket) => { receive(text: string): void; closed(): void }
}

/** How a cut shows: which sides learn that the connection closed. */
export type CutMode = 'both' | 'client' | 'hub' | 'none'

/** One WebSocket between a client and a hub process. */
export class Connection {
  readonly #up: Link
  readonly #down: Link
  #clientOpen = true
  /** The hub side opens once the hub accepted the connection. */
  #hubOpen = false
  #hub: { receive(text: string): void; closed(): void } | null = null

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
      this.#hubOpen = true
      this.#hub = endpoint.accept(this.#hubSocket())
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
          if (this.#hubOpen && this.endpoint?.alive()) this.#hub?.receive(text)
        })
      },
      close: () => {
        if (!this.#clientOpen) return
        this.#clientOpen = false
        this.#up.send('', () => this.#closeHub())
      },
    }
  }

  #hubSocket(): ServerSocket {
    return {
      send: (text) => {
        if (!this.#hubOpen) return
        this.#down.send(text, () => {
          if (this.#clientOpen) this.handlers.message(text)
        })
      },
      bufferedAmount: () => this.#down.buffered(),
      close: () => {
        if (!this.#hubOpen) return
        this.#hubOpen = false
        this.#hub?.closed()
        this.#down.send('', () => this.#closeClient())
      },
    }
  }

  #closeClient() {
    if (!this.#clientOpen) return
    this.#clientOpen = false
    this.handlers.close()
  }

  #closeHub() {
    if (!this.#hubOpen) return
    this.#hubOpen = false
    this.#hub?.closed()
  }

  /** The network between the two ends fails: nothing passes, and only `mode` learns of it. */
  cut(mode: CutMode) {
    this.#up.cut = true
    this.#down.cut = true
    if (mode === 'both' || mode === 'client') this.world.after(1, () => this.#closeClient())
    if (mode === 'both' || mode === 'hub') this.world.after(1, () => this.#closeHub())
  }

  /** The hub process died: its end stops at once, and the client hears of it or not. */
  hubDied(clientHears: boolean) {
    this.#hubOpen = false
    if (clientHears) this.world.after(1, () => this.#closeClient())
  }

  get open() {
    return this.#clientOpen || this.#hubOpen
  }

  /** The hub still serves a connection the client no longer has. */
  get openOnHubOnly() {
    return this.#hubOpen && !this.#clientOpen && this.endpoint?.alive() === true
  }
}
