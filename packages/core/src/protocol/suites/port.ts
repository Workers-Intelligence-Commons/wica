import type { Result } from '../../result.ts'

/**
 * The failures of a suite. `SuiteUnavailable` means the runtime lacks one of the suite's
 * algorithms, so nothing was created or checked; `KeyMalformed` means a key given to the suite is
 * not one of its keys.
 */
export type SuiteFailure =
  | { readonly _tag: 'SuiteUnavailable'; readonly suite: string; readonly cause: unknown }
  | { readonly _tag: 'KeyMalformed'; readonly suite: string }

/** A key pair of one suite, as bytes the suite alone reads. */
export type KeyPair = { readonly publicKey: Uint8Array; readonly privateKey: Uint8Array }

/** The first half of a key exchange: what to send, and how to finish once the answer comes. */
export type ExchangeOffer = {
  readonly offer: Uint8Array
  /** The shared secret, from the other side's answer. */
  accept(answer: Uint8Array): Promise<Result<Uint8Array<ArrayBuffer>, SuiteFailure>>
}

/** A key exchange: one side offers, the other answers, and both end with the same secret. */
export interface KeyExchange {
  readonly id: string
  offer(): Promise<Result<ExchangeOffer, SuiteFailure>>
  answer(
    offer: Uint8Array,
  ): Promise<
    Result<{ readonly answer: Uint8Array; readonly secret: Uint8Array<ArrayBuffer> }, SuiteFailure>
  >
}

/**
 * A named group of algorithms: a hybrid signature, which holds while either of its two algorithms
 * stands, and a hybrid key exchange. Each key records the suite that created it, so a server can move
 * to another suite without a change to the code.
 */
export interface Suite {
  readonly id: string
  generate(): Promise<Result<KeyPair, SuiteFailure>>
  sign(privateKey: Uint8Array, message: Uint8Array): Promise<Result<Uint8Array, SuiteFailure>>
  /** `true` only when both signatures hold; a malformed signature is `false`, not a failure. */
  verify(
    publicKey: Uint8Array,
    message: Uint8Array,
    signature: Uint8Array,
  ): Promise<Result<boolean, SuiteFailure>>
  readonly exchange: KeyExchange
}
