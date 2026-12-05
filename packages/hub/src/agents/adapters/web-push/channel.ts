import { importJWK, SignJWT } from 'jose'
import { fail, ok } from '../../../result.ts'
import type { ChannelTarget, NotificationChannel, Urgency } from '../../port.ts'

type PushTarget = Extract<ChannelTarget, { channel: 'web-push' }>

/** The hub's VAPID key pair (RFC 8292), as base64url: the raw public point and the private scalar. */
export type VapidKeys = {
  readonly publicKey: string
  readonly privateKey: string
  /** A `mailto:` or `https:` address the push services may contact. */
  readonly subject: string
}

const URGENCY: Record<Urgency, string> = { low: 'low', normal: 'normal', high: 'high' }

export const fromBase64Url = (value: string): Uint8Array<ArrayBuffer> => {
  const base64 = value.replace(/-/gu, '+').replace(/_/gu, '/')
  const binary = atob(base64 + '='.repeat((4 - (base64.length % 4)) % 4))
  return Uint8Array.from(binary, (c) => c.charCodeAt(0))
}

export const toBase64Url = (bytes: Uint8Array): string =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/u, '')

const concat = (...parts: Uint8Array[]): Uint8Array<ArrayBuffer> => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let offset = 0
  for (const part of parts) {
    out.set(part, offset)
    offset += part.length
  }
  return out
}

const utf8 = (value: string) => new TextEncoder().encode(value)

async function hkdf(
  salt: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  bytes: number,
): Promise<Uint8Array<ArrayBuffer>> {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'HKDF', hash: 'SHA-256', salt, info },
    key,
    bytes * 8,
  )
  return new Uint8Array(bits)
}

/** Encrypts `payload` for a push subscription, as one `aes128gcm` record (RFC 8188 and 8291). */
export async function encryptPayload(
  payload: Uint8Array,
  keys: { readonly p256dh: string; readonly auth: string },
): Promise<Uint8Array<ArrayBuffer>> {
  const receiver = fromBase64Url(keys.p256dh)
  const auth = fromBase64Url(keys.auth)
  const receiverKey = await crypto.subtle.importKey(
    'raw',
    receiver,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const local = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair
  const localPublic = new Uint8Array(await crypto.subtle.exportKey('raw', local.publicKey))
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'ECDH', public: receiverKey }, local.privateKey, 256),
  )
  const ikm = await hkdf(auth, shared, concat(utf8('WebPush: info\0'), receiver, localPublic), 32)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const cek = await hkdf(salt, ikm, utf8('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await hkdf(salt, ikm, utf8('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt'])
  // One record, closed by the delimiter 2 that marks the last record.
  const plain = concat(payload, new Uint8Array([2]))
  const cipher = new Uint8Array(
    await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, plain),
  )
  const header = new Uint8Array(21)
  header.set(salt, 0)
  new DataView(header.buffer).setUint32(16, 4096)
  header[20] = localPublic.length
  return concat(header, localPublic, cipher)
}

/** The `Authorization` header of a push request to `endpoint`, signed with the hub's VAPID key. */
export async function vapidAuthorization(
  endpoint: string,
  vapid: VapidKeys,
  now: Date,
): Promise<string> {
  const point = fromBase64Url(vapid.publicKey)
  const key = await importJWK(
    {
      kty: 'EC',
      crv: 'P-256',
      x: toBase64Url(point.slice(1, 33)),
      y: toBase64Url(point.slice(33, 65)),
      d: vapid.privateKey,
    },
    'ES256',
  )
  const jwt = await new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', typ: 'JWT' })
    .setAudience(new URL(endpoint).origin)
    .setSubject(vapid.subject)
    .setExpirationTime(Math.floor(now.getTime() / 1000) + 12 * 3600)
    .sign(key)
  return `vapid t=${jwt}, k=${vapid.publicKey}`
}

/**
 * Notifications through Web Push: the notification, as JSON, encrypted for the browser's
 * subscription and sent to its push service with the hub's VAPID signature.
 */
export function webPushChannel(options: {
  readonly vapid: VapidKeys
  readonly now: () => Date
  readonly fetch?: typeof fetch
  /** How long the push service keeps a notification for a browser that is offline. */
  readonly ttlSeconds?: number
}): NotificationChannel<PushTarget> {
  const send = options.fetch ?? fetch
  return {
    channel: 'web-push',
    async send(target, notification) {
      try {
        const body = await encryptPayload(
          utf8(
            JSON.stringify({
              title: notification.title,
              text: notification.text,
              agentId: notification.agentId,
              urgency: notification.urgency,
            }),
          ),
          target.keys,
        )
        const response = await send(target.endpoint, {
          method: 'POST',
          body,
          headers: {
            Authorization: await vapidAuthorization(target.endpoint, options.vapid, options.now()),
            'Content-Encoding': 'aes128gcm',
            'Content-Type': 'application/octet-stream',
            TTL: String(options.ttlSeconds ?? 86_400),
            Urgency: URGENCY[notification.urgency],
          },
        })
        if (response.ok) return ok(undefined)
        if (response.status === 404 || response.status === 410) {
          return fail({ _tag: 'TargetGone', channel: 'web-push' })
        }
        return fail({ _tag: 'ChannelUnavailable', channel: 'web-push', cause: response.status })
      } catch (cause) {
        return fail({ _tag: 'ChannelUnavailable', channel: 'web-push', cause })
      }
    },
  }
}
