// The frames Wica and a machine exchange over the WebSocket the machine opens. Wica defines
// this transport because no MCP transport lets a server open the connection to its client: the
// machine is the MCP server, and MCP messages travel inside `mcp` frames.
//
// Every frame is binary (ADR 0046): its protocol version, its kind, then its fields in the
// encoding of `codec.ts`. Bytes, such as a forwarded body, travel as they are. A change to the
// frames gets a new version, which `PROTOCOL_VERSIONS` adds.

import { Malformed, Reader, Writer } from './codec.ts'
import type {
  ForwardHead,
  ForwardMessage,
  ForwardRefusal,
  ForwardResponseHead,
  HeaderList,
  RedirectMode,
} from './forwarding.ts'

/** What a machine says about itself: its system, its architecture and its available programs. */
export type MachineDescription = {
  readonly os: string
  readonly arch: string
  readonly release: string
  readonly hostname: string
  readonly programs: readonly string[]
}

/** A Local server as Wica holds it: an MCP server started by a command on the machine. */
export type LocalServerConfig = {
  readonly name: string
  readonly command: string
  readonly args: readonly string[]
}

/**
 * The versions of the protocol this code speaks, newest first. Version 3 is the first binary one;
 * versions 1 and 2 were JSON text, which this code no longer speaks.
 */
export const PROTOCOL_VERSIONS: readonly number[] = [3]

/**
 * The WebSocket subprotocol that names `version`. The machine offers one for each version it
 * speaks when it opens the socket, so the version is agreed before any frame (ADR 0046).
 */
export const subprotocol = (version: number): string => `wica-machine.${version}`

/** The versions a list of offered subprotocols names, ignoring the others. */
export function offeredVersions(protocols: readonly string[]): number[] {
  return protocols.flatMap((p) => {
    const match = /^wica-machine\.(\d+)$/.exec(p.trim())
    return match?.[1] === undefined ? [] : [Number(match[1])]
  })
}

/**
 * The newest version both sides speak, or the side that must be updated: the machine when every
 * version it offers is older than those `spoken` here, Wica otherwise.
 */
export function chooseVersion(
  offered: readonly number[],
  spoken: readonly number[] = PROTOCOL_VERSIONS,
): { readonly version: number } | { readonly update: 'machine' | 'wica' } {
  const shared = spoken.filter((v) => offered.includes(v))
  if (shared.length > 0) return { version: Math.max(...shared) }
  const newestOffered = offered.length === 0 ? 0 : Math.max(...offered)
  return { update: newestOffered < Math.min(...spoken) ? 'machine' : 'wica' }
}

/**
 * Why Wica closed the connection. Wica closes with code `REFUSAL_CODE` and the reason as
 * the close reason, because a refusal may come once the machine already expects sealed frames.
 */
export const REFUSAL_CODE = 4001

export type RefusalReason =
  | 'unknown-machine'
  | 'bad-signature'
  | 'suite-unavailable'
  /** The machine and Wica share no protocol version, and the machine is the older (ADR 0046). */
  | 'update-machine'
  /** The machine and Wica share no protocol version, and Wica is the older (ADR 0046). */
  | 'update-wica'
  | 'malformed'

/** Why Wica kept the machine's current key; in every case Wica changed nothing. */
export type RotationRefusal =
  | 'bad-signature'
  | 'suite-unavailable'
  | 'key-changed'
  | 'storage-unavailable'

/** Sent in the clear, before the channel is sealed. */
export type HandshakeFrame =
  | {
      readonly t: 'challenge'
      readonly nonce: Uint8Array
      /** The suite Wica wants keys in; a machine whose key has another suite rotates. */
      readonly suite: string
      /** Absent when Wica's runtime offers no hybrid key exchange. */
      readonly exchange?: { readonly id: string; readonly offer: Uint8Array }
    }
  | {
      readonly t: 'proof'
      readonly machineId: string
      /** Changes at each start of the machine, which tells Wica its processes are gone. */
      readonly bootId: string
      readonly description: MachineDescription
      readonly exchange?: { readonly answer: Uint8Array }
      readonly signature: Uint8Array
    }

/** Sent through the channel, sealed when the handshake exchanged keys. */
export type SessionFrame =
  | {
      readonly t: 'welcome'
      readonly suite: string
      readonly heartbeatMs: number
      readonly localServers: readonly LocalServerConfig[]
    }
  | { readonly t: 'local-servers'; readonly localServers: readonly LocalServerConfig[] }
  | { readonly t: 'mcp'; readonly message: unknown }
  | { readonly t: 'ping' }
  | { readonly t: 'pong' }
  | {
      readonly t: 'rotate'
      readonly suite: string
      readonly publicKey: Uint8Array
      readonly signature: Uint8Array
    }
  | { readonly t: 'rotated' }
  | { readonly t: 'rotation-refused'; readonly reason: RotationRefusal }
  /** A message of an HTTP request the machine forwards (ADR 0047). */
  | { readonly t: 'forward'; readonly message: ForwardMessage }

