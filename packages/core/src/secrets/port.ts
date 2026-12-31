export { withoutEcho } from './echo.ts'

import { placed } from '../authz/port.ts'
import { type Owner, ownVisibility } from '../orgs/port.ts'
import type { Result } from '../result.ts'

export { HIDDEN, Known } from './known.ts'
export { declaredHidden } from './declared.ts'

import type { Known } from './known.ts'

/** Who a secret belongs to ([ADR 0004](../../../../docs/adr/0004-ownership-and-visibility.md)). */
export type { Owner }

/** A secret is named within its owner, for example `model:anthropic` or `connector:<id>`. */
export type SecretRef = { readonly owner: Owner; readonly name: string }

/**
 * A secret as the authorization sees it: a person's is theirs alone, an organization's is its
 * members' (ADR 0013), the instance's is everyone's to use.
 */
export const secretResource = (ref: SecretRef): ReturnType<typeof placed> =>
  placed('secret', ref.name, { owner: ref.owner, visibility: ownVisibility(ref.owner) })

export type KeyMaterial = {
  readonly kind: 'key'
  readonly key: string
  /** Values a provider needs besides the key, such as the account a Cloudflare key belongs to. */
  readonly env?: Readonly<Record<string, string>>
}

export type OAuthMaterial = {
  readonly kind: 'oauth'
  readonly accessToken: string
  readonly refreshToken: string | null
  /** When the access token stops working, or `null` when the provider did not say. */
  readonly expiresAt: Date | null
  /** What else the sign-in gave and the provider needs at each call, such as an account's address. */
  readonly extra?: Readonly<Record<string, unknown>>
}

/** What a secret holds: an API key or a static token, or a set of OAuth tokens. */
export type SecretMaterial = KeyMaterial | OAuthMaterial

/** What anyone may learn about a secret: everything but its value. */
export type SecretInfo = {
  readonly owner: Owner
  readonly name: string
  readonly kind: SecretMaterial['kind']
  readonly createdAt: Date
  readonly updatedAt: Date
}

/**
 * Calls the provider to exchange the refresh token of `current` for new tokens. It throws
 * `RefreshRefused` when the provider refuses the refresh token, and anything else when the provider
 * could not be reached or failed on its side. Wica calls it for one turn at a time per secret.
 */
export type Refresh = (current: OAuthMaterial) => Promise<OAuthMaterial>

/**
 * A provider that refreshes with the standard OAuth 2 refresh token grant (RFC 6749, section 6),
 * as MCP servers do. A refresh token the provider does not replace stays in use.
 */
export type OAuth2Client = {
  readonly tokenUrl: string
  readonly clientId: string
  readonly clientSecret?: string
}

/** How to refresh an OAuth secret: a standard client, or a function for any other provider. */
export type Refresher = Refresh | OAuth2Client

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
export type MasterKeyUnavailable = {
  readonly _tag: 'MasterKeyUnavailable'
  readonly cause: unknown
}
export type SecretNotFound = { readonly _tag: 'SecretNotFound'; readonly ref: SecretRef }
/** The stored secret does not decrypt: another master key, or rows changed outside Wica. */
export type SecretUnreadable = {
  readonly _tag: 'SecretUnreadable'
  readonly ref: SecretRef
  readonly cause: unknown
}
/** The access token expired, and there is no refresh token or no way to refresh it. */
export type RefreshUnavailable = { readonly _tag: 'RefreshUnavailable'; readonly ref: SecretRef }
/** The provider refused the refresh. The stored tokens are unchanged. */
export type RefreshFailed = {
  readonly _tag: 'RefreshFailed'
  readonly ref: SecretRef
  readonly cause: unknown
}
/**
 * The provider could not be reached, timed out or failed on its side during the refresh. The stored
 * tokens are unchanged and may still be good, so a later turn tries again.
 */
export type RefreshNotReached = {
  readonly _tag: 'RefreshNotReached'
  readonly ref: SecretRef
  readonly cause: unknown
}
/** A sealed text that does not open: it was changed, moved elsewhere, or sealed by another key. */
export type SealBroken = { readonly _tag: 'SealBroken'; readonly cause: unknown }
/** Another turn held the refresh longer than Wica waits. */
export type RefreshBusy = { readonly _tag: 'RefreshBusy'; readonly ref: SecretRef }
/** A request went to an origin the secret is not for, and was not sent. */
export type OriginRefused = { readonly _tag: 'OriginRefused'; readonly origin: string }

