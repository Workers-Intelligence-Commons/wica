// AES-256-GCM through WebCrypto, which Workers, Node and Bun all have. Each secret is encrypted with
// its own data key; the master key adapters encrypt the data keys.

const encoder = new TextEncoder()
const decoder = new TextDecoder()

export const KEY_BYTES = 32
const NONCE_BYTES = 12

export const toBase64 = (bytes: Uint8Array): string => {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text)
}

/** Reads base64 or base64url, with or without padding. */
export const fromBase64 = (text: string): Uint8Array<ArrayBuffer> => {
  const standard = text.trim().replaceAll('-', '+').replaceAll('_', '/')
  const padded = standard + '='.repeat((4 - (standard.length % 4)) % 4)
  return Uint8Array.from(atob(padded), (c) => c.charCodeAt(0))
}

export const toBase64Url = (bytes: Uint8Array): string =>
  toBase64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')

export const randomKey = (): Uint8Array<ArrayBuffer> =>
  crypto.getRandomValues(new Uint8Array(KEY_BYTES))

export const aesKey = (raw: Uint8Array<ArrayBuffer>): Promise<CryptoKey> => {
  if (raw.length !== KEY_BYTES) throw new RangeError(`An AES-256 key has ${KEY_BYTES} bytes.`)
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

/** A short, stable name for a raw key that does not reveal it. */
export async function keyFingerprint(raw: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', raw))
  return toBase64Url(digest.slice(0, 12))
}

/**
 * Encrypts `plaintext` under `key`. `context` is authenticated but not stored: opening needs the
 * same context, so a ciphertext moved to another place fails to open.
 */
export async function seal(
  key: CryptoKey,
  plaintext: Uint8Array<ArrayBuffer>,
  context: string,
): Promise<{ nonce: string; ciphertext: string }> {
  const nonce = crypto.getRandomValues(new Uint8Array(NONCE_BYTES))
  const sealed = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce, additionalData: encoder.encode(context) },
    key,
    plaintext,
  )
  return { nonce: toBase64Url(nonce), ciphertext: toBase64Url(new Uint8Array(sealed)) }
}

/** Opens what `seal` encrypted. It rejects when the key, the context or the bytes differ. */
export async function open(
  key: CryptoKey,
  sealed: { nonce: string; ciphertext: string },
  context: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: fromBase64(sealed.nonce), additionalData: encoder.encode(context) },
    key,
    fromBase64(sealed.ciphertext),
  )
  return new Uint8Array(plain)
}

export const encodeText = (text: string): Uint8Array<ArrayBuffer> => encoder.encode(text)
export const decodeText = (bytes: Uint8Array): string => decoder.decode(bytes)
