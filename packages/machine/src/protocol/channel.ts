// What the two sides sign and how they seal the session. The machine signs a transcript of the
// handshake, which binds Wica's challenge and the key exchange to the machine's key; both sides
// then derive one AES-GCM key per direction from the exchanged secret and that transcript.

import { fromBase64Url, fromUtf8, toBase64Url, utf8 } from './bytes.ts'
import type { MachineDescription } from './frames.ts'

type Bytes = Uint8Array<ArrayBuffer>

/** The bytes a machine signs to answer a challenge. */
export function connectTranscript(parts: {
  readonly nonce: string
  readonly suite: string
  readonly offer: string | null
  readonly machineId: string
  readonly bootId: string
  readonly description: MachineDescription
  readonly answer: string | null
}): Bytes {
  return utf8(
    `wica-machine-connect-v1\n${JSON.stringify([
      parts.nonce,
      parts.suite,
      parts.offer,
      parts.machineId,
      parts.bootId,
      parts.description,
      parts.answer,
    ])}`,
  )
}

/** The bytes a machine signs with its current key to move to a new one. */
export const rotationMessage = (machineId: string, suite: string, publicKey: string): Bytes =>
  utf8(`wica-machine-rotate-v1\n${JSON.stringify([machineId, suite, publicKey])}`)

/** The bytes a machine signs with its new key when it asks to pair, to prove it holds the key. */
export const pairingMessage = (suite: string, publicKey: string, name: string): Bytes =>
  utf8(`wica-machine-pair-v1\n${JSON.stringify([suite, publicKey, name])}`)

/** Turns frames into the text sent on the socket and back. Frames must pass in order. */
export interface Channel {
  seal(text: string): Promise<string>
  /** `null` when the text was not sealed by the other side in this order. */
  open(text: string): Promise<string | null>
}

/** The channel when no key was exchanged: the WebSocket's TLS alone protects it. */
export const plainChannel: Channel = {
  seal: async (text) => text,
  open: async (text) => text,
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
    async seal(text) {
      const iv = nonce(sent++)
      const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, sending, utf8(text))
      return toBase64Url(new Uint8Array(data))
    },
    async open(text) {
      const data = fromBase64Url(text)
      if (data === null) return null
      try {
        const iv = nonce(received)
        const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, receiving, data)
        received++
        return fromUtf8(new Uint8Array(plain))
      } catch {
        return null
      }
    },
  }
}
