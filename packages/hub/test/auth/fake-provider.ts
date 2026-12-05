import { exportJWK, generateKeyPair, type JWTPayload, SignJWT } from 'jose'
import { pkceChallenge } from '../../src/auth/tokens.ts'
import type { Site } from './harness.ts'

/** The people of a fake provider. Both share one email address, which must never join them. */
export const PEOPLE = {
  ada: { id: 1, sub: 'sub-ada', name: 'Ada', login: 'ada' },
  bob: { id: 2, sub: 'sub-bob', name: 'Bob', login: 'bob' },
} as const

export type Who = keyof typeof PEOPLE | 'forger'

/**
 * An OAuth provider on every host it is given: OIDC discovery, authorization (the person is chosen
 * with `who=` in the address), token, keys and a GitHub-like user endpoint. `forger` gets an ID
 * token signed with a key the provider never published.
 */
export async function fakeProvider(options: {
  readonly issuer: string
  readonly clientId: string
  readonly claims?: (who: Who) => JWTPayload
}): Promise<Site> {
  const keys = await generateKeyPair('RS256')
  const forged = await generateKeyPair('RS256')
  const jwk = { ...(await exportJWK(keys.publicKey)), kid: 'k1', alg: 'RS256', use: 'sig' }
  const codes = new Map<string, { who: Who; nonce: string; challenge: string; redirect: string }>()

  return async (request) => {
    const url = new URL(request.url)
    if (url.pathname.endsWith('/.well-known/openid-configuration')) {
      return Response.json({
        issuer: options.issuer,
        authorization_endpoint: `${options.issuer}/authorize`,
        token_endpoint: `${options.issuer}/token`,
        jwks_uri: `${options.issuer}/jwks`,
      })
    }
    if (request.method === 'GET' && url.searchParams.get('response_type') === 'code') {
      const params = url.searchParams
      if (params.get('client_id') !== options.clientId)
        return new Response('bad client', { status: 400 })
      const code = crypto.randomUUID()
      codes.set(code, {
        who: (params.get('who') as Who | null) ?? 'ada',
        nonce: params.get('nonce') ?? '',
        challenge: params.get('code_challenge') ?? '',
        redirect: params.get('redirect_uri') ?? '',
      })
      const back = new URL(params.get('redirect_uri') ?? '')
      back.searchParams.set('code', code)
      back.searchParams.set('state', params.get('state') ?? '')
      if (params.get('response_mode') === 'form_post') {
        // The browser would post this form to the hub from the provider's site.
        return Response.json({
          action: `${back.origin}${back.pathname}`,
          form: Object.fromEntries(back.searchParams),
        })
      }
      return Response.redirect(back.href, 302)
    }
    if (request.method === 'POST') {
      const form = await request.formData()
      const grant = codes.get(String(form.get('code')))
      codes.delete(String(form.get('code')))
      if (
        grant === undefined ||
        form.get('client_id') !== options.clientId ||
        form.get('redirect_uri') !== grant.redirect ||
        (await pkceChallenge(String(form.get('code_verifier')))) !== grant.challenge
      ) {
        return Response.json({ error: 'invalid_grant' }, { status: 400 })
      }
      const person = grant.who === 'forger' ? PEOPLE.ada : PEOPLE[grant.who]
      const now = Math.floor(Date.now() / 1000)
      const idToken = await new SignJWT({
        iss: options.issuer,
        sub: person.sub,
        aud: options.clientId,
        nonce: grant.nonce,
        name: person.name,
        email: 'shared@example.com',
        ...options.claims?.(grant.who),
      })
        .setProtectedHeader({ alg: 'RS256', kid: 'k1' })
        .setIssuedAt(now)
        .setExpirationTime(now + 300)
        .sign(grant.who === 'forger' ? forged.privateKey : keys.privateKey)
      return Response.json({
        access_token: `at-${grant.who}`,
        token_type: 'Bearer',
        id_token: idToken,
      })
    }
    if (/jwks|certs|keys/.test(url.pathname)) return Response.json({ keys: [jwk] })
    if (url.pathname === '/user') {
      const token = request.headers.get('authorization')?.replace('Bearer at-', '')
      if (token === 'ada' || token === 'bob') {
        const { id, login, name } = PEOPLE[token]
        return Response.json({ id, login, name, email: 'shared@example.com' })
      }
      return Response.json({ message: 'Bad credentials' }, { status: 401 })
    }
    return new Response('not found', { status: 404 })
  }
}

/** A `fetch` that sends each request to the site of its host. */
export const fetchFrom = (sites: Record<string, Site>): typeof fetch =>
  (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init)
    const site = sites[new URL(request.url).host]
    if (site === undefined) throw new Error(`no fake site for ${request.url}`)
    return site(request)
  }) as typeof fetch
