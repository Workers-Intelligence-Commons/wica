import { type Context, Hono } from 'hono'
import type { Clock } from './authenticator.ts'
import { COMMAND_LINE_CLIENT } from '@workers-intelligence-commons/wica-client/api'
import { ok, type Result } from '../result.ts'
import {
  ALL_RIGHTS,
  type AuthStores,
  basisOf,
  clientName,
  type OAuthGrant,
  type OAuthTokens,
  type Principal,
  type StorageFailure,
  UNNAMED_PROGRAM,
  within,
} from './port.ts'
import type { AuthPages } from './pages.ts'
import { hashToken, pkceChallenge, PREFIX, randomToken, sameSecret } from './tokens.ts'

// Wica as the OAuth 2.1 server of its own clients (ADR 0016): the command line, the desktop
// application, other people's applications and MCP clients. Authorization code with PKCE (S256
// only), dynamic client registration (RFC 7591) as MCP clients need, any port on a loopback
// redirect (RFC 8252), refresh tokens that rotate and revoke their family when reused.

const REQUEST_TTL_MS = 10 * 60_000
const ACCESS_TTL_MS = 60 * 60_000
const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000

const LOOPBACK = new Set(['127.0.0.1', '[::1]', 'localhost'])

/** The client id and secret of a Basic header (RFC 6749 section 2.3.1), or `null`. */
function decodeBasic(value: string): { id: string; secret: string | undefined } | null {
  try {
    const text = atob(value)
    const colon = text.indexOf(':')
    if (colon < 0) return { id: decodeURIComponent(text), secret: undefined }
    return {
      id: decodeURIComponent(text.slice(0, colon)),
      secret: decodeURIComponent(text.slice(colon + 1)),
    }
  } catch {
    return null
  }
}

/** A redirect URI a client may register: HTTPS, HTTP on loopback, or an application's scheme. */
export function acceptableRedirect(uri: string): boolean {
  let url: URL
  try {
    url = new URL(uri)
  } catch {
    return false
  }
  if (url.hash !== '') return false
  if (url.protocol === 'https:') return true
  if (url.protocol === 'http:') return LOOPBACK.has(url.hostname)
  // A private-use scheme is a reversed domain name (RFC 8252, section 7.1).
  return /^[a-z][a-z0-9+-]*(\.[a-z0-9+-]+)+:$/.test(url.protocol)
}

/** `given` is one of the client's URIs; on loopback, any port matches (RFC 8252, section 7.3). */
export function redirectMatches(given: string, registered: readonly string[]): boolean {
  if (registered.includes(given)) return true
  let url: URL
  try {
    url = new URL(given)
  } catch {
    return false
  }
  if (url.protocol !== 'http:' || !LOOPBACK.has(url.hostname)) return false
  return registered.some((r) => {
    const candidate = new URL(r)
    candidate.port = url.port
    return candidate.href === url.href
  })
}

const isLoopback = (uri: string) => {
  if (!URL.canParse(uri)) return false
  const url = new URL(uri)
  return url.protocol === 'http:' && LOOPBACK.has(url.hostname)
}

const registerCommandLine = (stores: AuthStores, createdAt: Date) =>
  stores.oauth.register({
    id: COMMAND_LINE_CLIENT,
    name: 'Wica command line',
    redirectUris: [],
    secretHash: null,
    createdAt,
  })

/**
 * An access token of the command line for the one person of a local Wica, whose launch token the
 * command line holds: as from a remote server, the editor acts with it and never as the interface.
 */
export async function commandLineToken(
  stores: AuthStores,
  personId: string,
  at: Date,
): Promise<Result<string, StorageFailure>> {
  const known = await stores.oauth.client(COMMAND_LINE_CLIENT)
  if (!known.ok) return known
  if (known.value === null) await registerCommandLine(stores, at)
  const access = randomToken(PREFIX.accessToken)
  const expires = new Date(at.getTime() + REFRESH_TTL_MS)
  const issued = await stores.oauth.issue({
    family: crypto.randomUUID(),
    grant: { clientId: COMMAND_LINE_CLIENT, personId, rights: [ALL_RIGHTS] },
    accessHash: await hashToken(access),
    accessExpiresAt: expires,
    // Nobody holds this one: the command line launches again instead of renewing.
    refreshHash: await hashToken(randomToken(PREFIX.refreshToken)),
    refreshExpiresAt: expires,
  })
  return issued.ok ? ok(access) : issued
}

