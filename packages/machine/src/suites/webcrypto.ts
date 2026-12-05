// The suites built on WebCrypto. Ed25519, X25519, ML-DSA and ML-KEM are in the WebCrypto of Bun
// and Node; where a runtime lacks one, the suite answers `SuiteUnavailable`.

import { concat, pack, unpack } from '../protocol/bytes.ts'
import { fail, ok } from '../result.ts'
import { hybridSuite, MalformedKey, type SignatureAlgorithm } from './hybrid.ts'
import type { KeyExchange, Suite } from './port.ts'

type Algorithm = { readonly name: string }
type Bytes = Uint8Array<ArrayBuffer>

// The algorithms of WebCrypto's modern set, which TypeScript's DOM library does not type yet.
type ModernSubtle = {
  generateKey(algorithm: Algorithm, extractable: boolean, usages: string[]): Promise<CryptoKeyPair>
  exportKey(format: string, key: CryptoKey): Promise<ArrayBuffer>
  importKey(
    format: string,
    data: Bytes,
    algorithm: Algorithm,
    extractable: boolean,
    usages: string[],
  ): Promise<CryptoKey>
  sign(algorithm: Algorithm, key: CryptoKey, data: Bytes): Promise<ArrayBuffer>
  verify(algorithm: Algorithm, key: CryptoKey, signature: Bytes, data: Bytes): Promise<boolean>
  deriveBits(
    algorithm: Algorithm & { public: CryptoKey },
    key: CryptoKey,
    length: number,
  ): Promise<ArrayBuffer>
  encapsulateBits(
    algorithm: Algorithm,
    key: CryptoKey,
  ): Promise<{ sharedKey: ArrayBuffer; ciphertext: ArrayBuffer }>
  decapsulateBits(algorithm: Algorithm, key: CryptoKey, ciphertext: Bytes): Promise<ArrayBuffer>
}

const subtle = (): ModernSubtle => crypto.subtle as unknown as ModernSubtle
const bytes = (data: Uint8Array): Bytes => new Uint8Array(data)
const isUnsupported = (error: unknown) =>
  error instanceof Error && error.name === 'NotSupportedError'

/** A key that cannot be imported is malformed, unless the runtime lacks the algorithm. */
async function importKey(
  format: string,
  data: Uint8Array,
  algorithm: Algorithm,
  usages: string[],
): Promise<CryptoKey> {
  try {
    return await subtle().importKey(format, bytes(data), algorithm, false, usages)
  } catch (error) {
    if (isUnsupported(error)) throw error
    throw new MalformedKey(`not a ${algorithm.name} key`, { cause: error })
  }
}

/** A WebCrypto signature algorithm; `publicFormat` is how WebCrypto exports its public key raw. */
export function webSignature(name: string, publicFormat: 'raw' | 'raw-public'): SignatureAlgorithm {
  const algorithm = { name }
  return {
    name,
    async generate() {
      const pair = await subtle().generateKey(algorithm, true, ['sign', 'verify'])
      const [publicKey, privateKey] = await Promise.all([
        subtle().exportKey(publicFormat, pair.publicKey),
        subtle().exportKey('pkcs8', pair.privateKey),
      ])
      return { publicKey: new Uint8Array(publicKey), privateKey: new Uint8Array(privateKey) }
    },
    async sign(privateKey, message) {
      const key = await importKey('pkcs8', privateKey, algorithm, ['sign'])
      return new Uint8Array(await subtle().sign(algorithm, key, bytes(message)))
    },
    async verify(publicKey, message, signature) {
      const key = await importKey(publicFormat, publicKey, algorithm, ['verify'])
      try {
        return await subtle().verify(algorithm, key, bytes(signature), bytes(message))
      } catch (error) {
        if (isUnsupported(error)) throw error
        return false
      }
    },
  }
}

export const ed25519 = webSignature('Ed25519', 'raw')
export const mlDsa65 = webSignature('ML-DSA-65', 'raw-public')

/**
 * X25519 combined with ML-KEM-1024. The offer holds an X25519 public key and an ML-KEM
 * encapsulation key; the answer holds the other side's X25519 public key and the ML-KEM
 * ciphertext. The secret is both shared secrets joined, so it holds while either stands.
 */
export const x25519MlKem1024: KeyExchange = (() => {
  const id = 'x25519+ml-kem-1024'
  const x25519 = { name: 'X25519' }
  const mlKem = { name: 'ML-KEM-1024' }
  const unavailable = (cause: unknown) =>
    fail(
      cause instanceof MalformedKey
        ? ({ _tag: 'KeyMalformed', suite: id } as const)
        : ({ _tag: 'SuiteUnavailable', suite: id, cause } as const),
    )
  const x25519Secret = async (privateKey: CryptoKey, publicKey: Uint8Array) =>
    new Uint8Array(
      await subtle().deriveBits(
        { ...x25519, public: await importKey('raw', publicKey, x25519, []) },
        privateKey,
        256,
      ),
    )
  return {
    id,
    async offer() {
      try {
        const [x, k] = await Promise.all([
          subtle().generateKey(x25519, true, ['deriveBits']),
          subtle().generateKey(mlKem, true, ['encapsulateBits', 'decapsulateBits']),
        ])
        const [xPublic, kPublic] = await Promise.all([
          subtle().exportKey('raw', x.publicKey),
          subtle().exportKey('raw-public', k.publicKey),
        ])
        return ok({
          offer: pack(new Uint8Array(xPublic), new Uint8Array(kPublic)),
          async accept(answer: Uint8Array) {
            const parts = unpack(answer, 2)
            if (parts === null) return fail({ _tag: 'KeyMalformed', suite: id } as const)
            try {
              const [xShared, kShared] = await Promise.all([
                x25519Secret(x.privateKey, parts[0] as Uint8Array),
                subtle()
                  .decapsulateBits(mlKem, k.privateKey, parts[1] as Bytes)
                  .then((b) => new Uint8Array(b)),
              ])
              return ok(concat(xShared, kShared))
            } catch (cause) {
              return unavailable(cause)
            }
          },
        })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async answer(offer) {
      const parts = unpack(offer, 2)
      if (parts === null) return fail({ _tag: 'KeyMalformed', suite: id })
      try {
        const x = await subtle().generateKey(x25519, true, ['deriveBits'])
        const kPublic = await importKey('raw-public', parts[1] as Uint8Array, mlKem, [
          'encapsulateBits',
        ])
        const [xPublic, xShared, encapsulated] = await Promise.all([
          subtle().exportKey('raw', x.publicKey),
          x25519Secret(x.privateKey, parts[0] as Uint8Array),
          subtle().encapsulateBits(mlKem, kPublic),
        ])
        return ok({
          answer: pack(new Uint8Array(xPublic), new Uint8Array(encapsulated.ciphertext)),
          secret: concat(xShared, new Uint8Array(encapsulated.sharedKey)),
        })
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
})()

/** The default suite: Ed25519 with ML-DSA-65 to sign, X25519 with ML-KEM-1024 to exchange keys. */
export const defaultSuite: Suite = hybridSuite(
  'ed25519+ml-dsa-65/x25519+ml-kem-1024',
  ed25519,
  mlDsa65,
  x25519MlKem1024,
)