/** Why Wica could not use a secret for a call. */
export type UseFailure =
  | StorageUnavailable
  | MasterKeyUnavailable
  | SecretNotFound
  | SecretUnreadable
  | RefreshUnavailable
  | RefreshFailed
  | RefreshNotReached
  | RefreshBusy
  | OriginRefused

/** Thrown by a `Refresh` when the provider refuses the refresh token, which no longer works. */
export class RefreshRefused extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options)
    this.name = 'RefreshRefused'
  }
}

/** Thrown by the functions `Secrets` gives to the harness, which cannot return a failure value. */
export class SecretUseError extends Error {
  readonly failure: UseFailure
  constructor(failure: UseFailure) {
    super(`Wica could not use a secret: ${failure._tag}`)
    this.name = 'SecretUseError'
    this.failure = failure
  }
}

export type AuthenticatedFetchOptions = {
  readonly ref: SecretRef
  /**
   * The origins the secret is for, such as `https://api.example.com`. A request to any other origin
   * fails with `OriginRefused` and is never sent, so a tool cannot send the secret elsewhere.
   */
  readonly origins: readonly string[]
  /** Where the secret goes. Defaults to `authorization: Bearer <secret>`. */
  readonly header?: { readonly name: string; readonly prefix: string }
  /** How to refresh an OAuth secret. Without it, an expired token fails with `RefreshUnavailable`. */
  readonly refresh?: Refresher
  /** Sends the authenticated request. Defaults to the global `fetch`. */
  readonly fetch?: typeof fetch
}

export type CredentialOptions = {
  /** The secret that holds the credential of a provider, for example `model:${provider}`. */
  readonly name: (provider: string) => string
  /** How to refresh the OAuth credential of a provider, if it has one. */
  readonly refresh?: (provider: string) => Refresher | undefined
}

/**
 * The secrets of Wica ([ADR 0013](../../../../docs/adr/0013-secrets.md)). A secret is written
 * and never read back: the value leaves only through the functions given to the harness, at the
 * moment of a call.
 */
export interface Secrets {
  /** Encrypts and stores `material`, replacing the secret of the same name. */
  write(
    ref: SecretRef,
    material: SecretMaterial,
  ): Promise<Result<SecretInfo, StorageUnavailable | MasterKeyUnavailable>>
  /**
   * Encrypts and stores `material` unless a secret has that name already, which stays as it is:
   * for a secret Wica makes by itself, which two processes may make at once.
   */
  writeFirst(
    ref: SecretRef,
    material: SecretMaterial,
  ): Promise<Result<void, StorageUnavailable | MasterKeyUnavailable>>
  /** Deletes the secret. `false` when there was none. */
  remove(ref: SecretRef): Promise<Result<boolean, StorageUnavailable>>
  /** The secrets of `owner`, without their values, ordered by name. */
  list(owner: Owner): Promise<Result<readonly SecretInfo[], StorageUnavailable>>
  /**
   * A `fetch` that adds the secret to each request to one of `origins`, and takes it out of the
   * answers that repeat it. On a 401 from an OAuth
   * secret it refreshes the token once and replays the request. It throws `SecretUseError`.
   */
  fetch(options: AuthenticatedFetchOptions): typeof fetch
  /**
   * A credential function for the secrets of `owner`, named by provider: it returns a provider's
   * key or a fresh access token at each call, and throws `SecretUseError`.
   */
  credential(owner: Owner, options: CredentialOptions): (provider: string) => Promise<string>
  /**
   * The whole material of a secret, for a call about to be made, such as a model call whose
   * provider needs more than a token. An OAuth token that expires soon is refreshed first, by one
   * turn at a time. What it returns goes to the call only, never to a client or a model.
   */
  material(ref: SecretRef, refresh?: Refresher): Promise<Result<SecretMaterial, UseFailure>>
  /**
   * The values of the secrets of `owners`, to hide wherever a call shows them (ADR 0060): a key,
   * an access token and a refresh token; what a provider needs besides, such as an account's
   * identifier, is no secret. The values stay inside what it returns, which only hides them. A
   * secret no master key opens is left out: Wica cannot read it either.
   */
  known(owners: readonly Owner[]): Promise<Result<Known, StorageUnavailable | MasterKeyUnavailable>>
  /**
   * Seals `text`, for a module that keeps it where it could be read or changed. It opens only with
   * the same `context`, which says what it is and is not kept in it.
   */
  seal(context: string, text: string): Promise<Result<string, MasterKeyUnavailable>>
  /** The text `seal` was given, or `SealBroken` when it is not the one sealed for `context`. */
  open(context: string, sealed: string): Promise<Result<string, MasterKeyUnavailable | SealBroken>>
  /**
   * Encrypts again with the current master key every data key that an older master key
   * encrypted, and leaves the secrets themselves as they are. A data key no master key opens is
   * left as it is and listed in `unreadable`. On failure, the data keys already encrypted again
   * stay so, and running it again goes on with the rest.
   */
  rewrapDataKeys(): Promise<
    Result<
      { readonly rewrapped: number; readonly unreadable: readonly SecretRef[] },
      StorageUnavailable | MasterKeyUnavailable
    >
  >
}

