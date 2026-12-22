// The services whose authorization server accepts only a client registered with it beforehand,
// such as Google's and GitHub's (ADR 0024). Whoever runs the server registers Wica with each
// vendor and sets the client in the server's settings (ADR 0064), one per vendor. A person then
// signs in with the authorization code and PKCE (RFC 6749 and 7636) through that client, and Wica
// refreshes the tokens through it too.

import { challengeOf, randomToken } from '../pkce.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  type OAuthMaterial,
  type Refresh,
  RefreshRefused,
  type SecretRef,
} from '../secrets/port.ts'
import {
  type CatalogEntry,
  catalogEntry,
  type ConnectorClients,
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
 * and the client of its vendor, which signs the accounts in and refreshes their tokens. None when
 * `accounts` is empty.
 */
export function carriedSecrets(
  connector: Pick<Connector, 'placement' | 'catalogId'>,
  accounts: readonly Pick<ConnectorAccount, 'id'>[],
): readonly SecretRef[] {
  if (accounts.length === 0) return []
  const entry = connector.catalogId === null ? undefined : catalogEntry(connector.catalogId)
  return [
    ...accounts.map((account) => credentialRef(connector, account)),
    ...(signsInRegistered(entry) ? [registeredClientRef(entry.registered.vendor)] : []),
  ]
}

/** The accounts of `connector` that hold a credential, which its requests then carry. */
export const credentialed = (connector: Pick<Connector, 'accounts'>): readonly ConnectorAccount[] =>
  connector.accounts.filter((account) => account.auth !== 'none')

/**
 * Names the client of `vendor` for the rule of ADR 0054. The server's settings hold it, and whoever
 * runs the server may replace it, so it counts as a secret of the instance: only the machine of an
 * administrator of this Wica may carry it.
 */
export const registeredClientRef = (vendor: string): SecretRef => ({
  owner: { kind: 'instance' },
  name: `connector-client:${vendor}`,
})

/** A client registered with a vendor. */
export type RegisteredClient = { readonly clientId: string; readonly clientSecret: string }

/** The client of the vendor of `entry`, or `null` when the server's settings hold none. */
export const registeredClient = (
  clients: ConnectorClients,
  entry: { readonly registered?: Pick<RegisteredOAuth, 'vendor'> },
): RegisteredClient | null =>
  entry.registered === undefined ? null : (clients[entry.registered.vendor] ?? null)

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
 * Refreshes the tokens of an account of `entry` through the client the settings hold now: a client
 * removed from the settings signs the account out, as a refused refresh token does.
 */
export function registeredRefresh(
  entry: CatalogEntry & { readonly registered: RegisteredOAuth },
  clients: ConnectorClients,
  send: typeof fetch,
  now: () => Date,
): Refresh {
  return async (current) => {
    if (current.refreshToken === null) throw new RefreshRefused('the secret has no refresh token')
    const client = registeredClient(clients, entry)
    if (client === null) throw new RefreshRefused(`${entry.name} has no client any more`)
    return refreshAt(send, entry.registered.tokenUrl, client, current, now())
  }
}
