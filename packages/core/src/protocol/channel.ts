// What the two sides sign and how they seal the session. The machine signs a transcript of the
// handshake, which binds Wica's challenge and the key exchange to the machine's key; both sides
// then derive one AES-GCM key per direction from the exchanged secret and that transcript.

import { toBase64Url, utf8 } from './bytes.ts'
import type { MachineDescription } from './frames.ts'

type Bytes = Uint8Array<ArrayBuffer>

const text = (bytes: Uint8Array | null) => (bytes === null ? null : toBase64Url(bytes))

/**
 * The bytes a machine signs to answer a challenge. They hold the protocol version Wica chose, so
 * that nobody between the two can make them agree on an older one (ADR 0046).
 */
export function connectTranscript(parts: {
  readonly version: number
  readonly nonce: Uint8Array
  readonly suite: string
  readonly offer: Uint8Array | null
  readonly machineId: string
  readonly bootId: string
  readonly description: MachineDescription
  readonly answer: Uint8Array | null
}): Bytes {
  return utf8(
    `wica-machine-connect-v2\n${JSON.stringify([
      parts.version,
      text(parts.nonce),
      parts.suite,
      text(parts.offer),
      parts.machineId,
      parts.bootId,
      parts.description,
      text(parts.answer),
    ])}`,
  )
}

/** The bytes a machine signs with its current key to move to a new one. */
export const rotationMessage = (machineId: string, suite: string, publicKey: Uint8Array): Bytes =>
  utf8(`wica-machine-rotate-v1\n${JSON.stringify([machineId, suite, toBase64Url(publicKey)])}`)

/** The bytes a machine signs with its new key when it asks to pair, to prove it holds the key. */
export const pairingMessage = (suite: string, publicKey: string, name: string): Bytes =>
  utf8(`wica-machine-pair-v1\n${JSON.stringify([suite, publicKey, name])}`)

/** Turns frames' bytes into the bytes sent on the socket and back. Frames must pass in order. */
export interface Channel {
  seal(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>
  /** `null` when the bytes were not sealed by the other side in this order. */
  open(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null>
}

/** The channel when no key was exchanged: the WebSocket's TLS alone protects it. */
export const plainChannel: Channel = {
  seal: async (bytes) => bytes,
  open: async (bytes) => bytes,
}

const nonce = (counter: number) => {
  const bytes = new Uint8Array(12)
  new DataView(bytes.buffer).setBigUint64(4, BigInt(counter))
  return bytes
}

async function directionKey(secret: Bytes, salt: Bytes, info: string): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt, info: utf8(info) },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

/**
 * A channel sealed with AES-256-GCM, one key per direction, derived from `secret` and
 * `transcript`. Each frame's nonce is its position in its direction, so a frame replayed,
 * dropped or reordered fails to open.
 */
export async function sealedChannel(
  secret: Bytes,
  transcript: Bytes,
  side: 'server' | 'machine',
): Promise<Channel> {
  const salt = new Uint8Array(await crypto.subtle.digest('SHA-256', transcript))
  const [toMachine, toServer] = await Promise.all([
    directionKey(secret, salt, 'wica-channel-v2 server to machine'),
    directionKey(secret, salt, 'wica-channel-v2 machine to server'),
  ])
  const [sending, receiving] = side === 'server' ? [toMachine, toServer] : [toServer, toMachine]
  let sent = 0
  let received = 0
  return {
    async seal(bytes) {
      const iv = nonce(sent++)
      return new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, sending, bytes))
    },
    async open(bytes) {
      try {
        const iv = nonce(received)
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, receiving, bytes)
        received++
        return new Uint8Array(plain)
      } catch {
        return null
      }
    },
  }
}
