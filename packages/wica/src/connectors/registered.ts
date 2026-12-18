// The services whose authorization server accepts only a client registered with it beforehand,
// such as Google's and GitHub's (ADR 0024). An administrator of this Wica gives the client of each
// service, which Wica keeps as a secret of the instance (ADR 0013). A person then signs in with
// the authorization code and PKCE (RFC 6749 and 7636) through that client, and Wica refreshes the
// tokens through it too.

import { challengeOf, randomToken } from '../pkce.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  type OAuthMaterial,
  type Refresh,
  RefreshRefused,
  type SecretRef,
  type Secrets,
  type UseFailure,
} from '../secrets/port.ts'
import {
  type CatalogEntry,
  catalogEntry,
  type RegisteredOAuth,
  signsInRegistered,
} from './catalog.ts'
import {
  type Connector,
  type ConnectorAccount,
  type ConnectorClient,
  credentialRef,
} from './port.ts'

/**
 * The secrets the requests of `connector` carry for `accounts` (ADR 0054): the credential of each,
 * and the client an administrator registered with the Connector's service, which signs the
 * accounts in and refreshes their tokens. None when `accounts` is empty.
 */
export function carriedSecrets(
  connector: Pick<Connector, 'placement' | 'catalogId'>,
  accounts: readonly Pick<ConnectorAccount, 'id'>[],
): readonly SecretRef[] {
  if (accounts.length === 0) return []
  const entry = connector.catalogId === null ? undefined : catalogEntry(connector.catalogId)
  return [
    ...accounts.map((account) => credentialRef(connector, account)),
    ...(signsInRegistered(entry) ? [registeredClientRef(entry.id)] : []),
  ]
}

/** The accounts of `connector` that hold a credential, which its requests then carry. */
export const credentialed = (connector: Pick<Connector, 'accounts'>): readonly ConnectorAccount[] =>
  connector.accounts.filter((account) => account.auth !== 'none')

/** Where the client of the catalog entry `serviceId` is kept: a secret of the instance. */
export const registeredClientRef = (serviceId: string): SecretRef => ({
  owner: { kind: 'instance' },
  name: `connector-client:${serviceId}`,
})

const PREFIX = 'connector-client:'

/** A client an administrator registered with a service. */
export type RegisteredClient = { readonly clientId: string; readonly clientSecret: string }

/** The ids of the catalog entries whose client an administrator gave. */
export async function registeredServices(
  secrets: Pick<Secrets, 'list'> | undefined,
): Promise<Result<ReadonlySet<string>, { readonly _tag: 'StorageUnavailable'; cause: unknown }>> {
  if (!secrets) return ok(new Set())
  const listed = await secrets.list({ kind: 'instance' })
  if (!listed.ok) return listed
  return ok(
    new Set(
      listed.value
        .filter((info) => info.name.startsWith(PREFIX))
        .map((info) => info.name.slice(PREFIX.length)),
    ),
  )
}

/** Keeps the client of a service: its secret as the key, its identifier beside it. */
export const clientMaterial = (client: RegisteredClient) =>
  ({ kind: 'key', key: client.clientSecret, env: { clientId: client.clientId } }) as const

/** The client of a service, for a call to its token endpoint; `null` when none was given. */
export async function registeredClient(
  secrets: Pick<Secrets, 'material'>,
  serviceId: string,
): Promise<Result<RegisteredClient | null, UseFailure>> {
  const found = await secrets.material(registeredClientRef(serviceId))
  if (!found.ok) return found.failure._tag === 'SecretNotFound' ? ok(null) : found
  const material = found.value
  const clientId = material.kind === 'key' ? material.env?.clientId : undefined
  if (material.kind !== 'key' || clientId === undefined) return ok(null)
  return ok({ clientId, clientSecret: material.key })
}

/** A new PKCE verifier and the address where the person signs in with it. */
export async function authorizationRequest(
  oauth: RegisteredOAuth,
  clientId: string,
  redirectUrl: string,
  state: string,
): Promise<{ readonly url: string; readonly verifier: string }> {
  const verifier = randomToken()
  const url = new URL(oauth.authorizationUrl)
  url.search = new URLSearchParams({
    response_type: 'code',
    client_id: clientId,
    redirect_uri: redirectUrl,
    scope: oauth.scopes.join(' '),
    state,
    code_challenge: await challengeOf(verifier),
    code_challenge_method: 'S256',
    ...oauth.params,
  }).toString()
  return { url: url.href, verifier }
}

