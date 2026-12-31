import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose'
import { ssoSignIn } from '../../src/auth/adapters/sso/sign-in.ts'
import type { AuthStores, ScimSetting } from '../../src/auth/port.ts'
import { pkceChallenge } from '../../src/auth/tokens.ts'
import { lostAccess } from '../../src/auth/access.ts'
import { sqliteOrgStore } from '../../src/orgs/adapters/sqlite/store.ts'
import { ssoNotes } from '../../src/platform/sign-in.ts'
import { sqliteSettingStore } from '../../src/settings/adapters/sqlite/store.ts'
import { createInstanceSettings } from '../../src/settings/settings.ts'
import { environmentMasterKey } from '../../src/secrets/adapters/environment/master-key.ts'
import { createSecrets } from '../../src/secrets/secrets.ts'
import { sqliteSecretStore } from '../../src/secrets/adapters/sqlite/store.ts'
import type { SqliteDatabase } from '../../src/storage.ts'
import type { Browser } from '../../src/auth/conformance.ts'
import type { Site } from './harness.ts'

export const SSO = 'https://sso.test'
export const SSO_SETTINGS = { url: SSO, clientId: 'wica', clientSecret: 'the/secret +' } as const

/** Someone the fake SSO knows, as it says it. */
export type Known = {
  sub: string
  name?: string
  email?: string
  email_verified?: boolean
  /** What else it says of them. */
  oid?: string
  preferred_username?: string
  /** The SSO took their access away. */
  gone?: boolean
}

export type FakeSso = Site & {
  readonly people: Record<string, Known>
  /** What the SSO does wrong or differently, which a test changes. */
  readonly does: {
    /** Answers nothing at all. */
    down: boolean
    /** Refuses Wica itself, as after its secret changed. */
    refusesClient: boolean
    /** Refuses every question about access with a word that says nothing of a person. */
    refusesRequests: boolean
    /** Says that of someone who left, as Zitadel does. */
    unclear: boolean
    /** Says the name and the address in `userinfo` only, as Zitadel does. */
    inUserinfo: boolean
    /** Gives refresh tokens for `offline_access`. */
    offline: boolean
    /** Signs with a key it never published. */
    forges: boolean
    /** Names its token endpoint without https. */
    plain: boolean
    /** Changes the claims of the ID token. */
    claims: JWTPayload
    /** Changes the address the browser goes back to. */
    back: (to: URL) => void
  }
  /** The refresh requests it answered. */
  readonly asked: string[]
}

/**
 * An OpenID Connect provider: discovery, authorization (the person is chosen with `who=` in the
 * address), token, keys and `userinfo`, with codes and refresh tokens that serve once.
 */
