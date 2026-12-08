// Signing a program of this computer, such as the command line, in to a remote server with Wica's
// OAuth 2.1 server (ADR 0016): the program registers itself as a public client, opens Wica in
// the browser, and receives the answer at a local address on this machine (RFC 8252), with PKCE.

import { createServer, type Server } from 'node:http'

export type WicaTokens = {
  readonly clientId: string
  readonly accessToken: string
  readonly refreshToken: string
  /** When the access token expires, in milliseconds since the epoch. */
  readonly expiresAt: number
}

export type SignInFailure =
  | { readonly _tag: 'WicaUnreachable'; readonly cause: unknown }
  | { readonly _tag: 'WicaRefused'; readonly step: string; readonly error: string }
  /** The person refused in the browser, or the browser came back with an error. */
  | { readonly _tag: 'AccessDenied'; readonly error: string }
  | { readonly _tag: 'Cancelled' }

type Result<A> = { ok: true; value: A } | { ok: false; failure: SignInFailure }

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')

const randomText = () => base64Url(crypto.getRandomValues(new Uint8Array(32)))

const challengeOf = async (verifier: string) =>
  base64Url(
    new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))),
  )

const endpoint = (wica: string, path: string) => new URL(path, wica).href

async function post(
  url: string,
  body: Record<string, string> | Record<string, unknown>,
  form: boolean,
  step: string,
  fetcher: typeof fetch,
): Promise<Result<Record<string, unknown>>> {
  let response: Response
  try {
    response = await fetcher(url, {
      method: 'POST',
      ...(form
        ? { body: new URLSearchParams(body as Record<string, string>) }
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    })
  } catch (cause) {
    return { ok: false, failure: { _tag: 'WicaUnreachable', cause } }
  }
  const answer = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok) {
    return {
      ok: false,
      failure: { _tag: 'WicaRefused', step, error: String(answer.error ?? response.status) },
    }
  }
  return { ok: true, value: answer }
}

const tokensOf = (clientId: string, answer: Record<string, unknown>, now: number): WicaTokens => ({
  clientId,
  accessToken: String(answer.access_token),
  refreshToken: String(answer.refresh_token),
  expiresAt: now + Number(answer.expires_in ?? 0) * 1000,
})

type Callback = { code: string | null; state: string | null; error: string | null }

/** A local server that receives the browser once, at an address only this run knows. */
function listenOnce(): Promise<{ server: Server; address: string; answer: Promise<Callback> }> {
  const path = `/wica-sign-in/${randomText()}`
  const { promise: answer, resolve: receive } = Promise.withResolvers<Callback>()
  return new Promise((resolve, reject) => {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1')
      if (url.pathname !== path) {
        response.writeHead(404).end()
        return
      }
      const error = url.searchParams.get('error')
      response
        .writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        .end(
          `<!doctype html><title>Wica</title><p>${
            error === null
              ? 'Signed in. You can close this tab.'
              : 'The sign-in did not complete. You can close this tab.'
          }</p>`,
        )
      receive({ code: url.searchParams.get('code'), state: url.searchParams.get('state'), error })
    })
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'string') return reject(new Error('no local port'))
      resolve({ server, address: `http://127.0.0.1:${address.port}${path}`, answer })
    })
  })
}

export type SignInOptions = {
  /** Wica's address, such as `https://wica.example`. */
  readonly wica: string
  /** The name Wica shows the person when it asks them to approve, such as `Wica command line`. */
  readonly clientName: string
  /** Shows the address to the person, for when no browser opens. */
  readonly show: (url: string) => void
  /** Opens the address in the person's browser. */
  readonly openBrowser: (url: string) => Promise<boolean>
  readonly fetch?: typeof fetch
  readonly now?: () => number
  readonly signal?: AbortSignal
}

export async function signIn(options: SignInOptions): Promise<Result<WicaTokens>> {
  const fetcher = options.fetch ?? fetch
  const now = options.now ?? Date.now
  const local = await listenOnce()
  try {
    const registered = await post(
      endpoint(options.wica, '/oauth/register'),
      {
        client_name: options.clientName,
        redirect_uris: [local.address],
        token_endpoint_auth_method: 'none',
      },
      false,
      'register',
      fetcher,
    )
    if (!registered.ok) return registered
    const clientId = String(registered.value.client_id)
    const verifier = randomText()
    const state = randomText()
    const authorize = new URL(endpoint(options.wica, '/oauth/authorize'))
    for (const [key, value] of Object.entries({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: local.address,
      code_challenge: await challengeOf(verifier),
      code_challenge_method: 'S256',
      state,
    })) {
      authorize.searchParams.set(key, value)
    }
    options.show(authorize.href)
    await options.openBrowser(authorize.href).catch(() => false)

    const cancelled = new Promise<null>((resolve) => {
      if (options.signal?.aborted) resolve(null)
      options.signal?.addEventListener('abort', () => resolve(null), { once: true })
    })
    const callback = await Promise.race([local.answer, cancelled])
    if (callback === null) return { ok: false, failure: { _tag: 'Cancelled' } }
    if (callback.state !== state || callback.code === null) {
      return {
        ok: false,
        failure: { _tag: 'AccessDenied', error: callback.error ?? 'invalid_state' },
      }
    }
    const issued = await post(
      endpoint(options.wica, '/oauth/token'),
      {
        grant_type: 'authorization_code',
        code: callback.code,
        code_verifier: verifier,
        client_id: clientId,
        redirect_uri: local.address,
      },
      true,
      'token',
      fetcher,
    )
    if (!issued.ok) return issued
    return { ok: true, value: tokensOf(clientId, issued.value, now()) }
  } finally {
    local.server.close()
  }
}

/** New tokens for `tokens`; Wica rotates the refresh token at each use. */
export async function refresh(
  wica: string,
  tokens: WicaTokens,
  options: { fetch?: typeof fetch; now?: () => number } = {},
): Promise<Result<WicaTokens>> {
  const issued = await post(
    endpoint(wica, '/oauth/token'),
    { grant_type: 'refresh_token', refresh_token: tokens.refreshToken, client_id: tokens.clientId },
    true,
    'refresh',
    options.fetch ?? fetch,
  )
  if (!issued.ok) return issued
  return { ok: true, value: tokensOf(tokens.clientId, issued.value, (options.now ?? Date.now)()) }
}