/** The tokens of a token endpoint's answer, or `null` when it gave no access token. */
function tokensOf(answer: Record<string, unknown>, now: Date, refreshToken: string | null) {
  if (typeof answer.access_token !== 'string') return null
  const material: OAuthMaterial = {
    kind: 'oauth',
    accessToken: answer.access_token,
    refreshToken: typeof answer.refresh_token === 'string' ? answer.refresh_token : refreshToken,
    expiresAt:
      typeof answer.expires_in === 'number'
        ? new Date(now.getTime() + answer.expires_in * 1000)
        : null,
  }
  return material
}

/** Exchanges the code a person came back with for tokens, through the registered client. */
export async function exchangeCode(
  send: typeof fetch,
  oauth: RegisteredOAuth,
  client: RegisteredClient,
  request: { readonly code: string; readonly verifier: string; readonly redirectUrl: string },
  now: Date,
): Promise<
  Result<OAuthMaterial, { readonly _tag: 'AuthorizationFailed'; readonly cause: unknown }>
> {
  try {
    const response = await send(oauth.tokenUrl, {
      method: 'POST',
      // GitHub answers in a form unless asked for JSON.
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: request.code,
        redirect_uri: request.redirectUrl,
        client_id: client.clientId,
        client_secret: client.clientSecret,
        code_verifier: request.verifier,
      }),
    })
    const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>
    const tokens = response.ok ? tokensOf(answer, now, null) : null
    if (tokens === null) {
      const code = typeof answer.error === 'string' ? answer.error : 'no access_token'
      return fail({
        _tag: 'AuthorizationFailed',
        cause: new Error(`the token endpoint answered ${response.status}: ${code}`),
      })
    }
    return ok(tokens)
  } catch (cause) {
    return fail({ _tag: 'AuthorizationFailed', cause })
  }
}

/**
 * The refresh token grant of RFC 6749, section 6, at `tokenUrl` through `send`. The endpoint
 * refuses a lost refresh token with 400 or 401, or, as GitHub does, with 200 and an `error`.
 */
async function refreshAt(
  send: typeof fetch,
  tokenUrl: string,
  client: { readonly clientId: string; readonly clientSecret?: string },
  current: OAuthMaterial,
  now: Date,
): Promise<OAuthMaterial> {
  if (current.refreshToken === null) throw new RefreshRefused('the secret has no refresh token')
  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: current.refreshToken,
    client_id: client.clientId,
  })
  if (client.clientSecret !== undefined) form.set('client_secret', client.clientSecret)
  const response = await send(tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
    body: form,
  })
  const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>
  const tokens = response.ok ? tokensOf(answer, now, current.refreshToken) : null
  if (tokens === null) {
    const message = `the token endpoint answered ${response.status}`
    if (response.status === 400 || response.status === 401 || typeof answer.error === 'string')
      throw new RefreshRefused(message)
    throw new Error(message)
  }
  return tokens
}

/**
 * Refreshes the tokens of an account through the public client Wica registered with the
 * server's authorization server, sending the refresh where the Connector's requests go, which is
 * through its machine when it has one (ADR 0047).
 */
export const clientRefresh =
  (client: ConnectorClient, send: typeof fetch, now: () => Date): Refresh =>
  (current) =>
    refreshAt(send, client.tokenUrl, client, current, now())

/**
 * Refreshes the tokens of an account of `entry` through the client registered now: a client an
 * administrator removed or replaced signs the account out, as a refused refresh token does.
 */
export function registeredRefresh(
  entry: CatalogEntry & { readonly registered: RegisteredOAuth },
  secrets: Pick<Secrets, 'material'>,
  send: typeof fetch,
  now: () => Date,
): Refresh {
  return async (current) => {
    if (current.refreshToken === null) throw new RefreshRefused('the secret has no refresh token')
    const client = await registeredClient(secrets, entry.id)
    if (!client.ok) throw new Error(`the client of ${entry.name} could not be read`)
    if (client.value === null) throw new RefreshRefused(`${entry.name} has no client any more`)
    return refreshAt(send, entry.registered.tokenUrl, client.value, current, now())
  }
}
