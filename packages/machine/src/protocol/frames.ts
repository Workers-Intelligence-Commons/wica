// The frames the hub and a machine exchange over the WebSocket the machine opens. The hub defines
// this transport because no MCP transport lets a server open the connection to its client: the
// machine is the MCP server, and MCP messages travel inside `mcp` frames.

/** What a machine says about itself: its system, its architecture and its available programs. */
export type MachineDescription = {
  readonly os: string
  readonly arch: string
  readonly release: string
  readonly hostname: string
  readonly programs: readonly string[]
}

/** A Local server as the hub holds it: an MCP server started by a command on the machine. */
export type LocalServerConfig = {
  readonly name: string
  readonly command: string
  readonly args: readonly string[]
}

export const PROTOCOL_VERSION = 1

/**
 * Why the hub closed the connection. The hub closes with code `REFUSAL_CODE` and the reason as
 * the close reason, because a refusal may come once the machine already expects sealed frames.
 */
export const REFUSAL_CODE = 4001

export type RefusalReason =
  | 'unknown-machine'
  | 'bad-signature'
  | 'suite-unavailable'
  | 'version'
  | 'malformed'

/** Why the hub kept the machine's current key; in every case the hub changed nothing. */
export type RotationRefusal =
  | 'bad-signature'
  | 'suite-unavailable'
  | 'key-changed'
  | 'storage-unavailable'

/** Sent in the clear, before the channel is sealed. */
export type HandshakeFrame =
  | {
      readonly t: 'challenge'
      readonly v: number
      readonly nonce: string
      /** The suite the hub wants keys in; a machine whose key has another suite rotates. */
      readonly suite: string
      /** Absent when the hub's runtime offers no hybrid key exchange. */
      readonly exchange?: { readonly id: string; readonly offer: string }
    }
  | {
      readonly t: 'proof'
      readonly machineId: string
      /** Changes at each start of the machine, which tells the hub its processes are gone. */
      readonly bootId: string
      readonly description: MachineDescription
      readonly exchange?: { readonly answer: string }
      readonly signature: string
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
      readonly publicKey: string
      readonly signature: string
    }
  | { readonly t: 'rotated' }
  | { readonly t: 'rotation-refused'; readonly reason: RotationRefusal }

export type Frame = HandshakeFrame | SessionFrame

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isString = (value: unknown): value is string => typeof value === 'string'
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(isString)

function isDescription(value: unknown): value is MachineDescription {
  return (
    isObject(value) &&
    isString(value.os) &&
    isString(value.arch) &&
    isString(value.release) &&
    isString(value.hostname) &&
    isStrings(value.programs)
  )
}

export function isLocalServers(value: unknown): value is LocalServerConfig[] {
  return (
    Array.isArray(value) &&
    value.every((s) => isObject(s) && isString(s.name) && isString(s.command) && isStrings(s.args))
  )
}

/** The frame `value` holds, or `null` when it is not a frame of this protocol. */
export function parseFrame(value: unknown): Frame | null {
  if (!isObject(value)) return null
  const v = value
  switch (v.t) {
    case 'challenge': {
      const ex = v.exchange
      const exchangeOk = ex === undefined || (isObject(ex) && isString(ex.id) && isString(ex.offer))
      return typeof v.v === 'number' && isString(v.nonce) && isString(v.suite) && exchangeOk
        ? (v as Frame)
        : null
    }
    case 'proof': {
      const ex = v.exchange
      const exchangeOk = ex === undefined || (isObject(ex) && isString(ex.answer))
      return isString(v.machineId) &&
        isString(v.bootId) &&
        isDescription(v.description) &&
        isString(v.signature) &&
        exchangeOk
        ? (v as Frame)
        : null
    }
    case 'welcome':
      return isString(v.suite) &&
        typeof v.heartbeatMs === 'number' &&
        isLocalServers(v.localServers)
        ? (v as Frame)
        : null
    case 'local-servers':
      return isLocalServers(v.localServers) ? (v as Frame) : null
    case 'mcp':
      return 'message' in v ? (v as Frame) : null
    case 'ping':
    case 'pong':
    case 'rotated':
      return v as Frame
    case 'rotate':
      return isString(v.suite) && isString(v.publicKey) && isString(v.signature)
        ? (v as Frame)
        : null
    case 'rotation-refused':
      return isString(v.reason) ? (v as Frame) : null
    default:
      return null
  }
}
