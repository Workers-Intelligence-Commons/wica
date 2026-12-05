import type { Result } from '../result.ts'

/**
 * `KeyStoreUnavailable`: the store could not be reached, and nothing changed.
 * `KeyExposed`: the stored key can be read by someone other than the person, so it is not used.
 */
export type KeyStoreFailure =
  | { readonly _tag: 'KeyStoreUnavailable'; readonly cause: unknown }
  | { readonly _tag: 'KeyExposed'; readonly path: string }

/** Where the machine keeps its private keys, each under an identifier. */
export interface KeyStore {
  /** Recorded in state.json, so the machine finds the key again. */
  readonly kind: 'keychain' | 'file'
  /** Stores the key under `id`, replacing any key already there. */
  put(id: string, privateKey: Uint8Array): Promise<Result<void, KeyStoreFailure>>
  /** The key under `id`, or `null` when there is none. */
  get(id: string): Promise<Result<Uint8Array | null, KeyStoreFailure>>
  /** Removes the key under `id`; removing a missing key succeeds. */
  remove(id: string): Promise<Result<void, KeyStoreFailure>>
}
