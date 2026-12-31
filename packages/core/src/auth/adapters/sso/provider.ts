import { createRemoteJWKSet, customFetch, type JWTPayload, jwtVerify } from 'jose'
import { type OAuthMaterial, RefreshRefused } from '../../../secrets/port.ts'
import { safeAddress } from '../../origin.ts'
import { pkceChallenge } from '../../tokens.ts'

// One OpenID Connect provider, reached as the OpenID Connect Core and Discovery documents say, with
// the protections of RFC 9700: the authorization code with PKCE, a state and a nonce, and the
// issuer checked at every place it is named. Nothing here belongs to one provider.

export type SsoSettings = {
  /** The issuer: the address its discovery document stands under. */
  readonly url: string
  readonly clientId: string
  readonly clientSecret: string
}

/** What the browser keeps between the start of a sign-in and its end. */
export type Flow = { readonly state: string; readonly nonce: string; readonly verifier: string }

/** Who the SSO says someone is. */
export type Proved = {
  readonly subject: string
  readonly name: string | null
  /** Their address, when the SSO says it confirmed it. */
  readonly email: string | null
  /** What the SSO says in the claim that names them in its directory. */
  readonly inDirectory: string | null
  /** The names it gives them that it did not say it confirmed, such as an address. */
  readonly unconfirmed: readonly string[]
  /** The claims it gave, by name. */
  readonly claims: readonly string[]
  /** What asks the SSO again whether they still have access; `null` when it gave nothing for it. */
  readonly tokens: OAuthMaterial | null
}

/** The SSO did not answer, or not what it should: it says nothing about anyone. */
export class SsoUnreachable extends Error {}

/**
 * The SSO refused a question that is well made, without the word that means a person has no more
 * access. Some say so of someone who left, and it also happens when Wica itself is refused.
 */
export class SsoUnclear extends Error {}

/** The SSO refuses Wica itself, by its client identifier or its secret, whoever comes. */
export class SsoRefusesWica extends Error {}

/** What the SSO said of why it refused, and whether it is about Wica itself. */
const refusalOf = (
  status: number,
  {
    error,
    error_description: more,
  }: { readonly error?: unknown; readonly error_description?: unknown },
) => ({
  said: [error, more].map(text).filter(Boolean).join(', ').slice(0, 300) || `status ${status}`,
  ofWica: status === 401 || error === 'invalid_client' || error === 'unauthorized_client',
})

const TIMEOUT_MS = 10_000
const DISCOVERY_KEPT_MS = 60 * 60_000
/** Before it sends a browser there, Wica makes sure that the SSO answered this lately. */
const ANSWERED_MS = 10_000
/** Signatures only the provider can make: none made with a secret Wica shares. */
const ALGORITHMS = ['RS256', 'RS384', 'RS512', 'PS256', 'PS384', 'PS512', 'ES256', 'ES384', 'EdDSA']

type Metadata = {
  readonly issuer: string
  readonly authorization_endpoint: string
  readonly token_endpoint: string
  readonly jwks_uri: string
  readonly userinfo_endpoint?: string
  readonly scopes_supported?: readonly string[]
  readonly token_endpoint_auth_methods_supported?: readonly string[]
  readonly authorization_response_iss_parameter_supported?: boolean
}

type Tokens = {
  readonly id_token?: unknown
  readonly access_token?: unknown
  readonly refresh_token?: unknown
}

const bare = (url: string) => url.replace(/\/+$/u, '')
const text = (value: unknown) => (typeof value === 'string' && value !== '' ? value : null)
const formEncoded = (value: string) => new URLSearchParams([['', value]]).toString().slice(1)

const read = async (response: Response): Promise<Record<string, unknown>> => {
  const body = (await response.json().catch(() => null)) as unknown
  if (typeof body !== 'object' || body === null)
    throw new SsoUnreachable('the SSO answered no JSON')
  return body as Record<string, unknown>
}

const materialOf = (tokens: Tokens, refreshToken: string | null): OAuthMaterial | null => {
  const accessToken = text(tokens.access_token)
  return refreshToken === null || accessToken === null
    ? null
    : // It is asked again each time it is used: the answer is what matters, not the token.
      { kind: 'oauth', accessToken, refreshToken, expiresAt: new Date(0) }
}

