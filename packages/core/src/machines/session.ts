// Wica's side of a machine's connection: it challenges the machine, checks its signature against
// the public key it holds, seals the session with the exchanged key, and calls the machine's tools
// through MCP once the machine is welcomed.

import { Client } from '@modelcontextprotocol/client'
import {
  connectTranscript,
  ForwardRequester,
  type Frame,
  type FrameSocket,
  fromBase64Url,
  PROTOCOL_ERROR,
  randomBytes,
  REFUSAL_CODE,
  type RefusalReason,
  type RotationRefusal,
  rotationMessage,
  sealedChannel,
  toBase64Url,
  Wire,
  WireTransport,
} from '../protocol/index.ts'
import type { ExchangeOffer, Suite } from '../protocol/suites/index.ts'
import { stopLeftPrograms } from './programs.ts'
import type {
  LinkHost,
  Machine,
  MachineConnection,
  MachineStore,
  MachineTask,
  ToolResult,
} from './port.ts'

export type SessionOptions = {
  /**
   * The protocol version agreed when the socket opened (ADR 0046), from the versions the machine
   * offered; the route refuses a machine that shares none before it starts a session.
   */
  readonly version: number
  readonly store: MachineStore
  /** Where the session hands the machine's connection once the machine proved itself. */
  readonly host: LinkHost
  /**
   * The machine the connection's address named, when it named one: another machine's proof is
   * refused, since the address chose where the connection lives.
   */
  readonly machineId?: string
  /** The suites this server's runtime offers, to check keys made by any of them. */
  readonly suites: readonly Suite[]
  /** The suite new keys use: a machine whose key has another suite moves to it. */
  readonly suite: Suite
  readonly now: () => Date
  readonly heartbeatMs: number
  /** Tells Wica which tasks are gone because their machine restarted. */
  readonly tasksGone?: (tasks: readonly MachineTask[]) => void
}

/** What the transport that holds the socket hands to the session. */
export type SessionInput = {
  readonly receive: (bytes: Uint8Array<ArrayBuffer>) => void
  readonly closed: (code: number, reason: string) => void
}

/** Generous, because a command or a build can run for long; a lost connection still ends the call. */
const CALL_TIMEOUT_MS = 24 * 60 * 60 * 1000

