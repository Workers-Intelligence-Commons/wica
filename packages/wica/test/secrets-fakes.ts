import type { Keychain } from '../src/secrets/adapters/keychain/master-key.ts'

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0))

const json = (status: number, body: object) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/x-amz-json-1.1' },
  })

/**
 * A fake of the AWS KMS JSON API, for Encrypt and Decrypt only. It keeps one AES key per key id
 * and refuses a ciphertext it did not produce, as KMS does. It does not check request signatures:
 * signing is the job of the `fetch` the composition root gives.
 */
export function fakeAwsKms(options: { down?: () => boolean } = {}): typeof fetch {
  const keys = new Map<string, Promise<CryptoKey>>()
  const keyFor = (id: string) => {
    let key = keys.get(id)
    if (key === undefined) {
      key = crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ])
      keys.set(id, key)
    }
    return key
  }
  const handle = async (input: RequestInfo | URL, init?: RequestInit) => {
    if (options.down?.()) throw new TypeError('fetch failed')
    const request = new Request(input, init)
    const target = request.headers.get('x-amz-target')
    const body = (await request.json()) as Record<string, string>
    const keyId = body.KeyId ?? ''
    if (target === 'TrentService.Encrypt') {
      const iv = crypto.getRandomValues(new Uint8Array(12))
      const plain = fromBase64(body.Plaintext ?? '')
      const sealed = new Uint8Array(
        await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await keyFor(keyId), plain),
      )
      const blob = new Uint8Array([...iv, ...sealed])
      return json(200, { CiphertextBlob: toBase64(blob), KeyId: `arn:${keyId}` })
    }
    if (target === 'TrentService.Decrypt') {
      try {
        const blob = fromBase64(body.CiphertextBlob ?? '')
        const plain = new Uint8Array(
          await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: blob.slice(0, 12) },
            await keyFor(keyId),
            blob.slice(12),
          ),
        )
        return json(200, { Plaintext: toBase64(plain), KeyId: `arn:${keyId}` })
      } catch {
        return json(400, { __type: 'InvalidCiphertextException', message: '' })
      }
    }
    return json(400, { __type: 'UnknownOperationException', message: String(target) })
  }
  return handle as typeof fetch
}

/** A keychain in memory, in the shape of `Bun.secrets`. */
export function memoryKeychain(): Keychain & { readonly entries: Map<string, string> } {
  const entries = new Map<string, string>()
  return {
    entries,
    async get({ service, name }) {
      return entries.get(`${service}/${name}`) ?? null
    },
    async set({ service, name, value }) {
      entries.set(`${service}/${name}`, value)
    },
  }
}
