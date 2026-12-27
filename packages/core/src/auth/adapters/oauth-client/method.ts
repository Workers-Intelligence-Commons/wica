import { Hono } from 'hono'
import { createRemoteJWKSet, customFetch, type JWTPayload, jwtVerify } from 'jose'
import { clearCookie, readCookie, setCookie } from '../../cookies.ts'
import type { ClaimedMembership, ProvedIdentity, SignInContext, SignInMethod } from '../../port.ts'
import { base64Url, pkceChallenge } from '../../tokens.ts'

// Signing in as an OAuth client of another provider: any OIDC issuer, and the presets of
// `presets.ts`. The flow is the authorization code with PKCE; the state, the verifier and the
// nonce wait in a cookie of the browser that started the flow, so only that browser can finish it.

/** How the method learns who signed in once it holds the provider's tokens. */
export type IdentitySource =
  | {
      /** From the ID token, checked against the issuer's keys, audience and the flow's nonce. */
      readonly kind: 'id-token'
      readonly jwksUri: string
      /** The issuer the ID token must name; a function for issuers that vary by tenant. */
      readonly issuer: string | ((claims: JWTPayload) => boolean)
      readonly profile?: (claims: JWTPayload, form: URLSearchParams) => ProvedIdentity
    }
  | {
      /** From a user endpoint, called with the access token, for OAuth without OIDC. */
      readonly kind: 'user-endpoint'
      readonly url: string
      readonly profile: (user: Record<string, unknown>) => ProvedIdentity
    }

export type OAuthClientConfig = {
  readonly clientId: string
  /** The client secret, or how to make it, as Apple's signed one. Absent for a public client. */
  readonly clientSecret?: string | (() => Promise<string>)
  readonly scope: string
  readonly authorizationEndpoint: string
  readonly tokenEndpoint: string
  readonly identity: IdentitySource
  /** `form_post` when the provider answers with a cross-site POST, as Apple does. */
  readonly responseMode?: 'query' | 'form_post'
  /** The callback the provider knows; by default `/auth/methods/<id>/callback` on Wica. */
  readonly redirectUri?: string
  readonly fetch?: typeof fetch
}

type Flow = { state: string; verifier: string; nonce: string }

const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)))

/**
 * The identity of standard OIDC claims: `sub`, the name, username or email for the name, and the
 * email when the provider says it verified it.
 */
export function claimsProfile(claims: JWTPayload): ProvedIdentity {
  const text = (key: string) => {
    const value = claims[key]
    return typeof value === 'string' && value !== '' ? value : null
  }
  const email = text('email')
  const verified = claims.email_verified === true || claims.email_verified === 'true'
  return {
    subject: String(claims.sub),
    name: text('name') ?? text('preferred_username') ?? email ?? String(claims.sub),
    ...(email !== null && verified ? { email } : {}),
  }
}

const KNOWN_ROLES = ['owner', 'admin', 'member', 'viewer'] as const

/** The widest of Wica's roles among `roles`, or member when none is one of them (ADR 0030). */
const roleOf = (roles: readonly unknown[]): ClaimedMembership['role'] =>
  KNOWN_ROLES.find((role) => roles.includes(role)) ?? 'member'

const listOf = (value: unknown): readonly unknown[] =>
  Array.isArray(value) ? value : typeof value === 'string' ? [value] : []

/**
 * The organizations and roles the claims name, as the operator set them (ADR 0030): the claim
 * `orgsClaim` lists organization names, or objects `{ name, roles }`; with plain names, the claim
 * `rolesClaim` gives the roles in each. `undefined` when the claims say nothing of organizations.
 */
export function claimedMemberships(
  claims: JWTPayload,
  orgsClaim: string,
  rolesClaim: string | undefined,
): readonly ClaimedMembership[] | undefined {
  const raw = claims[orgsClaim]
  if (raw === undefined) return undefined
  const shared = rolesClaim === undefined ? [] : listOf(claims[rolesClaim])
  return listOf(raw).flatMap((entry): ClaimedMembership[] => {
    if (typeof entry === 'string' && entry.trim() !== '')
      return [{ name: entry.trim(), role: roleOf(shared) }]
    if (typeof entry === 'object' && entry !== null) {
      const { name, roles } = entry as { name?: unknown; roles?: unknown }
      if (typeof name === 'string' && name.trim() !== '')
        return [{ name: name.trim(), role: roleOf(roles === undefined ? shared : listOf(roles)) }]
    }
    return []
  })
}

/**
 * A sign-in method that is an OAuth client of the provider `resolve` describes. `resolve` runs at
 * each sign-in, so a configuration read from the provider's discovery document waits until needed.
 */