export function ssoProvider(
  settings: SsoSettings,
  options: { readonly fetch: typeof fetch; readonly now: () => Date },
) {
  const { clientId, clientSecret } = settings
  // A Worker's own `fetch` runs only when it is called alone.
  const { fetch: ask, now } = options
  const url = bare(settings.url)
  let found: { readonly metadata: Metadata; readonly at: number } | null = null
  let keys: { readonly uri: string; readonly get: ReturnType<typeof createRemoteJWKSet> } | null =
    null

  /** Asks the SSO; a request it does not answer throws `SsoUnreachable`. */
  const send = async (to: string, init: RequestInit = {}): Promise<Response> => {
    try {
      // A provider answers at the address it names, so no answer sends the secret elsewhere.
      return await ask(to, {
        ...init,
        redirect: 'manual',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (cause) {
      throw new SsoUnreachable(`${new URL(to).host} did not answer`, { cause })
    }
  }
  async function discover(keptMs = DISCOVERY_KEPT_MS): Promise<Metadata> {
    const at = now().getTime()
    if (found !== null && at - found.at < keptMs) return found.metadata
    const response = await send(`${url}/.well-known/openid-configuration`)
    if (!response.ok) throw new SsoUnreachable(`the SSO describes itself with ${response.status}`)
    const metadata = (await read(response)) as Partial<Metadata>
    if (bare(metadata.issuer ?? '') !== url)
      throw new SsoUnreachable(`the SSO calls itself ${metadata.issuer}, not ${url}`)
    for (const name of ['authorization_endpoint', 'token_endpoint', 'jwks_uri'] as const)
      if (!safeAddress(metadata[name] ?? ''))
        throw new SsoUnreachable(`the SSO describes no ${name} in https`)
    // It receives what says who the person is, and is not in every document.
    if (!safeAddress(metadata.userinfo_endpoint ?? url))
      throw new SsoUnreachable('the SSO describes no userinfo_endpoint in https')
    found = { metadata: metadata as Metadata, at }
    return found.metadata
  }

  /** Asks the token endpoint, as the client. */
  async function token(grant: Record<string, string>): Promise<Response> {
    const { token_endpoint, token_endpoint_auth_methods_supported: ways } = await discover()
    // The document leaves out what it does not say, and `client_secret_basic` is then what it means.
    const basic = ways === undefined || ways.includes('client_secret_basic')
    return send(token_endpoint, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        accept: 'application/json',
        ...(basic
          ? {
              authorization: `Basic ${btoa(`${formEncoded(clientId)}:${formEncoded(clientSecret)}`)}`,
            }
          : {}),
      },
      body: new URLSearchParams({
        ...grant,
        ...(basic ? {} : { client_id: clientId, client_secret: clientSecret }),
      }).toString(),
    })
  }

  /** The claims of an ID token the SSO signed for this client. */
  async function claimsOf(idToken: string): Promise<JWTPayload> {
    const { issuer, jwks_uri } = await discover()
    if (keys?.uri !== jwks_uri)
      keys = {
        uri: jwks_uri,
        get: createRemoteJWKSet(new URL(jwks_uri), {
          [customFetch]: (to, init) => ask(to, init),
          timeoutDuration: TIMEOUT_MS,
        }),
      }
    const { payload } = await jwtVerify(idToken, keys.get, {
      issuer,
      audience: clientId,
      algorithms: ALGORITHMS,
      clockTolerance: 60,
      currentDate: now(),
      requiredClaims: ['sub', 'exp', 'iat'],
    })
    const shared = Array.isArray(payload.aud) && payload.aud.length > 1
    if ((shared || payload.azp !== undefined) && payload.azp !== clientId)
      throw new Error('the ID token was given to another client')
    return payload
  }
  const offline = (metadata: Metadata) =>
    metadata.scopes_supported?.includes('offline_access') === true

  return {
    /**
     * Asks it now what a sign-in asks, with a code nobody was given: it then refuses the code alone
     * when it takes Wica. Throws `SsoUnreachable` or `SsoRefusesWica` when nobody can come in.
     */
    async ready(redirectUri: string): Promise<void> {
      await discover(ANSWERED_MS)
      const response = await token({
        grant_type: 'authorization_code',
        code: 'none-wica-only-asks-whether-it-is-known',
        redirect_uri: redirectUri,
        code_verifier: 'x'.repeat(43),
      })
      if (response.status >= 500) throw new SsoUnreachable(`the SSO answered ${response.status}`)
      const { said: why, ofWica } = refusalOf(response.status, await read(response))
      if (ofWica) throw new SsoRefusesWica(why)
    },

    /** The address to send the browser to. */
    async start(flow: Flow, redirectUri: string): Promise<string> {
      const metadata = await discover(ANSWERED_MS)
      const to = new URL(metadata.authorization_endpoint)
      const asked = {
        response_type: 'code',
        client_id: clientId,
        redirect_uri: redirectUri,
        scope: [
          'openid',
          'profile',
          'email',
          ...(offline(metadata) ? ['offline_access'] : []),
        ].join(' '),
        state: flow.state,
        nonce: flow.nonce,
        code_challenge: await pkceChallenge(flow.verifier),
        code_challenge_method: 'S256',
      }
      for (const [name, value] of Object.entries(asked)) to.searchParams.set(name, value)
      return to.href
    },

    /**
     * Whom the SSO sent back with `answer`; throws when the answer proves nobody. `claim` is the one
     * that names them in its directory.
     */
    async finish(
      answer: URLSearchParams,
      flow: Flow,
      redirectUri: string,
      claim: string,
    ): Promise<Proved> {
      const metadata = await discover()
      const iss = answer.get('iss')
      if (
        iss === null
          ? metadata.authorization_response_iss_parameter_supported
          : iss !== metadata.issuer
      )
        throw new Error('the answer comes from another provider')
      const code = answer.get('code')
      if (!code) {
        // Anyone can write this address, and an administrator reads the word: only a word passes.
        const word = /^\w{1,60}$/u.exec(answer.get('error') ?? '')?.[0] ?? 'no reason'
        throw new Error(`the SSO gave no code: ${word}`)
      }
      const response = await token({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        code_verifier: flow.verifier,
      })
      if (response.status >= 500) throw new SsoUnreachable(`the SSO answered ${response.status}`)
      const tokens = (await read(response)) as Tokens & {
        readonly error?: unknown
        readonly error_description?: unknown
      }
      if (!response.ok) {
        // Whoever runs Wica reads there what to change at the SSO.
        const { said: why, ofWica } = refusalOf(response.status, tokens)
        throw new (ofWica ? SsoRefusesWica : Error)(`the SSO refused the code: ${why}`)
      }
      const idToken = text(tokens.id_token)
      if (idToken === null) throw new Error('the SSO gave no ID token')
      const claims = await claimsOf(idToken)
      if (claims.nonce !== flow.nonce) throw new Error('the ID token answers another sign-in')
      const subject = String(claims.sub)
      const said: Record<string, unknown>[] = [claims]
      const accessToken = text(tokens.access_token)
      const whole =
        text(claims.name) &&
        text(claims.email) &&
        claims.email_verified !== undefined &&
        text(claims[claim])
      if (!whole && metadata.userinfo_endpoint && accessToken !== null) {
        const info = await send(metadata.userinfo_endpoint, {
          headers: { authorization: `Bearer ${accessToken}`, accept: 'application/json' },
        })
        // Without it the person still comes in, with what the ID token says.
        const more = info.ok ? await read(info) : null
        // Another subject would lend someone else's name and address.
        if (more !== null && more.sub === subject) said.push(more)
      }
      const first = (name: string) =>
        said.map((it) => text(it[name])).find((it) => it !== null) ?? null
      // An address and whether it is confirmed are read from the same place.
      const confirmed = said.find(
        (it) =>
          text(it.email) !== null && (it.email_verified === true || it.email_verified === 'true'),
      )
      return {
        subject,
        name: first('name') ?? first('preferred_username') ?? first('email'),
        email: text(confirmed?.email)?.toLowerCase() ?? null,
        inDirectory: first(claim),
        unconfirmed: ['email', 'preferred_username', 'upn'].flatMap((name) => first(name) ?? []),
        claims: [...new Set(said.flatMap((it) => Object.keys(it)))],
        // One that ends with the sign-in at the SSO would tell that the person signed out there,
        // not that they left.
        tokens: offline(metadata) ? materialOf(tokens, text(tokens.refresh_token)) : null,
      }
    },

    /**
     * Asks whether `subject` still has access. Throws `RefreshRefused` when the SSO says no,
     * `SsoUnclear` when its no may be about something else, and anything else when it says nothing: a
     * client it no longer takes is no word about a person.
     */
    async again(current: OAuthMaterial, subject: string): Promise<OAuthMaterial> {
      if (current.refreshToken === null) throw new Error('there is nothing to ask with')
      const response = await token({
        grant_type: 'refresh_token',
        refresh_token: current.refreshToken,
      })
      const tokens = (await read(response)) as Tokens & { readonly error?: unknown }
      if (!response.ok) {
        if (response.status < 500 && tokens.error === 'invalid_grant')
          throw new RefreshRefused('the SSO refuses this person')
        if (response.status < 500 && tokens.error === 'invalid_request')
          throw new SsoUnclear('the SSO refuses to answer about this person')
        throw new SsoUnreachable(`the SSO answered ${response.status}`)
      }
      const idToken = text(tokens.id_token)
      if (idToken !== null && (await claimsOf(idToken)).sub !== subject)
        throw new Error('the SSO answered for someone else')
      const next = materialOf(tokens, text(tokens.refresh_token) ?? current.refreshToken)
      if (next === null) throw new SsoUnreachable('the SSO gave no token')
      return next
    },
  }
}