const rightsOf = (scope: string | undefined) => {
  const rights = (scope ?? '').split(' ').filter((s) => s.length > 0)
  return rights.length > 0 ? rights : [ALL_RIGHTS]
}

const withParams = (uri: string, params: Record<string, string | null>) => {
  const url = new URL(uri)
  for (const [key, value] of Object.entries(params)) {
    if (value !== null) url.searchParams.set(key, value)
  }
  return url.href
}

export type OAuthServerOptions = {
  readonly stores: AuthStores
  readonly now: Clock
  readonly pages: AuthPages
  /** The person signed in through the browser, or the answer refusing the request. */
  readonly authenticate: (c: Context) => Promise<(Principal & { kind: 'person' }) | Response>
  /**
   * The interface's public address, its origin and base path, when it is not at the root of
   * Wica's own origin (ADR 0041); its pages are then the only pages of Wica a client may name as
   * its redirect.
   */
  readonly interfaceAddress?: string
}

/** The server's issuer: Wica's origin, as the request reached it. */
const issuer = (c: Context) => new URL(c.req.url).origin
const failed = (c: Context) => c.json({ error: 'temporarily_unavailable' }, 503)
const tokenError = (c: Context, error: string, status: 400 | 401 = 400) => {
  c.header('cache-control', 'no-store')
  return c.json({ error }, status)
}

/** Two new tokens: what the storage keeps of them, and the answer that gives them. */
async function newTokens(at: Date) {
  const access = randomToken(PREFIX.accessToken)
  const refresh = randomToken(PREFIX.refreshToken)
  const kept: OAuthTokens = {
    accessHash: await hashToken(access),
    accessExpiresAt: new Date(at.getTime() + ACCESS_TTL_MS),
    refreshHash: await hashToken(refresh),
    refreshExpiresAt: new Date(at.getTime() + REFRESH_TTL_MS),
  }
  const given = (c: Context, grant: OAuthGrant) => {
    c.header('cache-control', 'no-store')
    return c.json({
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_TTL_MS / 1000,
      refresh_token: refresh,
      scope: grant.rights.join(' '),
    })
  }
  return { kept, given }
}

