// The hub's side of a machine's connection: it challenges the machine, checks its signature against
// the public key it holds, seals the session with the exchanged key, and calls the machine's tools
// through MCP once the machine is welcomed.

import { Client } from '@modelcontextprotocol/client'
import {
  connectTranscript,
  type Frame,
  type FrameSocket,
  fromBase64Url,
  PROTOCOL_ERROR,
  PROTOCOL_VERSION,
  randomBytes,
  REFUSAL_CODE,
  type RefusalReason,
  type RotationRefusal,
  rotationMessage,
  sealedChannel,
  toBase64Url,
  Wire,
  WireTransport,
} from '@workers-intelligence-commons/wica-machine/protocol'
import type { ExchangeOffer, Suite } from '@workers-intelligence-commons/wica-machine/suites'
import type {
  LinkHost,
  Machine,
  MachineConnection,
  MachineStore,
  MachineTask,
  ToolResult,
} from './port.ts'

export type SessionOptions = {
  readonly store: MachineStore
  /** Where the session hands the machine's connection once the machine proved itself. */
  readonly host: LinkHost
  /**
   * The machine the connection's address named, when it named one: another machine's proof is
   * refused, since the address chose where the connection lives.
   */
  readonly machineId?: string
  /** The suites this hub's runtime offers, to check keys made by any of them. */
  readonly suites: readonly Suite[]
  /** The suite new keys use: a machine whose key has another suite moves to it. */
  readonly suite: Suite
  readonly now: () => Date
  readonly heartbeatMs: number
  /** Tells the hub which tasks are gone because their machine restarted. */
  readonly tasksGone?: (tasks: readonly MachineTask[]) => void
}

/** What the transport that holds the socket hands to the session. */
export type SessionInput = {
  readonly receive: (text: string) => void
  readonly closed: (code: number, reason: string) => void
}

/** Generous, because a command or a build can run for long; a lost connection still ends the call. */
const CALL_TIMEOUT_MS = 24 * 60 * 60 * 1000

const HANDSHAKE_TIMEOUT_MS = 30_000

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

/** Starts the session of a machine that just opened `socket`, by sending the challenge. */
export function acceptMachine(socket: FrameSocket, options: SessionOptions): SessionInput {
  const nonce = toBase64Url(randomBytes(32))
  let offer: ExchangeOffer | null = null
  let offerText: string | null = null
  let phase: 'challenge' | 'proof' | 'ready' = 'challenge'
  let machine: Machine | null = null
  let transport: WireTransport | null = null
  let link: MachineConnection | null = null

  const refuse = (reason: RefusalReason) => wire.close(REFUSAL_CODE, reason)

  const wire: Wire = new Wire(socket, {
    frame: (frame) => {
      if (phase === 'proof' && frame.t === 'proof') {
        phase = 'ready'
        clearTimeout(handshakeTimer)
        void welcome(frame).catch((error) => wire.close(PROTOCOL_ERROR, messageOf(error)))
      } else if (phase === 'ready' && frame.t === 'mcp') {
        transport?.deliver(frame.message)
      } else if (phase === 'ready' && frame.t === 'rotate' && link !== null) {
        void rotate(frame)
      } else {
        wire.close(PROTOCOL_ERROR, `unexpected ${frame.t} frame`)
      }
    },
    closed: () => {
      clearTimeout(handshakeTimer)
      transport?.ended()
      if (link) options.host.detach(link)
    },
  })

  async function challenge() {
    const offered = await options.suite.exchange.offer()
    if (offered.ok) {
      offer = offered.value
      offerText = toBase64Url(offered.value.offer)
    }
    phase = 'proof'
    await wire.send({
      t: 'challenge',
      v: PROTOCOL_VERSION,
      nonce,
      suite: options.suite.id,
      ...(offerText === null
        ? {}
        : { exchange: { id: options.suite.exchange.id, offer: offerText } }),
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
      nonce,
      suite: options.suite.id,
      offer: offerText,
      machineId: proof.machineId,
      bootId: proof.bootId,
      description: proof.description,
      answer,
    })
    const publicKey = fromBase64Url(machine.publicKey)
    const signature = fromBase64Url(proof.signature)
    if (publicKey === null || signature === null) return refuse('bad-signature')
    const verified = await suite.verify(publicKey, transcript, signature)
    if (!verified.ok) {
      return refuse(
        verified.failure._tag === 'SuiteUnavailable' ? 'suite-unavailable' : 'bad-signature',
      )
    }
    if (!verified.value) return refuse('bad-signature')

    let channel = null
    if (offer !== null && answer !== null) {
      const answerBytes = fromBase64Url(answer)
      const secret = answerBytes === null ? null : await offer.accept(answerBytes)
      if (secret === null || !secret.ok) return refuse('malformed')
      channel = await sealedChannel(secret.value, transcript, 'hub')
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
    const client = new Client({ name: 'wica-hub', version: '0.0.0' })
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
      pushLocalServers: (localServers) => void wire.send({ t: 'local-servers', localServers }),
      close: () => wire.close(1000, 'superseded'),
    }
    options.host.attach(link)
  }

  async function rotate(frame: Extract<Frame, { t: 'rotate' }>) {
    const current = machine
    if (current === null) return
    const refused = (reason: RotationRefusal) => wire.send({ t: 'rotation-refused', reason })
    const currentSuite = options.suites.find((s) => s.id === current.suite)
    const nextSuite = options.suites.find((s) => s.id === frame.suite)
    if (currentSuite === undefined || nextSuite === undefined) return refused('suite-unavailable')
    const publicKey = fromBase64Url(current.publicKey)
    const signature = fromBase64Url(frame.signature)
    const next = fromBase64Url(frame.publicKey)
    if (publicKey === null || signature === null || next === null) return refused('bad-signature')
    const verified = await currentSuite.verify(
      publicKey,
      rotationMessage(current.id, frame.suite, frame.publicKey),
      signature,
    )
    if (!verified.ok && verified.failure._tag === 'SuiteUnavailable')
      return refused('suite-unavailable')
    if (!verified.ok || !verified.value) return refused('bad-signature')
    const rotated = await options.store.rotateKey({
      id: current.id,
      from: current.publicKey,
      suite: frame.suite,
      publicKey: frame.publicKey,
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
    receive: (text) => wire.receive(text),
    closed: (code, reason) => wire.closedBySocket(code, reason),
  }
}