export type Frame = HandshakeFrame | SessionFrame

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every((v) => typeof v === 'string')

/** Whether `value`, read from JSON, is a list of Local servers. */
export function isLocalServers(value: unknown): value is LocalServerConfig[] {
  return (
    Array.isArray(value) &&
    value.every(
      (s) =>
        isObject(s) &&
        typeof s.name === 'string' &&
        typeof s.command === 'string' &&
        isStrings(s.args),
    )
  )
}

const KIND = {
  challenge: 1,
  proof: 2,
  welcome: 3,
  'local-servers': 4,
  mcp: 5,
  ping: 6,
  pong: 7,
  rotate: 8,
  rotated: 9,
  'rotation-refused': 10,
} as const

const FORWARD_KIND = {
  request: 16,
  body: 17,
  'body-end': 18,
  response: 19,
  chunk: 20,
  end: 21,
  failed: 22,
  cancel: 23,
  credit: 24,
} as const

const REDIRECTS: readonly RedirectMode[] = ['follow', 'manual', 'error']
const ROTATION_REFUSALS: readonly RotationRefusal[] = [
  'bad-signature',
  'suite-unavailable',
  'key-changed',
  'storage-unavailable',
]

const writeDescription = (w: Writer, d: MachineDescription) =>
  w
    .text(d.os)
    .text(d.arch)
    .text(d.release)
    .text(d.hostname)
    .list(d.programs, (into, p) => into.text(p))

const readDescription = (r: Reader): MachineDescription => ({
  os: r.text(),
  arch: r.text(),
  release: r.text(),
  hostname: r.text(),
  programs: r.list((from) => from.text()),
})

const writeServers = (w: Writer, servers: readonly LocalServerConfig[]) =>
  w.list(servers, (into, s) =>
    into
      .text(s.name)
      .text(s.command)
      .list(s.args, (each, a) => each.text(a)),
  )

const readServers = (r: Reader): LocalServerConfig[] =>
  r.list((from) => ({
    name: from.text(),
    command: from.text(),
    args: from.list((each) => each.text()),
  }))

const writeHeaders = (w: Writer, headers: HeaderList) =>
  w.list(headers, (into, [name, value]) => into.text(name).text(value))

const readHeaders = (r: Reader): [string, string][] => r.list((from) => [from.text(), from.text()])

const writeHead = (w: Writer, head: ForwardHead) =>
  writeHeaders(w.text(head.method).text(head.url), head.headers).uint(
    REDIRECTS.indexOf(head.redirect),
  )

function readHead(r: Reader): ForwardHead {
  const method = r.text()
  const url = r.text()
  const headers = readHeaders(r)
  const redirect = REDIRECTS[r.uint()]
  if (redirect === undefined) throw new Malformed('unknown redirect mode')
  return { method, url, headers, redirect }
}

const writeResponseHead = (w: Writer, head: ForwardResponseHead) =>
  writeHeaders(w.uint(head.status).text(head.statusText), head.headers)

const readResponseHead = (r: Reader): ForwardResponseHead => ({
  status: r.uint(),
  statusText: r.text(),
  headers: readHeaders(r),
})

const writeRefusal = (w: Writer, f: ForwardRefusal) =>
  f._tag === 'Refused' ? w.uint(0).text(f.reason).text(f.message) : w.uint(1).text(f.message)

function readRefusal(r: Reader): ForwardRefusal {
  const tag = r.uint()
  if (tag === 0) return { _tag: 'Refused', reason: r.text(), message: r.text() }
  if (tag === 1) return { _tag: 'Failed', message: r.text() }
  throw new Malformed('unknown refusal')
}

function writeForward(w: Writer, m: ForwardMessage) {
  w.uint(FORWARD_KIND[m.k]).uint(m.id)
  switch (m.k) {
    case 'request':
      return writeHead(w, m.head).bool(m.body).uint(m.window)
    case 'body':
    case 'chunk':
      return w.bytes(m.chunk)
    case 'response':
      return writeResponseHead(w, m.head)
    case 'failed':
      return writeRefusal(w, m.failure)
    case 'credit':
      return w.uint(m.bytes)
    default:
      return w
  }
}

function readForward(kind: number, r: Reader): ForwardMessage {
  const id = r.uint()
  switch (kind) {
    case FORWARD_KIND.request:
      return { k: 'request', id, head: readHead(r), body: r.bool(), window: r.uint() }
    case FORWARD_KIND.body:
      return { k: 'body', id, chunk: r.bytes() }
    case FORWARD_KIND['body-end']:
      return { k: 'body-end', id }
    case FORWARD_KIND.response:
      return { k: 'response', id, head: readResponseHead(r) }
    case FORWARD_KIND.chunk:
      return { k: 'chunk', id, chunk: r.bytes() }
    case FORWARD_KIND.end:
      return { k: 'end', id }
    case FORWARD_KIND.failed:
      return { k: 'failed', id, failure: readRefusal(r) }
    case FORWARD_KIND.cancel:
      return { k: 'cancel', id }
    case FORWARD_KIND.credit:
      return { k: 'credit', id, bytes: r.uint() }
    default:
      throw new Malformed(`unknown frame kind ${kind}`)
  }
}

