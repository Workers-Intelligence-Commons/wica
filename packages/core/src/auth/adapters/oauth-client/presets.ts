import { importPKCS8, type JWTPayload, SignJWT } from 'jose'
import type { SignInMethod } from '../../port.ts'
import { claimedMemberships, claimsProfile, oauthClientMethod } from './method.ts'

// The providers an operator turns on by their client credentials alone, and any OIDC issuer.

type Client = {
  readonly clientId: string
  readonly clientSecret: string
  /** The method's id, which names its identities; each preset has a default. */
  readonly id?: string
  readonly label?: string
  readonly fetch?: typeof fetch
}

type Discovery = {
  issuer: string
  authorization_endpoint: string
  token_endpoint: string
  jwks_uri: string
}

/** Any OIDC issuer, configured from its discovery document. */
export function oidcSignIn(options: {
  readonly id: string
  readonly label: string
  readonly issuer: string
  readonly clientId: string
  readonly clientSecret?: string
  readonly scope?: string
  /**
   * The claim that lists the person's organizations, and the one that gives their roles, read at
   * each sign-in (ADR 0030); absent, the sign-in gives no membership.
   */
  readonly orgsClaim?: string
  readonly rolesClaim?: string
  readonly fetch?: typeof fetch
}): SignInMethod {
  const f = options.fetch ?? fetch
  const { orgsClaim, rolesClaim } = options
  let discovery: Promise<Discovery> | undefined
  const discover = async () => {
    const response = await f(
      `${options.issuer.replace(/\/$/, '')}/.well-known/openid-configuration`,
    )
    if (!response.ok) throw new Error(`OIDC discovery failed (${response.status})`)
    return (await response.json()) as Discovery
  }
  return oauthClientMethod(options.id, options.label, async () => {
    discovery ??= discover().catch((error: unknown) => {
      discovery = undefined
      throw error
    })
    const found = await discovery
    return {
      clientId: options.clientId,
      ...(options.clientSecret === undefined ? {} : { clientSecret: options.clientSecret }),
      scope: options.scope ?? 'openid profile email',
      authorizationEndpoint: found.authorization_endpoint,
      tokenEndpoint: found.token_endpoint,
      identity: {
        kind: 'id-token',
        jwksUri: found.jwks_uri,
        issuer: found.issuer,
        ...(orgsClaim === undefined
          ? {}
          : {
              profile: (claims: JWTPayload) => {
                const organizations = claimedMemberships(claims, orgsClaim, rolesClaim)
                return {
                  ...claimsProfile(claims),
                  ...(organizations === undefined ? {} : { organizations }),
                }
              },
            }),
      },
      fetch: f,
    }
  })
}

export function googleSignIn(options: Client): SignInMethod {
  return oauthClientMethod(options.id ?? 'google', options.label ?? 'Google', async () => ({
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    scope: 'openid profile email',
    authorizationEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    identity: {
      kind: 'id-token',
      jwksUri: 'https://www.googleapis.com/oauth2/v3/certs',
      issuer: 'https://accounts.google.com',
    },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  }))
}

/**
 * Microsoft Entra ID. With the `common`, `organizations` or `consumers` tenant, the ID token names
 * the person's own tenant as issuer; with a tenant id, only that tenant signs people in.
 */
export function microsoftSignIn(options: Client & { readonly tenant?: string }): SignInMethod {
  const tenant = options.tenant ?? 'common'
  const shared = ['common', 'organizations', 'consumers'].includes(tenant)
  const base = `https://login.microsoftonline.com/${tenant}`
  return oauthClientMethod(options.id ?? 'microsoft', options.label ?? 'Microsoft', async () => ({
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    scope: 'openid profile email',
    authorizationEndpoint: `${base}/oauth2/v2.0/authorize`,
    tokenEndpoint: `${base}/oauth2/v2.0/token`,
    identity: {
      kind: 'id-token',
      jwksUri: `${base}/discovery/v2.0/keys`,
      issuer: (claims) =>
        typeof claims.tid === 'string' &&
        (shared || claims.tid === tenant) &&
        claims.iss === `https://login.microsoftonline.com/${claims.tid}/v2.0`,
    },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  }))
}

/**
 * Sign in with Apple. Its client secret is a JWT Wica signs with the key Apple gave, and Apple
 * sends the person's name, on the first sign-in only, beside the ID token.
 */
export function appleSignIn(options: {
  /** The Services ID. */
  readonly clientId: string
  readonly teamId: string
  readonly keyId: string
  /** The `.p8` key, in PKCS #8 PEM. */
  readonly privateKey: string
  readonly id?: string
  readonly label?: string
  readonly fetch?: typeof fetch
  readonly now?: () => Date
}): SignInMethod {
  const now = options.now ?? (() => new Date())
  const clientSecret = async () => {
    const issuedAt = Math.floor(now().getTime() / 1000)
    return new SignJWT({})
      .setProtectedHeader({ alg: 'ES256', kid: options.keyId })
      .setIssuer(options.teamId)
      .setSubject(options.clientId)
      .setAudience('https://appleid.apple.com')
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + 300)
      .sign(await importPKCS8(options.privateKey, 'ES256'))
  }
  return oauthClientMethod(options.id ?? 'apple', options.label ?? 'Apple', async () => ({
    clientId: options.clientId,
    clientSecret,
    scope: 'name email',
    responseMode: 'form_post',
    authorizationEndpoint: 'https://appleid.apple.com/auth/authorize',
    tokenEndpoint: 'https://appleid.apple.com/auth/token',
    identity: {
      kind: 'id-token',
      jwksUri: 'https://appleid.apple.com/auth/keys',
      issuer: 'https://appleid.apple.com',
      profile: (claims, form) => {
        const fallback = claimsProfile(claims)
        try {
          const user = JSON.parse(form.get('user') ?? '') as {
            name?: { firstName?: string; lastName?: string }
          }
          const name = [user.name?.firstName, user.name?.lastName].filter(Boolean).join(' ')
          return name === '' ? fallback : { ...fallback, name }
        } catch {
          return fallback
        }
      },
    },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  }))
}

/** GitHub, which is OAuth without OIDC: the person comes from its user endpoint. */
export function githubSignIn(options: Client): SignInMethod {
  return oauthClientMethod(options.id ?? 'github', options.label ?? 'GitHub', async () => ({
    clientId: options.clientId,
    clientSecret: options.clientSecret,
    scope: 'read:user',
    authorizationEndpoint: 'https://github.com/login/oauth/authorize',
    tokenEndpoint: 'https://github.com/login/oauth/access_token',
    identity: {
      kind: 'user-endpoint',
      url: 'https://api.github.com/user',
      profile: (user) => ({
        subject: String(user.id),
        name:
          (typeof user.name === 'string' && user.name) ||
          (typeof user.login === 'string' && user.login) ||
          String(user.id),
      }),
    },
    ...(options.fetch ? { fetch: options.fetch } : {}),
  }))
}
