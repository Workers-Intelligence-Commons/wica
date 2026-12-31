// A device that keeps passkeys, in memory: what a browser would answer for a person who agrees.

import {
  createHash,
  createSign,
  generateKeyPairSync,
  type KeyObject,
  randomBytes,
} from 'node:crypto'

const sha256 = (data: Uint8Array | string) => createHash('sha256').update(data).digest()
const base64url = (data: Uint8Array) => Buffer.from(data).toString('base64url')

const head = (major: number, n: number) =>
  n < 24
    ? Buffer.from([(major << 5) | n])
    : n < 256
      ? Buffer.from([(major << 5) | 24, n])
      : Buffer.from([(major << 5) | 25, n >> 8, n & 255])

/** The few shapes of CBOR a new passkey is told in. */
function cbor(value: unknown): Buffer {
  if (typeof value === 'number') return value < 0 ? head(1, -1 - value) : head(0, value)
  if (typeof value === 'string') return Buffer.concat([head(3, value.length), Buffer.from(value)])
  if (value instanceof Uint8Array) return Buffer.concat([head(2, value.length), value])
  if (value instanceof Map)
    return Buffer.concat([
      head(5, value.size),
      ...[...value].flatMap(([key, it]) => [cbor(key), cbor(it)]),
    ])
  throw new Error('no such shape')
}

type Asked = {
  readonly challenge: string
  readonly rp?: { readonly id: string }
  readonly rpId?: string
  readonly user?: { readonly id: string }
}

export class SoftDevice {
  readonly #keys = new Map<
    string,
    { key: KeyObject; rpId: string; user: string; counter: number }
  >()

  readonly origin: string

  constructor(origin: string) {
    this.origin = origin
  }

  get ids() {
    return [...this.#keys.keys()]
  }

  #clientData(type: string, challenge: string, origin = this.origin) {
    return Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }))
  }

  /** Makes a passkey, as `navigator.credentials.create` answers it. */
  create(options: unknown, checks = true) {
    const { challenge, rp, user } = options as Asked
    const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
    const id = randomBytes(32)
    const rpId = rp?.id ?? ''
    const { x = '', y = '' } = publicKey.export({ format: 'jwk' })
    const cose = cbor(
      new Map<number, number | Buffer>([
        [1, 2],
        [3, -7],
        [-1, 1],
        [-2, Buffer.from(x, 'base64url')],
        [-3, Buffer.from(y, 'base64url')],
      ]),
    )
    const length = Buffer.from([0, id.length])
    // Someone is there, was checked, and a new key follows.
    const authData = Buffer.concat([
      sha256(rpId),
      Buffer.from([checks ? 0x45 : 0x41, 0, 0, 0, 0]),
      Buffer.alloc(16),
      length,
      id,
      cose,
    ])
    this.#keys.set(base64url(id), { key: privateKey, rpId, user: user?.id ?? '', counter: 0 })
    return {
      id: base64url(id),
      rawId: base64url(id),
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: base64url(this.#clientData('webauthn.create', challenge)),
        attestationObject: base64url(
          cbor(
            new Map<string, unknown>([
              ['fmt', 'none'],
              ['attStmt', new Map()],
              ['authData', authData],
            ]),
          ),
        ),
        transports: ['internal'],
      },
    }
  }

  /** Signs with a passkey it keeps, as `navigator.credentials.get` answers it. */
  get(
    options: unknown,
    change: {
      origin?: string
      id?: string
      counter?: number
      /** Whether it checks who holds it. */
      checks?: boolean
    } = {},
  ) {
    const { challenge, rpId = '' } = options as Asked
    const id = change.id ?? this.ids[0] ?? ''
    const kept = this.#keys.get(id)
    if (kept === undefined) throw new Error('no such passkey')
    kept.counter = change.counter ?? kept.counter + 1
    const counter = Buffer.alloc(4)
    counter.writeUInt32BE(kept.counter)
    const authenticatorData = Buffer.concat([
      sha256(rpId),
      Buffer.from([change.checks === false ? 0x01 : 0x05]),
      counter,
    ])
    const clientData = this.#clientData('webauthn.get', challenge, change.origin)
    const signature = createSign('SHA256')
      .update(Buffer.concat([authenticatorData, sha256(clientData)]))
      .sign(kept.key)
    return {
      id,
      rawId: id,
      type: 'public-key',
      clientExtensionResults: {},
      response: {
        clientDataJSON: base64url(clientData),
        authenticatorData: base64url(authenticatorData),
        signature: base64url(signature),
        userHandle: kept.user,
      },
    }
  }
}
