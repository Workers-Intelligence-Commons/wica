// A provider's sign-in that Wica runs itself, with the client it registered with that provider
// (ADR 0050): it sends the person to the provider's page, turns what the browser comes back with
// into a credential, and says how each call uses that credential. Wica keeps the credential as
// the owner's secret `model:<provider>` (ADR 0013) and never presents itself as another client.

import type { Credential } from '@workers-intelligence-commons/multi-provider'
import type { Owner } from '../../orgs/port.ts'
import type { Result } from '../../result.ts'
import type { Refresh, SecretMaterial } from '../../secrets/port.ts'

/** The provider refused the sign-in, or answered what Wica cannot follow; nothing is kept. */
export type SignInRefused = { readonly _tag: 'SignInRefused'; readonly reason: string }

export const refused = (reason: string): { ok: false; failure: SignInRefused } => ({
  ok: false,
  failure: { _tag: 'SignInRefused', reason },
})

export type SignInContext = {
  readonly owner: Owner
  /** Where the provider sends the browser back, Wica's callback route. */
  readonly redirectUrl: string
  /** The value the provider sends back unchanged, which names this sign-in. */
  readonly state: string
  /** What the owner holds for the provider already, which a sign-in may reuse. */
  readonly existing: SecretMaterial | null
  /** This installation of Wica, the same at every sign-in. */
  readonly installationId: string
}

export type SignInStarted = {
  /** The provider's page where the person signs in. */
  readonly url: string
  /** Turns what the browser came back with into the credential to keep. */
  readonly finish: (query: URLSearchParams) => Promise<Result<SecretMaterial, SignInRefused>>
}

export type ProviderSignIn = {
  /** What the interface calls it, such as "Sign in with ChatGPT". */
  readonly name: string
  /** Whether it connects a subscription the person pays for. */
  readonly subscription: boolean
  /** The way of the provider, in the multi-provider adapter, that its credential calls through. */
  readonly way: string
  start(context: SignInContext): Promise<Result<SignInStarted, SignInRefused>>
  /** Refreshes a credential that expires; absent when it does not. */
  readonly refresh?: Refresh
  /** What a model call sends, read from the secret at each call. */
  credential(material: SecretMaterial): Promise<Credential | string>
  /** What a model call adds to its context, such as the profile that linked billing charges. */
  context?(material: SecretMaterial): Readonly<Record<string, string>>
  /** Ends the credential at the provider when its owner disconnects it, as far as it can. */
  revoke?(material: SecretMaterial): Promise<void>
}

/** The way a stored credential calls through: an API key, or the one its sign-in wrote. */
export function wayOf(material: SecretMaterial): string {
  if (material.kind === 'key') return 'api-key'
  const way = material.extra?.way
  return typeof way === 'string' ? way : ''
}

/** The JSON object of a response, or an empty one when its body is not one. */
export async function jsonOf(response: Response): Promise<Record<string, unknown>> {
  const body: unknown = await response.json().catch(() => ({}))
  return typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>)
    : {}
}

/** The code of an OAuth error, such as `invalid_grant`; `an unknown error` for any other text. */
export const errorCode = (value: unknown): string =>
  typeof value === 'string' && /^[a-z_]{1,64}$/u.test(value) ? value : 'an unknown error'

/**
 * Why an OAuth answer is an error: its code or its status, never its own words, which may repeat
 * what Wica sent (ADR 0013).
 */
export const errorText = (answer: Record<string, unknown>, status: number): string =>
  typeof answer.error === 'string' ? errorCode(answer.error) : `status ${status}`
