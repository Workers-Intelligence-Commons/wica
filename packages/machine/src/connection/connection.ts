// The machine's side of its connection to Wica. The machine opens a WebSocket, so it needs no
// open port; it proves its identity by signing Wica's challenge, seals the session with the
// exchanged key, serves its tools over MCP, and opens the connection again when it drops.

import { type KeyRef, type MachineState, writeState } from '../config/state.ts'
import type { KeyStore } from '../keys/port.ts'
import { randomBytes, toBase64Url } from '../protocol/bytes.ts'
import { connectTranscript, rotationMessage, sealedChannel } from '../protocol/channel.ts'
import { type ForwardHandler, ForwardResponder } from '../protocol/forwarding.ts'
import {
  type Frame,
  type MachineDescription,
  PROTOCOL_VERSIONS,
  REFUSAL_CODE,
  type RefusalReason,
  subprotocol,
} from '../protocol/frames.ts'
import { PROTOCOL_ERROR, Wire, WireTransport } from '../protocol/wire.ts'
import { fail, ok, type Result } from '../result.ts'
import type { Suite } from '../suites/port.ts'
import type { LocalServersStatus } from '../tools/local-servers.ts'
import { machineServer, type MachineServices } from '../tools/server.ts'
import { connectUrl, type OpenSocket, openWebSocket } from './socket.ts'

export type ConnectionEvent =
  | { readonly type: 'connected'; readonly localServers: LocalServersStatus }
  | {
      readonly type: 'disconnected'
      readonly code: number
      readonly reason: string
      readonly retryInMs: number
    }
  /** Wica refused the machine for good, for example because the person removed it. */
  | { readonly type: 'refused'; readonly reason: string }
  | { readonly type: 'rotated'; readonly suite: string }
  | { readonly type: 'rotation-failed'; readonly failure: RotationFailure }

export type RotationFailure =
  | { readonly _tag: 'NotConnected' }
  | { readonly _tag: 'SuiteUnavailable'; readonly suite: string }
  | { readonly _tag: 'KeyUnavailable'; readonly cause: unknown }
  /** Wica refused the new key; the machine keeps its current key. */
  | { readonly _tag: 'RotationRefused'; readonly reason: string }
  /** Wica took the new key, but state.json could not record it; `nextKey` there still points to it. */
  | { readonly _tag: 'StateUnwritable'; readonly cause: unknown }

export type ConnectionOptions = {
  readonly statePath: string
  readonly state: MachineState
  /** The stores a key reference can name. */
  readonly keyStores: Readonly<Record<KeyRef['store'], KeyStore>>
  readonly suites: readonly Suite[]
  readonly description: MachineDescription
  readonly services: MachineServices
  /** Sends the HTTP requests Wica asks the machine to forward (ADR 0047). */
  readonly forward: ForwardHandler
  readonly openSocket?: OpenSocket
  readonly onEvent?: (event: ConnectionEvent) => void
  /** First wait before a new attempt, doubled at each failure up to `maxDelayMs`. */
  readonly baseDelayMs?: number
  readonly maxDelayMs?: number
}

export interface MachineConnection {
  /** Moves the machine to a new key in `suite`, signed by its current key. */
  rotate(suite?: string): Promise<Result<KeyRef, RotationFailure>>
  /** Closes the connection and stops opening it again. */
  stop(): Promise<void>
  /** The state as the machine last wrote it. */
  readonly state: MachineState
}

/** Reasons after which opening the connection again cannot succeed. */
const FINAL_REFUSALS: readonly RefusalReason[] = [
  'unknown-machine',
  'update-machine',
  'update-wica',
  'suite-unavailable',
]

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

class Connection implements MachineConnection {
  readonly #options: ConnectionOptions
  /** Changes at each start of the machine, which tells Wica its earlier processes are gone. */
  readonly #bootId = toBase64Url(randomBytes(16))
  #state: MachineState
  #wire: Wire | null = null
  #ready = false
  #stopped = false
  #failures = 0
  #timer: ReturnType<typeof setTimeout> | undefined
  #rotation: ((frame: Frame | null) => void) | null = null

  constructor(options: ConnectionOptions) {
    this.#options = options
    this.#state = options.state
    this.#open()
  }

  get state(): MachineState {
    return this.#state
  }