const HANDSHAKE_TIMEOUT_MS = 30_000

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** A copy of `view` over its own buffer, as WebCrypto's types want it. */
const bytes = (view: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(view)

/** Starts the session of a machine that just opened `socket`, by sending the challenge. */
export function acceptMachine(socket: FrameSocket, options: SessionOptions): SessionInput {
  const nonce = randomBytes(32)
  let offer: ExchangeOffer | null = null
  let offerBytes: Uint8Array | null = null
  let phase: 'challenge' | 'proof' | 'ready' = 'challenge'
  let machine: Machine | null = null
  let transport: WireTransport | null = null
  let link: MachineConnection | null = null
  const forwarding = new ForwardRequester((message) => wire.send({ t: 'forward', message }))

  const refuse = (reason: RefusalReason) => wire.close(REFUSAL_CODE, reason)

  const wire: Wire = new Wire(
    socket,
    {
      frame: (frame) => {
        if (phase === 'proof' && frame.t === 'proof') {
          phase = 'ready'
          clearTimeout(handshakeTimer)
          void welcome(frame).catch((error) => wire.close(PROTOCOL_ERROR, messageOf(error)))
        } else if (phase === 'ready' && frame.t === 'mcp') {
          transport?.deliver(frame.message)
        } else if (phase === 'ready' && frame.t === 'forward') {
          forwarding.receive(frame.message)
        } else if (phase === 'ready' && frame.t === 'rotate' && link !== null) {
          void rotate(frame)
        } else {
          wire.close(PROTOCOL_ERROR, `unexpected ${frame.t} frame`)
        }
      },
      closed: (code, reason) => {
        clearTimeout(handshakeTimer)
        transport?.ended()
        forwarding.lost(new Error(`the connection closed (${code} ${reason})`))
        if (link) options.host.detach(link)
      },
    },
    { agreed: options.version },
  )

  async function challenge() {
    const offered = await options.suite.exchange.offer()
    if (offered.ok) {
      offer = offered.value
      offerBytes = offered.value.offer
    }
    phase = 'proof'
    await wire.send({
      t: 'challenge',
      nonce,
      suite: options.suite.id,
      ...(offerBytes === null
        ? {}
        : { exchange: { id: options.suite.exchange.id, offer: offerBytes } }),
    })
  }

  async function welcome(proof: Extract<Frame, { t: 'proof' }>) {
    if (options.machineId !== undefined && proof.machineId !== options.machineId)
      return refuse('unknown-machine')
    const found = await options.store.machine(proof.machineId)
    if (!found.ok) return wire.close(1011, 'storage unavailable')
    if (found.value === null) return refuse('unknown-machine')
    machine = found.value
    const suite = options.suites.find((s) => s.id === found.value?.suite)
    if (suite === undefined) return refuse('suite-unavailable')
    const answer = proof.exchange?.answer ?? null
    const transcript = connectTranscript({
      version: options.version,
      nonce,
      suite: options.suite.id,
      offer: offerBytes,
      machineId: proof.machineId,
      bootId: proof.bootId,
      description: proof.description,
      answer,
    })
    const publicKey = fromBase64Url(machine.publicKey)
    if (publicKey === null) return refuse('bad-signature')
    const verified = await suite.verify(publicKey, transcript, bytes(proof.signature))
    if (!verified.ok) {
      return refuse(
        verified.failure._tag === 'SuiteUnavailable' ? 'suite-unavailable' : 'bad-signature',
      )
    }
    if (!verified.value) return refuse('bad-signature')

    let channel = null
    if (offer !== null && answer !== null) {
      const secret = await offer.accept(bytes(answer))
      if (!secret.ok) return refuse('malformed')
      channel = await sealedChannel(secret.value, transcript, 'server')
    }
    const recorded = await options.store.recordConnection({
      id: machine.id,
      bootId: proof.bootId,
      description: proof.description,
      now: options.now(),
    })
    if (!recorded.ok) return wire.close(1011, 'storage unavailable')
    if (recorded.value.gone.length > 0) options.tasksGone?.(recorded.value.gone)
    const servers = await options.store.localServers(machine.owner)
    if (!servers.ok) return wire.close(1011, 'storage unavailable')

    if (channel !== null) wire.useChannel(channel)
    await wire.send({
      t: 'welcome',
      suite: options.suite.id,
      heartbeatMs: options.heartbeatMs,
      localServers: servers.value,
    })
    wire.startHeartbeat(options.heartbeatMs)
    transport = new WireTransport(wire)
    const client = new Client({ name: 'wica', version: '0.0.0' })
    await client.connect(transport)
    if (wire.isClosed) return
    const id = machine.id
    link = {
      machineId: id,
      owner: machine.owner,
      async call(tool, input, signal) {
        const result = await client.callTool(
          { name: tool, arguments: input },
          { timeout: CALL_TIMEOUT_MS, ...(signal ? { signal } : {}) },
        )
        return result as ToolResult
      },
      forward: (request, signal) => forwarding.forward(request, signal),
      pushLocalServers: (localServers) => void wire.send({ t: 'local-servers', localServers }),
      close: () => wire.close(1000, 'superseded'),
    }
    options.host.attach(link)
    void stopLeftPrograms(options.store, link)
  }

  async function rotate(frame: Extract<Frame, { t: 'rotate' }>) {
    const current = machine
    if (current === null) return
    const refused = (reason: RotationRefusal) => wire.send({ t: 'rotation-refused', reason })
    const currentSuite = options.suites.find((s) => s.id === current.suite)
    const nextSuite = options.suites.find((s) => s.id === frame.suite)
    if (currentSuite === undefined || nextSuite === undefined) return refused('suite-unavailable')
    const publicKey = fromBase64Url(current.publicKey)
    if (publicKey === null) return refused('bad-signature')
    const verified = await currentSuite.verify(
      publicKey,
      rotationMessage(current.id, frame.suite, frame.publicKey),
      bytes(frame.signature),
    )
    if (!verified.ok && verified.failure._tag === 'SuiteUnavailable')
      return refused('suite-unavailable')
    if (!verified.ok || !verified.value) return refused('bad-signature')
    const rotated = await options.store.rotateKey({
      id: current.id,
      from: current.publicKey,
      suite: frame.suite,
      publicKey: toBase64Url(frame.publicKey),
    })
    if (!rotated.ok) {
      return refused(
        rotated.failure._tag === 'StorageUnavailable' ? 'storage-unavailable' : 'key-changed',
      )
    }
    machine = rotated.value
    await wire.send({ t: 'rotated' })
  }

  // A socket that never proves itself is not kept open.
  const handshakeTimer = setTimeout(
    () => wire.close(PROTOCOL_ERROR, 'no proof'),
    HANDSHAKE_TIMEOUT_MS,
  )
  void challenge().catch((error) => wire.close(PROTOCOL_ERROR, messageOf(error)))
  return {
    receive: (received) => wire.receive(received),
    closed: (code, reason) => wire.closedBySocket(code, reason),
  }
}
