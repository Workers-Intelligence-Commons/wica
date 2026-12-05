import { toBase64Url } from '../../src/agents/adapters/web-push/channel.ts'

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