export function oauthServerRoutes({
  stores,
  now,
  pages,
  authenticate,
  interfaceAddress = '',
}: OAuthServerOptions): Hono {
  const app = new Hono()

  // A page of Wica itself is a redirect too: it shows the code to a person whose program
  // cannot receive it, such as the command line over SSH.
  const ownPage = (c: Context, u: string) => {
    if (!URL.canParse(u)) return false
    const url = new URL(u)
    if (interfaceAddress === '') return url.origin === issuer(c)
    const at = new URL(interfaceAddress)
    const base = at.pathname.replace(/\/+$/u, '')
    return (
      url.origin === at.origin && (url.pathname === base || url.pathname.startsWith(`${base}/`))
    )
  }

  /** The client of this id. Wica registers its own command line itself, when it first signs in. */
  async function clientOfId(id: string) {
    const found = await stores.oauth.client(id)
    if (!found.ok || found.value !== null || id !== COMMAND_LINE_CLIENT) return found
    // Two first sign-ins at once both register it; the one that fails finds the other's.
    await registerCommandLine(stores, now())
    return stores.oauth.client(id)
  }

  app.get('/.well-known/oauth-authorization-server', (c) => {
    const origin = issuer(c)
    return c.json({
      issuer: origin,
      authorization_endpoint: `${origin}/oauth/authorize`,
      token_endpoint: `${origin}/oauth/token`,
      registration_endpoint: `${origin}/oauth/register`,
      revocation_endpoint: `${origin}/oauth/revoke`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none', 'client_secret_basic', 'client_secret_post'],
      revocation_endpoint_auth_methods_supported: [
        'none',
        'client_secret_basic',
        'client_secret_post',
      ],
      scopes_supported: [ALL_RIGHTS],
      authorization_response_iss_parameter_supported: true,
    })
  })

  // Wica's API as a protected resource (RFC 9728), which MCP clients read first.
  app.get('/.well-known/oauth-protected-resource', (c) =>
    c.json({
      resource: issuer(c),
      authorization_servers: [issuer(c)],
      scopes_supported: [ALL_RIGHTS],
      bearer_methods_supported: ['header'],
    }),
  )

  app.post('/oauth/register', async (c) => {
    const body = (await c.req.json().catch(() => null)) as Record<string, unknown> | null
    const uris = body?.redirect_uris
    if (
      !Array.isArray(uris) ||
      uris.length === 0 ||
      !uris.every((u) => typeof u === 'string' && (acceptableRedirect(u) || ownPage(c, u)))
    ) {
      return c.json({ error: 'invalid_redirect_uri' }, 400)
    }
    const method = body?.token_endpoint_auth_method ?? 'client_secret_basic'
    if (
      typeof method !== 'string' ||
      !['none', 'client_secret_basic', 'client_secret_post'].includes(method)
    ) {
      return c.json({ error: 'invalid_client_metadata' }, 400)
    }
    const id = crypto.randomUUID()
    const given =
      typeof body?.client_name === 'string' && body.client_name.trim() !== ''
        ? body.client_name.trim().slice(0, 100)
        : UNNAMED_PROGRAM
    const secret = method === 'none' ? null : randomToken(PREFIX.clientSecret)
    const createdAt = now()
    const client = {
      id,
      name: clientName({ id, name: given }),
      redirectUris: uris as string[],
      secretHash: secret === null ? null : await hashToken(secret),
      createdAt,
    }
    const registered = await stores.oauth.register(client)
    if (!registered.ok) return failed(c)
    return c.json(
      {
        client_id: client.id,
        ...(secret === null ? {} : { client_secret: secret, client_secret_expires_at: 0 }),
        client_id_issued_at: Math.floor(createdAt.getTime() / 1000),
        client_name: client.name,
        redirect_uris: client.redirectUris,
        token_endpoint_auth_method: method,
        grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'],
      },
      201,
    )
  })

  app.get('/oauth/authorize', async (c) => {
    const query = c.req.query()
    const client = query.client_id ? await clientOfId(query.client_id) : null
    if (client !== null && !client.ok) return failed(c)
    if (client === null || client.value === null) return c.json({ error: 'invalid_client' }, 400)
    const registered = client.value.redirectUris
    const redirectUri = query.redirect_uri ?? (registered.length === 1 ? registered[0] : undefined)
    // Without a redirect the client registered, the error cannot go back to the client.
    const matches =
      redirectUri !== undefined &&
      (client.value.id === COMMAND_LINE_CLIENT
        ? // The code of the command line goes to this computer or to the person, never elsewhere.
          ownPage(c, redirectUri) || isLoopback(redirectUri)
        : redirectMatches(redirectUri, registered))
    if (redirectUri === undefined || !matches) {
      return c.json({ error: 'invalid_redirect_uri' }, 400)
    }
    const state = query.state ?? null
    const refuse = (error: string) =>
      c.redirect(withParams(redirectUri, { error, state, iss: issuer(c) }), 302)
    if (query.response_type !== 'code') return refuse('unsupported_response_type')
    if (!query.code_challenge || query.code_challenge_method !== 'S256') {
      return refuse('invalid_request')
    }
    const id = crypto.randomUUID()
    const saved = await stores.oauth.request({
      id,
      clientId: client.value.id,
      redirectUri,
      codeChallenge: query.code_challenge,
      rights: rightsOf(query.scope),
      state,
      expiresAt: new Date(now().getTime() + REQUEST_TTL_MS),
    })
    if (!saved.ok) return failed(c)
    return c.redirect(withParams(new URL(pages.consent, c.req.url).href, { request: id }), 302)
  })

  // The consent page reads the request, then sends the person's decision.
  app.get('/oauth/requests/:id', async (c) => {
    const person = await authenticate(c)
    if (person instanceof Response) return person
    const pending = await stores.oauth.pending(c.req.param('id'), now())
    if (!pending.ok) return failed(c)
    if (pending.value === null) return c.json({ error: 'NotFound' }, 404)
    const client = await stores.oauth.client(pending.value.clientId)
    if (!client.ok) return failed(c)
    return c.json({
      client: {
        id: pending.value.clientId,
        name: client.value === null ? '' : clientName(client.value),
      },
      redirectUri: pending.value.redirectUri,
      rights: pending.value.rights,
    })
  })

  app.post('/oauth/requests/:id', async (c) => {
    const person = await authenticate(c)
    if (person instanceof Response) return person
    const body = (await c.req.json().catch(() => ({}))) as { approve?: unknown }
    const at = now()
    const pending = await stores.oauth.pending(c.req.param('id'), at)
    if (!pending.ok) return failed(c)
    if (pending.value === null) return c.json({ error: 'NotFound' }, 404)
    const { id, redirectUri, state, rights } = pending.value
    if (body.approve !== true || !within(rights, person.rights)) {
      const denied = await stores.oauth.deny(id)
      if (!denied.ok) return failed(c)
      return c.json({
        redirect: withParams(redirectUri, { error: 'access_denied', state, iss: issuer(c) }),
      })
    }
    const code = randomToken(PREFIX.code)
    const approved = await stores.oauth.approve(
      id,
      person.personId,
      await hashToken(code),
      at,
      basisOf(person),
    )
    if (!approved.ok) return failed(c)
    if (!approved.value) return c.json({ error: 'NotFound' }, 404)
    return c.json({ redirect: withParams(redirectUri, { code, state, iss: issuer(c) }) })
  })

  /** The client a token request authenticates as, from its secret or, if public, its id. */
  async function clientOf(c: Context, form: Record<string, string>) {
    let id = form.client_id
    let secret = form.client_secret
    const basic = c.req.header('authorization')
    if (basic?.toLowerCase().startsWith('basic ')) {
      const decoded = decodeBasic(basic.slice(6).trim())
      // A header that does not decode names no client.
      if (decoded === null) return null
      id = decoded.id
      secret = decoded.secret
    }
    if (!id) return null
    const found = await stores.oauth.client(id)
    if (!found.ok) return found
    const client = found.value
    if (client === null) return null
    if (client.secretHash === null) return { ok: true as const, value: client }
    if (secret === undefined || !(await sameSecret(await hashToken(secret), client.secretHash))) {
      return null
    }
    return { ok: true as const, value: client }
  }

  app.post('/oauth/token', async (c) => {
    const form = Object.fromEntries(
      [...(await c.req.formData().catch(() => new FormData())).entries()].filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string',
      ),
    )
    const client = await clientOf(c, form)
    if (client === null) return tokenError(c, 'invalid_client', 401)
    if (!client.ok) return failed(c)
    const at = now()

    if (form.grant_type === 'authorization_code') {
      if (!form.code || !form.code_verifier) return tokenError(c, 'invalid_request')
      const codeHash = await hashToken(form.code)
      const approved = await stores.oauth.approved(codeHash, at)
      if (!approved.ok) return failed(c)
      const authorization = approved.value
      if (authorization === null) return tokenError(c, 'invalid_grant')
      if (
        authorization.clientId !== client.value.id ||
        (form.redirect_uri ?? authorization.redirectUri) !== authorization.redirectUri ||
        (await pkceChallenge(form.code_verifier)) !== authorization.codeChallenge
      ) {
        // Whoever holds the code without the rest of what goes with it ends it.
        const denied = await stores.oauth.deny(authorization.id)
        return denied.ok ? tokenError(c, 'invalid_grant') : failed(c)
      }
      const tokens = await newTokens(at)
      const grant = await stores.oauth.exchange(codeHash, crypto.randomUUID(), tokens.kept, at)
      if (!grant.ok) return failed(c)
      return grant.value === null ? tokenError(c, 'invalid_grant') : tokens.given(c, grant.value)
    }

    if (form.grant_type === 'refresh_token') {
      if (!form.refresh_token) return tokenError(c, 'invalid_request')
      const tokens = await newTokens(at)
      const outcome = await stores.oauth.refresh(
        await hashToken(form.refresh_token),
        client.value.id,
        tokens.kept,
        at,
      )
      if (!outcome.ok) return failed(c)
      return outcome.value.kind === 'rotated'
        ? tokens.given(c, outcome.value.grant)
        : tokenError(c, 'invalid_grant')
    }

    return tokenError(c, 'unsupported_grant_type')
  })

  // Revocation (RFC 7009) answers 200 whether or not the token existed.
  app.post('/oauth/revoke', async (c) => {
    const form = await c.req.formData().catch(() => new FormData())
    const token = form.get('token')
    if (typeof token !== 'string' || token === '') return tokenError(c, 'invalid_request')
    const revoked = await stores.oauth.revoke(await hashToken(token))
    return revoked.ok ? c.body(null, 200) : failed(c)
  })

  return app
}