  #emit(event: ConnectionEvent) {
    this.#options.onEvent?.(event)
  }

  async #privateKey(ref: KeyRef): Promise<Uint8Array | null> {
    const got = await this.#options.keyStores[ref.store].get(ref.id)
    return got.ok ? got.value : null
  }

  #suite(id: string): Suite | undefined {
    return this.#options.suites.find((s) => s.id === id)
  }

  #open() {
    if (this.#stopped) return
    let phase: 'challenge' | 'welcome' | 'ready' = 'challenge'
    let transport: WireTransport | null = null
    let forwarding: ForwardResponder | null = null
    const openSocket = this.#options.openSocket ?? openWebSocket
    // The versions the machine speaks travel as subprotocols, before any frame (ADR 0046).
    const socket = openSocket(
      connectUrl(this.#state.wica, this.#state.machineId),
      PROTOCOL_VERSIONS.map(subprotocol),
      {
        open: () => {},
        bytes: (bytes) => wire.receive(bytes),
        close: (code, reason) => wire.closedBySocket(code, reason),
      },
    )
    const wire: Wire = new Wire(
      socket,
      {
        frame: (frame) => {
          if (phase === 'challenge' && frame.t === 'challenge') {
            phase = 'welcome'
            void this.#answer(wire, frame).catch((error) =>
              wire.close(PROTOCOL_ERROR, messageOf(error)),
            )
          } else if (phase === 'welcome' && frame.t === 'welcome') {
            phase = 'ready'
            transport = new WireTransport(wire)
            forwarding = new ForwardResponder(
              (message) => wire.send({ t: 'forward', message }),
              this.#options.forward,
            )
            void this.#welcome(wire, transport, frame)
          } else if (phase === 'ready' && frame.t === 'mcp') {
            transport?.deliver(frame.message)
          } else if (phase === 'ready' && frame.t === 'forward') {
            forwarding?.receive(frame.message)
          } else if (phase === 'ready' && frame.t === 'local-servers') {
            void this.#options.services.localServers.update(frame.localServers)
          } else if (
            phase === 'ready' &&
            (frame.t === 'rotated' || frame.t === 'rotation-refused')
          ) {
            this.#rotation?.(frame)
          } else {
            wire.close(PROTOCOL_ERROR, `unexpected ${frame.t} frame`)
          }
        },
        closed: (code, reason) => {
          transport?.ended()
          forwarding?.lost()
          this.#rotation?.(null)
          if (this.#wire === wire) {
            this.#wire = null
            this.#ready = false
          }
          void this.#closed(code, reason)
        },
      },
      { accepted: PROTOCOL_VERSIONS },
    )
    this.#wire = wire
  }

  async #answer(wire: Wire, challenge: Extract<Frame, { t: 'challenge' }>) {
    const version = wire.version
    if (version === null) return wire.close(PROTOCOL_ERROR, 'no protocol version')
    const key = this.#state.key
    const suite = this.#suite(key.suite)
    const privateKey = await this.#privateKey(key)
    if (suite === undefined || privateKey === null) {
      return wire.close(PROTOCOL_ERROR, 'the machine cannot use its key')
    }
    let answer: Uint8Array | null = null
    let secret: Uint8Array<ArrayBuffer> | null = null
    if (challenge.exchange && challenge.exchange.id === suite.exchange.id) {
      const answered = await suite.exchange.answer(
        new Uint8Array(challenge.exchange.offer) as Uint8Array<ArrayBuffer>,
      )
      if (answered.ok) {
        answer = answered.value.answer
        secret = answered.value.secret
      }
    }
    const transcript = connectTranscript({
      version,
      nonce: challenge.nonce,
      suite: challenge.suite,
      offer: challenge.exchange?.offer ?? null,
      machineId: this.#state.machineId,
      bootId: this.#bootId,
      description: this.#options.description,
      answer,
    })
    const signature = await suite.sign(privateKey, transcript)
    if (!signature.ok) return wire.close(PROTOCOL_ERROR, signature.failure._tag)
    const channel = secret === null ? null : await sealedChannel(secret, transcript, 'machine')
    // The proof leaves in the clear; every frame after it, in both directions, is sealed.
    const sent = wire.send({
      t: 'proof',
      machineId: this.#state.machineId,
      bootId: this.#bootId,
      description: this.#options.description,
      ...(answer === null ? {} : { exchange: { answer } }),
      signature: signature.value,
    })
    if (channel !== null) wire.useChannel(channel)
    await sent
  }

  async #welcome(wire: Wire, transport: WireTransport, welcome: Extract<Frame, { t: 'welcome' }>) {
    const { services } = this.#options
    await services.localServers.update(welcome.localServers)
    wire.startHeartbeat(welcome.heartbeatMs)
    const server = machineServer(services)
    // Wica calls the machine once MCP's own handshake is done, so the machine is connected then.
    server.oninitialized = () => void this.#initialized(wire, welcome.suite)
    await server.connect(transport)
  }

  async #initialized(wire: Wire, suite: string) {
    if (wire.isClosed) return
    this.#failures = 0
    this.#ready = true
    const localServers = await this.#options.services.localServers.status()
    this.#emit({ type: 'connected', localServers })
    if (suite !== this.#state.key.suite) {
      const rotated = await this.rotate(suite)
      if (!rotated.ok) this.#emit({ type: 'rotation-failed', failure: rotated.failure })
    }
  }

  async #closed(code: number, reason: string) {
    if (this.#stopped) return
    if (code === REFUSAL_CODE && reason === 'bad-signature' && this.#state.nextKey) {
      // Wica took the next key while the machine stopped before recording it.
      const promoted = {
        wica: this.#state.wica,
        machineId: this.#state.machineId,
        key: this.#state.nextKey,
      }
      const written = await writeState(this.#options.statePath, promoted)
      if (written.ok) {
        this.#state = promoted
        return this.#open()
      }
    }
    if (code === REFUSAL_CODE && (FINAL_REFUSALS as readonly string[]).includes(reason)) {
      this.#stopped = true
      return this.#emit({ type: 'refused', reason })
    }
    const base = this.#options.baseDelayMs ?? 200
    const delay = Math.min(base * 2 ** this.#failures++, this.#options.maxDelayMs ?? 30_000)
    this.#emit({ type: 'disconnected', code, reason, retryInMs: delay })
    this.#timer = setTimeout(() => this.#open(), delay)
  }

  async rotate(suiteId: string = this.#state.key.suite): Promise<Result<KeyRef, RotationFailure>> {
    const wire = this.#wire
    if (wire === null || !this.#ready || this.#rotation !== null)
      return fail({ _tag: 'NotConnected' })
    const current = this.#state.key
    const suite = this.#suite(suiteId)
    const currentSuite = this.#suite(current.suite)
    if (suite === undefined || currentSuite === undefined) {
      return fail({ _tag: 'SuiteUnavailable', suite: suiteId })
    }
    const pair = await suite.generate()
    if (!pair.ok) return fail({ _tag: 'SuiteUnavailable', suite: suiteId })
    const currentKey = await this.#privateKey(current)
    if (currentKey === null)
      return fail({ _tag: 'KeyUnavailable', cause: 'the current key is gone' })

    // The new key and its reference are stored before Wica hears of it; each step is undone
    // if a later one fails before Wica accepts.
    const next: KeyRef = { store: current.store, id: crypto.randomUUID(), suite: suiteId }
    const store = this.#options.keyStores[next.store]
    const put = await store.put(next.id, pair.value.privateKey)
    if (!put.ok) return fail({ _tag: 'KeyUnavailable', cause: put.failure })
    const undo = async () => {
      await writeState(this.#options.statePath, this.#state)
      await store.remove(next.id)
    }
    const pending = await writeState(this.#options.statePath, { ...this.#state, nextKey: next })
    if (!pending.ok) {
      await store.remove(next.id)
      return fail({ _tag: 'StateUnwritable', cause: pending.failure })
    }
    const publicKey = pair.value.publicKey
    const signature = await currentSuite.sign(
      currentKey,
      rotationMessage(this.#state.machineId, suiteId, publicKey),
    )
    if (!signature.ok) {
      await undo()
      return fail({ _tag: 'KeyUnavailable', cause: signature.failure })
    }
    const answer = new Promise<Frame | null>((resolve) => {
      this.#rotation = resolve
    })
    await wire.send({
      t: 'rotate',
      suite: suiteId,
      publicKey,
      signature: signature.value,
    })
    const frame = await answer
    this.#rotation = null
    if (frame === null || frame.t !== 'rotated') {
      // A connection lost here leaves Wica's choice unknown: `nextKey` stays, and the next
      // handshake finds out which key Wica holds.
      if (frame === null) return fail({ _tag: 'NotConnected' })
      await undo()
      return fail({
        _tag: 'RotationRefused',
        reason: frame.t === 'rotation-refused' ? frame.reason : frame.t,
      })
    }
    const rotated: MachineState = {
      wica: this.#state.wica,
      machineId: this.#state.machineId,
      key: next,
    }
    const written = await writeState(this.#options.statePath, rotated)
    if (!written.ok) return fail({ _tag: 'StateUnwritable', cause: written.failure })
    this.#state = rotated
    // The old key can no longer connect; failing to remove it leaves only an unused secret behind.
    await this.#options.keyStores[current.store].remove(current.id)
    this.#emit({ type: 'rotated', suite: suiteId })
    return ok(next)
  }

  async stop(): Promise<void> {
    this.#stopped = true
    clearTimeout(this.#timer)
    this.#wire?.close(1000, 'stopped')
  }
}

/** Connects the machine to its server and keeps it connected until `stop`. */
export function connectMachine(options: ConnectionOptions): MachineConnection {
  return new Connection(options)
}
