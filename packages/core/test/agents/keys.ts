import { fromBase64Url, toBase64Url } from '../../src/agents/adapters/web-push/channel.ts'

/** A fresh P-256 key pair as Web Push carries it: the raw public point and the private scalar. */
export async function p256(): Promise<{
  publicKey: string
  privateKey: string
  pair: CryptoKeyPair
}> {
  const pair = (await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, [
    'deriveBits',
  ])) as CryptoKeyPair
  const raw = new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))
  const jwk = await crypto.subtle.exportKey('jwk', pair.privateKey)
  return { publicKey: toBase64Url(raw), privateKey: jwk.d ?? '', pair }
}

/** What a browser's push subscription holds: its key pair and its authentication secret. */
export async function subscription() {
  const keys = await p256()
  const auth = toBase64Url(crypto.getRandomValues(new Uint8Array(16)))
  return { keys, p256dh: keys.publicKey, auth }
}

const derive = async (
  s: Uint8Array<ArrayBuffer>,
  ikm: Uint8Array<ArrayBuffer>,
  info: Uint8Array<ArrayBuffer>,
  n: number,
) =>
  new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'HKDF', hash: 'SHA-256', salt: s, info },
      await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']),
      n * 8,
    ),
  )

const text = (v: string) => new TextEncoder().encode(v)

/** What a browser with this subscription reads in the body of a push message (RFC 8291). */
export async function decrypted(
  body: Uint8Array<ArrayBuffer>,
  browser: Awaited<ReturnType<typeof subscription>>,
): Promise<string> {
  const salt = body.slice(0, 16)
  const keyLength = body[20] ?? 0
  const sender = body.slice(21, 21 + keyLength)
  const cipher = body.slice(21 + keyLength)
  const senderKey = await crypto.subtle.importKey(
    'raw',
    sender,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  const shared = new Uint8Array(
    await crypto.subtle.deriveBits(
      { name: 'ECDH', public: senderKey },
      browser.keys.pair.privateKey,
      256,
    ),
  )
  const receiver = fromBase64Url(browser.p256dh)
  const info = new Uint8Array([...text('WebPush: info\0'), ...receiver, ...sender])
  const ikm = await derive(fromBase64Url(browser.auth), shared, info, 32)
  const cek = await derive(salt, ikm, text('Content-Encoding: aes128gcm\0'), 16)
  const nonce = await derive(salt, ikm, text('Content-Encoding: nonce\0'), 12)
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['decrypt'])
  const plain = new Uint8Array(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: nonce }, key, cipher),
  )
  // The byte that ends the last record, after which nothing is read.
  if (plain.at(-1) !== 2) throw new Error('the message does not end where it says')
  return new TextDecoder().decode(plain.slice(0, -1))
}