/** The bytes of `frame` in protocol `version`. */
export function encodeFrame(frame: Frame, version: number): Uint8Array<ArrayBuffer> {
  const w = new Writer().uint(version)
  if (frame.t === 'forward') {
    writeForward(w, frame.message)
    return w.done()
  }
  w.uint(KIND[frame.t])
  switch (frame.t) {
    case 'challenge':
      w.bytes(frame.nonce)
        .text(frame.suite)
        .optional(frame.exchange, (into, e) => into.text(e.id).bytes(e.offer))
      break
    case 'proof':
      writeDescription(w.text(frame.machineId).text(frame.bootId), frame.description)
        .optional(frame.exchange, (into, e) => into.bytes(e.answer))
        .bytes(frame.signature)
      break
    case 'welcome':
      writeServers(w.text(frame.suite).uint(frame.heartbeatMs), frame.localServers)
      break
    case 'local-servers':
      writeServers(w, frame.localServers)
      break
    case 'mcp':
      // An MCP message is JSON-RPC, whose own encoding is JSON.
      w.text(JSON.stringify(frame.message))
      break
    case 'rotate':
      w.text(frame.suite).bytes(frame.publicKey).bytes(frame.signature)
      break
    case 'rotation-refused':
      w.uint(ROTATION_REFUSALS.indexOf(frame.reason))
      break
    default:
      break
  }
  return w.done()
}

function readFrame(kind: number, r: Reader): Frame {
  switch (kind) {
    case KIND.challenge: {
      const nonce = r.bytes()
      const suite = r.text()
      const exchange = r.optional((from) => ({ id: from.text(), offer: from.bytes() }))
      return { t: 'challenge', nonce, suite, ...(exchange ? { exchange } : {}) }
    }
    case KIND.proof: {
      const machineId = r.text()
      const bootId = r.text()
      const description = readDescription(r)
      const exchange = r.optional((from) => ({ answer: from.bytes() }))
      const signature = r.bytes()
      return {
        t: 'proof',
        machineId,
        bootId,
        description,
        ...(exchange ? { exchange } : {}),
        signature,
      }
    }
    case KIND.welcome:
      return { t: 'welcome', suite: r.text(), heartbeatMs: r.uint(), localServers: readServers(r) }
    case KIND['local-servers']:
      return { t: 'local-servers', localServers: readServers(r) }
    case KIND.mcp: {
      const text = r.text()
      try {
        return { t: 'mcp', message: JSON.parse(text) as unknown }
      } catch {
        throw new Malformed('an MCP message is not JSON')
      }
    }
    case KIND.ping:
      return { t: 'ping' }
    case KIND.pong:
      return { t: 'pong' }
    case KIND.rotate:
      return { t: 'rotate', suite: r.text(), publicKey: r.bytes(), signature: r.bytes() }
    case KIND.rotated:
      return { t: 'rotated' }
    case KIND['rotation-refused']: {
      const reason = ROTATION_REFUSALS[r.uint()]
      if (reason === undefined) throw new Malformed('unknown rotation refusal')
      return { t: 'rotation-refused', reason }
    }
    default:
      return { t: 'forward', message: readForward(kind, r) }
  }
}

/**
 * The frame `bytes` hold and the version they are written in, or `null` when they hold no frame
 * of a version `PROTOCOL_VERSIONS` names.
 */
export function decodeFrame(bytes: Uint8Array): { version: number; frame: Frame } | null {
  try {
    const r = new Reader(bytes)
    const version = r.uint()
    if (!PROTOCOL_VERSIONS.includes(version)) return null
    const frame = readFrame(r.uint(), r)
    return r.done ? { version, frame } : null
  } catch (error) {
    if (error instanceof Malformed) return null
    throw error
  }
}

/**
 * The bytes of one forwarding message alone, for a link that carries them outside the machine's
 * socket, such as the notifications between Wica's processes.
 */
export function encodeForwardMessage(message: ForwardMessage): Uint8Array<ArrayBuffer> {
  const w = new Writer()
  writeForward(w, message)
  return w.done()
}

/** The forwarding message `bytes` hold, or `null`. */
export function decodeForwardMessage(bytes: Uint8Array): ForwardMessage | null {
  try {
    const r = new Reader(bytes)
    const message = readForward(r.uint(), r)
    return r.done ? message : null
  } catch (error) {
    if (error instanceof Malformed) return null
    throw error
  }
}