/** A data key encrypted by a master key, and which master key did it. */
export type WrappedKey = { readonly masterKeyId: string; readonly wrapped: string }

export type MasterKeyFailure =
  | MasterKeyUnavailable
  /** No master key this adapter holds has this identifier. */
  | { readonly _tag: 'UnknownMasterKey'; readonly masterKeyId: string }
  /** The master key refused the wrapped key: it was changed, or another key wrapped it. */
  | { readonly _tag: 'WrappedKeyRejected'; readonly cause: unknown }

/** The key that encrypts data keys: an environment variable, a key management service, a keychain. */
export interface MasterKey {
  /** The identifier `wrap` writes now. A data key wrapped by another one needs rewrapping. */
  currentId(): Promise<Result<string, MasterKeyUnavailable>>
  wrap(dataKey: Uint8Array): Promise<Result<WrappedKey, MasterKeyUnavailable>>
  unwrap(key: WrappedKey): Promise<Result<Uint8Array<ArrayBuffer>, MasterKeyFailure>>
}

/** A secret as stored: encrypted with its data key, which the master key encrypted. */
export type SealedSecret = {
  readonly kind: SecretMaterial['kind']
  /** The AES-GCM nonce and ciphertext of the material, in base64url. */
  readonly nonce: string
  readonly ciphertext: string
  readonly dataKey: WrappedKey
}

export type StoredSecret = SealedSecret & {
  readonly ref: SecretRef
  /** Grows by one at each write or refresh, so conditional writes see what changed. */
  readonly version: number
  readonly createdAt: Date
  readonly updatedAt: Date
}

/** Storage of sealed secrets. It never sees a value in clear. */
export interface SecretStore {
  /** Inserts or replaces the secret, at the next version, and drops any refresh claim. */
  put(
    ref: SecretRef,
    sealed: SealedSecret,
    at: Date,
  ): Promise<Result<StoredSecret, StorageUnavailable>>
  /** Inserts the secret at version 1; `false`, with nothing changed, when it exists already. */
  putFirst(
    ref: SecretRef,
    sealed: SealedSecret,
    at: Date,
  ): Promise<Result<boolean, StorageUnavailable>>
  get(ref: SecretRef): Promise<Result<StoredSecret | null, StorageUnavailable>>
  /** The secrets of `owner`, ordered by name. */
  list(owner: Owner): Promise<Result<readonly StoredSecret[], StorageUnavailable>>
  /** `false` when there was no such secret. */
  remove(ref: SecretRef): Promise<Result<boolean, StorageUnavailable>>
  /**
   * Claims the refresh of the secret under `claim` until `until`, in one conditional write that
   * succeeds only when the secret is still at `version` and no claim runs at `now`.
   */
  claimRefresh(
    ref: SecretRef,
    version: number,
    claim: string,
    now: Date,
    until: Date,
  ): Promise<Result<boolean, StorageUnavailable>>
  /**
   * Stores the refreshed secret at the next version and drops the claim, only while `claim` still
   * holds it. `null`, with nothing changed, when it lost the claim.
   */
  completeRefresh(
    ref: SecretRef,
    claim: string,
    sealed: SealedSecret,
    at: Date,
  ): Promise<Result<StoredSecret | null, StorageUnavailable>>
  /** Drops `claim` if it still holds the refresh; the secret stays as it is. */
  releaseRefresh(ref: SecretRef, claim: string): Promise<Result<void, StorageUnavailable>>
  /** Replaces the wrapped data key while the secret is at `version`, without a new version. */
  rewrap(
    ref: SecretRef,
    version: number,
    dataKey: WrappedKey,
  ): Promise<Result<boolean, StorageUnavailable>>
  /** The secrets whose data key another master key than `masterKeyId` wrapped. */
  wrappedByOthers(masterKeyId: string): Promise<Result<readonly StoredSecret[], StorageUnavailable>>
}
