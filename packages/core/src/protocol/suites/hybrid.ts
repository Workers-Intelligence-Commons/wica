// A hybrid signature joins two algorithms: a key holds one key of each, and a signature holds one
// signature of each, so that the signature holds while either algorithm stands.

import { pack, unpack } from '../protocol/bytes.ts'
import { fail, ok } from '../result.ts'
import type { KeyExchange, Suite, SuiteFailure } from './port.ts'

/** One signature algorithm, on encoded keys. It throws when the runtime lacks it. */
export type SignatureAlgorithm = {
  readonly name: string
  generate(): Promise<{ publicKey: Uint8Array; privateKey: Uint8Array }>
  sign(privateKey: Uint8Array, message: Uint8Array): Promise<Uint8Array>
  /** Throws on a key it cannot read; returns `false` on a signature that does not hold. */
  verify(publicKey: Uint8Array, message: Uint8Array, signature: Uint8Array): Promise<boolean>
}

/** Thrown by an algorithm given a key it cannot read, as opposed to a runtime that lacks it. */
export class MalformedKey extends Error {
  override name = 'MalformedKey'
}

export function hybridSuite(
  id: string,
  classical: SignatureAlgorithm,
  postQuantum: SignatureAlgorithm,
  exchange: KeyExchange,
): Suite {
  const unavailable = (cause: unknown) =>
    fail<SuiteFailure>(
      cause instanceof MalformedKey
        ? { _tag: 'KeyMalformed', suite: id }
        : { _tag: 'SuiteUnavailable', suite: id, cause },
    )
  return {
    id,
    exchange,
    async generate() {
      try {
        const [a, b] = await Promise.all([classical.generate(), postQuantum.generate()])
        return ok({
          publicKey: pack(a.publicKey, b.publicKey),
          privateKey: pack(a.privateKey, b.privateKey),
        })
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async sign(privateKey, message) {
      const keys = unpack(privateKey, 2)
      if (keys === null) return fail({ _tag: 'KeyMalformed', suite: id })
      try {
        const [a, b] = await Promise.all([
          classical.sign(keys[0] as Uint8Array, message),
          postQuantum.sign(keys[1] as Uint8Array, message),
        ])
        return ok(pack(a, b))
      } catch (cause) {
        return unavailable(cause)
      }
    },
    async verify(publicKey, message, signature) {
      const keys = unpack(publicKey, 2)
      if (keys === null) return fail({ _tag: 'KeyMalformed', suite: id })
      const signatures = unpack(signature, 2)
      if (signatures === null) return ok(false)
      try {
        const [a, b] = await Promise.all([
          classical.verify(keys[0] as Uint8Array, message, signatures[0] as Uint8Array),
          postQuantum.verify(keys[1] as Uint8Array, message, signatures[1] as Uint8Array),
        ])
        return ok(a && b)
      } catch (cause) {
        return unavailable(cause)
      }
    },
  }
}