export function oauthClientMethod(
  id: string,
  label: string,
  resolve: () => Promise<OAuthClientConfig>,
): SignInMethod {
  const cookie = `wica_oauth_${id.replace(/[^a-zA-Z0-9]/g, '_')}`
  const path = `/auth/methods/${id}`
  let keys: ReturnType<typeof createRemoteJWKSet> | undefined
  const callbackOf = (config: OAuthClientConfig, request: Request) =>
    config.redirectUri ?? new URL(`${path}/callback`, request.url).href

  return {
    id,
    label,
    flow: 'redirect',
    routes(context: SignInContext) {
      const app = new Hono()

      app.get('/start', async (c) => {
        const config = await resolve()
        const flow: Flow = { state: random(), verifier: random(), nonce: random() }
        const url = new URL(config.authorizationEndpoint)
        url.search = new URLSearchParams({
          response_type: 'code',
          client_id: config.clientId,
          redirect_uri: callbackOf(config, c.req.raw),
          scope: config.scope,
          state: flow.state,
          nonce: flow.nonce,
          code_challenge: await pkceChallenge(flow.verifier),
          code_challenge_method: 'S256',
          ...(config.responseMode === 'form_post' ? { response_mode: 'form_post' } : {}),
        }).toString()
        c.header(
          'set-cookie',
          setCookie(c.req.raw, cookie, JSON.stringify(flow), {
            maxAgeSeconds: 600,
            path,
            sameSite: 'none',
          }),
        )
        return c.redirect(url.href, 302)
      })

      // A `form_post` answer comes as a cross-site POST, which carries no cookie of Wica:
      // it goes on as a GET, a top-level navigation that carries them.
      app.post('/callback', async (c) => {
        const form = await c.req.formData().catch(() => new FormData())
        const params = new URLSearchParams()
        for (const [key, value] of form.entries()) {
          if (typeof value === 'string') params.set(key, value)
        }
        return c.redirect(`${path}/callback?${params}`, 303)
      })

      app.get('/callback', async (c) => {
        const failed = (tag: string) => {
          c.header('set-cookie', clearCookie(c.req.raw, cookie, path))
          return c.redirect(`${context.failedTo}?error=${tag}`, 303)
        }
        const params = new URL(c.req.url).searchParams
        let flow: Flow
        try {
          flow = JSON.parse(readCookie(c.req.raw, cookie) ?? '') as Flow
        } catch {
          return failed('FlowExpired')
        }
        const code = params.get('code')
        if (!code || params.get('state') !== flow.state) return failed('ProofRefused')
        const config = await resolve()
        const proved = await prove(config, code, flow, callbackOf(config, c.req.raw), params).catch(
          () => null,
        )
        if (proved === null) return failed('ProofRefused')
        const completed = await context.complete(c.req.raw, proved)
        if (!completed.ok) return failed(completed.failure._tag)
        c.header('set-cookie', clearCookie(c.req.raw, cookie, path))
        for (const value of completed.value.setCookies)
          c.header('set-cookie', value, { append: true })
        return c.redirect(context.returnTo, 303)
      })

      return app
    },
  }

  async function prove(
    config: OAuthClientConfig,
    code: string,
    flow: Flow,
    redirectUri: string,
    params: URLSearchParams,
  ): Promise<ProvedIdentity> {
    const f = config.fetch ?? fetch
    const secret =
      typeof config.clientSecret === 'function' ? await config.clientSecret() : config.clientSecret
    const response = await f(config.tokenEndpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: config.clientId,
        code_verifier: flow.verifier,
        ...(secret === undefined ? {} : { client_secret: secret }),
      }),
    })
    if (!response.ok) throw new Error(`the provider refused the code (${response.status})`)
    const tokens = (await response.json()) as { id_token?: unknown; access_token?: unknown }
    const source = config.identity

    if (source.kind === 'user-endpoint') {
      if (typeof tokens.access_token !== 'string') throw new Error('no access token')
      const user = await f(source.url, {
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          accept: 'application/json',
          'user-agent': 'Wica',
        },
      })
      if (!user.ok) throw new Error(`the provider refused the user (${user.status})`)
      return source.profile((await user.json()) as Record<string, unknown>)
    }

    if (typeof tokens.id_token !== 'string') throw new Error('no ID token')
    keys ??= createRemoteJWKSet(new URL(source.jwksUri), { [customFetch]: f })
    const { payload } = await jwtVerify(tokens.id_token, keys, {
      audience: config.clientId,
      ...(typeof source.issuer === 'string' ? { issuer: source.issuer } : {}),
      algorithms: ['RS256', 'ES256', 'PS256', 'EdDSA'],
      clockTolerance: 60,
      requiredClaims: ['sub', 'exp', 'iat'],
    })
    if (typeof source.issuer === 'function' && !source.issuer(payload)) {
      throw new Error('unexpected issuer')
    }
    if (payload.nonce !== flow.nonce) throw new Error('unexpected nonce')
    return (source.profile ?? claimsProfile)(payload, params)
  }
}