export async function fakeSso(now: () => Date, issuer = SSO): Promise<FakeSso> {
  const keys = await generateKeyPair('RS256')
  const forged = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
  const codes = new Map<string, { who: string; nonce: string; challenge: string; to: string }>()
  const refresh = new Map<string, string>()
  const access = new Map<string, string>()
  const people: Record<string, Known> = {
    ada: { sub: 'sub-ada', name: 'Ada', email: 'ada@example.org', email_verified: true },
    bob: { sub: 'sub-bob', name: 'Bob', email: 'bob@example.org', email_verified: true },
  }
  const does: FakeSso['does'] = {
    down: false,
    refusesClient: false,
    refusesRequests: false,
    unclear: false,
    inUserinfo: false,
    offline: true,
    forges: false,
    plain: false,
    claims: {},
    back: () => {},
  }
  const asked: string[] = []
  const basic = `Basic ${btoa(`${SSO_SETTINGS.clientId}:the%2Fsecret+%2B`)}`

  const answer = async (request: Request): Promise<Response> => {
    if (does.down) throw new TypeError('connection refused')
    const url = new URL(request.url)
    if (url.pathname.endsWith('/.well-known/openid-configuration'))
      return Response.json({
        issuer,
        authorization_endpoint: `${issuer}/authorize`,
        token_endpoint: `${does.plain ? issuer.replace('https:', 'http:') : issuer}/token`,
        jwks_uri: `${issuer}/keys`,
        userinfo_endpoint: `${issuer}/userinfo`,
        scopes_supported: ['openid', ...(does.offline ? ['offline_access'] : [])],
      })
    if (url.pathname === '/keys') return Response.json({ keys: [jwk] })
    if (url.pathname === '/authorize') {
      const said = url.searchParams
      const to = new URL(said.get('redirect_uri') ?? '')
      const code = crypto.randomUUID()
      codes.set(code, {
        who: said.get('who') ?? 'ada',
        nonce: said.get('nonce') ?? '',
        challenge: said.get('code_challenge') ?? '',
        to: to.href,
      })
      to.searchParams.set('code', code)
      to.searchParams.set('state', said.get('state') ?? '')
      to.searchParams.set('iss', issuer)
      does.back(to)
      return new Response(null, { status: 302, headers: { location: to.href } })
    }
    if (url.pathname === '/userinfo') {
      const who = access.get(request.headers.get('authorization')?.replace('Bearer ', '') ?? '')
      return who === undefined
        ? new Response(null, { status: 401 })
        : Response.json({ ...people[who], gone: undefined })
    }
    if (url.pathname !== '/token') return new Response('not found', { status: 404 })
    const form = new URLSearchParams(await request.text())
    if (does.refusesClient || request.headers.get('authorization') !== basic)
      return Response.json({ error: 'invalid_client' }, { status: 401 })
    const unclear = Response.json({ error: 'invalid_request' }, { status: 400 })
    const refused = Response.json({ error: 'invalid_grant' }, { status: 400 })
    let who: string | undefined
    let nonce: string | undefined
    if (form.get('grant_type') === 'refresh_token') {
      const token = String(form.get('refresh_token'))
      if (does.refusesRequests) return unclear
      who = refresh.get(token)
      if (does.unclear && people[who ?? '']?.gone) return unclear
      refresh.delete(token)
      if (who !== undefined) asked.push(who)
    } else {
      const code = String(form.get('code'))
      const grant = codes.get(code)
      codes.delete(code)
      const verifier = String(form.get('code_verifier'))
      if (
        grant === undefined ||
        form.get('redirect_uri') !== grant.to ||
        (await pkceChallenge(verifier)) !== grant.challenge
      )
        return refused
      ;({ who, nonce } = grant)
    }
    const person = who === undefined ? undefined : people[who]
    if (who === undefined || person === undefined || person.gone) return refused
    const { gone: _, ...claims } = does.inUserinfo ? { sub: person.sub } : person
    const at = Math.floor(now().getTime() / 1000)
    const idToken = await new SignJWT({
      iss: issuer,
      aud: SSO_SETTINGS.clientId,
      ...(nonce === undefined ? {} : { nonce }),
      ...claims,
      exp: at + 300,
      ...does.claims,
    } as JWTPayload)
      .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
      .setIssuedAt(at)
      .sign(does.forges ? forged.privateKey : keys.privateKey)
    const [accessToken, refreshToken] = [crypto.randomUUID(), crypto.randomUUID()]
    access.set(accessToken, who)
    if (does.offline) refresh.set(refreshToken, who)
    return Response.json({
      access_token: accessToken,
      token_type: 'Bearer',
      id_token: idToken,
      ...(does.offline ? { refresh_token: refreshToken } : {}),
    })
  }
  return Object.assign(answer, { people, does, asked })
}

/** A `fetch` that sends each request to the site of its host. */
export const fetchFrom = (sites: Record<string, Site>): typeof fetch =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const site = sites[new URL(request.url).host]
    if (site === undefined) throw new Error(`no fake site for ${request.url}`)
    return site(request)
  }) as typeof fetch

export const testKey = () => environmentMasterKey({ current: btoa('k'.repeat(32)) })

/** The real way in through an SSO, over the fake one. */
export const throughSso =
  (
    sso: Site,
    wicaUrl: string,
    url: string = SSO,
    directory: () => ScimSetting | null = () => null,
  ) =>
  (stores: AuthStores, db: SqliteDatabase, now: () => Date) =>
    ssoSignIn({
      settings: { ...SSO_SETTINGS, url },
      stores,
      secrets: createSecrets({ store: sqliteSecretStore(db), masterKey: testKey(), now }),
      now,
      wicaUrl,
      fetch: fetchFrom({ [new URL(url).host]: sso }),
      directory,
      interfaceAddress: wicaUrl,
      administrators: () =>
        sqliteOrgStore(db, undefined, lostAccess(stores.people)).instanceAdmins(),
      notes: ssoNotes(createInstanceSettings({ store: sqliteSettingStore(db), now })),
    })

/**
 * Comes in as `who` through the SSO, in `browser`; the last answer of Wica. `from` is where the
 * browser starts, at Wica or already at the SSO.
 */
export async function enterBySso(browser: Browser, wicaUrl: string, who: string, from?: string) {
  const start = new URL(from ?? `${wicaUrl}/auth/sso/start`)
  const started = start.pathname === '/authorize' ? null : await browser.fetch(new Request(start))
  const authorize = started === null ? start : new URL(started.headers.get('location') ?? '')
  authorize.searchParams.set('who', who)
  const back = await browser.fetch(new Request(authorize))
  return browser.fetch(new Request(back.headers.get('location') ?? ''))
}
