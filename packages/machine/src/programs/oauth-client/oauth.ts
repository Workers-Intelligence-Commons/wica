// Signing a program of this computer, such as the command line, in to a remote server with Wica's
// OAuth 2.1 server (ADR 0016): the program registers itself as a public client, unless Wica knows it already, opens Wica in
// the browser, and receives the answer at a local address on this machine (RFC 8252), with PKCE.
// A computer whose browser is elsewhere, such as a server reached over SSH, cannot receive that
// answer: there the browser comes back to a page of Wica that shows the code, and the person
// pastes it into the program. PKCE keeps the code useless to anyone but this program.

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
  /** Something answered at the address, but not as Wica does, such as a proxy whose Wica is down. */
  | { readonly _tag: 'NotWica'; readonly step: string; readonly status: number }
  /** The person refused in the browser, or the browser came back with an error. */
  | { readonly _tag: 'AccessDenied'; readonly error: string }
  /** The person stopped the sign-in. */
  | { readonly _tag: 'Cancelled' }
  /** No answer came from the browser in time. */
  | { readonly _tag: 'TimedOut'; readonly afterMs: number }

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

const post = (
  url: string,
  body: Record<string, string> | Record<string, unknown>,
  form: boolean,
  step: string,
  fetcher: typeof fetch,
) =>
  ask(
    url,
    {
      method: 'POST',
      ...(form
        ? { body: new URLSearchParams(body as Record<string, string>) }
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    },
    step,
    fetcher,
  )

/** Sends a request of the sign-in to Wica, whose every answer is a JSON object. */
async function ask(
  url: string,
  init: RequestInit,
  step: string,
  fetcher: typeof fetch,
): Promise<Result<Record<string, unknown>>> {
  let response: Response
  try {
    response = await fetcher(url, init)
  } catch (cause) {
    return { ok: false, failure: { _tag: 'WicaUnreachable', cause } }
  }
  const parsed: unknown = await response.json().catch(() => null)
  // An answer that is no JSON object, such as a proxy's error page, did not come from Wica.
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
    return { ok: false, failure: { _tag: 'NotWica', step, status: response.status } }
  const answer = parsed as Record<string, unknown>
  if (!response.ok) {
    if (typeof answer.error !== 'string')
      return { ok: false, failure: { _tag: 'NotWica', step, status: response.status } }
    return { ok: false, failure: { _tag: 'WicaRefused', step, error: answer.error } }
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
  /**
   * Who signs in: a program that registers itself, under the name Wica shows the person when it
   * asks them to approve, or one Wica already knows, by its identifier.
   */
  readonly client: { readonly name: string } | { readonly id: string }
  /** Shows the address to the person, for when no browser opens. */
  readonly show: (url: string) => void
  /**
   * How the answer comes back. `browser` opens the address in this computer's browser, which
   * comes back to a local address. `paste` has the person open the address anywhere: Wica's page
   * `page` shows the code, which `read` gets from the person, or `null` when they gave none.
   */
  readonly answer:
    | { readonly kind: 'browser'; readonly openBrowser: (url: string) => Promise<boolean> }
    | {
        readonly kind: 'paste'
        /** Wica's page that shows the code, as a path such as `/sign-in/code`. */
        readonly page: string
        readonly read: (signal: AbortSignal) => Promise<string | null>
      }
  /** How long to wait for the answer; 10 minutes, as long as Wica keeps the request, by default. */
  readonly timeoutMs?: number
  readonly fetch?: typeof fetch
  readonly now?: () => number
  readonly signal?: AbortSignal
}

/** How long Wica keeps a request for the person to decide. */
export const SIGN_IN_TIMEOUT_MS = 10 * 60_000

export async function signIn(options: SignInOptions): Promise<Result<WicaTokens>> {
  const fetcher = options.fetch ?? fetch
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? SIGN_IN_TIMEOUT_MS
  const { answer } = options
  const local = answer.kind === 'browser' ? await listenOnce() : null
  const redirectUri = local
    ? local.address
    : endpoint(options.wica, answer.kind === 'paste' ? answer.page : '/')
  // Ends the wait for the answer: the person's stop, or the time out.
  const waiting = new AbortController()
  const stop = () => waiting.abort()
  options.signal?.addEventListener('abort', stop, { once: true })
  const timer = setTimeout(stop, timeoutMs)
  try {
    let clientId: string
    if ('id' in options.client) {
      clientId = options.client.id
      // Nothing to register, yet the browser must not open on an address that is not Wica's.
      const metadata = endpoint(options.wica, '/.well-known/oauth-authorization-server')
      const found = await ask(metadata, {}, 'register', fetcher)
      if (!found.ok) return found
    } else {
      const registered = await post(
        endpoint(options.wica, '/oauth/register'),
        {
          client_name: options.client.name,
          redirect_uris: [redirectUri],
          token_endpoint_auth_method: 'none',
        },
        false,
        'register',
        fetcher,
      )
      if (!registered.ok) return registered
      clientId = String(registered.value.client_id)
    }
    const verifier = randomText()
    const state = randomText()
    const authorize = new URL(endpoint(options.wica, '/oauth/authorize'))
    for (const [key, value] of Object.entries({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: await challengeOf(verifier),
      code_challenge_method: 'S256',
      state,
    })) {
      authorize.searchParams.set(key, value)
    }
    options.show(authorize.href)

    const ended = new Promise<null>((resolve) => {
      if (waiting.signal.aborted) resolve(null)
      waiting.signal.addEventListener('abort', () => resolve(null), { once: true })
    })
    let code: string
    if (answer.kind === 'browser' && local) {
      await answer.openBrowser(authorize.href).catch(() => false)
      const callback = await Promise.race([local.answer, ended])
      if (callback === null) return { ok: false, failure: endedFailure(options.signal, timeoutMs) }
      if (callback.state !== state || callback.code === null) {
        return {
          ok: false,
          failure: { _tag: 'AccessDenied', error: callback.error ?? 'invalid_state' },
        }
      }
      code = callback.code
    } else if (answer.kind === 'paste') {
      const pasted = await Promise.race([answer.read(waiting.signal), ended])
      if (waiting.signal.aborted)
        return { ok: false, failure: endedFailure(options.signal, timeoutMs) }
      if (pasted === null || pasted.trim() === '')
        return { ok: false, failure: { _tag: 'AccessDenied', error: 'no_code' } }
      code = pasted.trim()
    } else throw new Error('no way to receive the answer')
    const issued = await post(
      endpoint(options.wica, '/oauth/token'),
      {
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        client_id: clientId,
        redirect_uri: redirectUri,
      },
      true,
      'token',
      fetcher,
    )
    if (!issued.ok) return issued
    return { ok: true, value: tokensOf(clientId, issued.value, now()) }
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener('abort', stop)
    local?.server.close()
  }
}

/** Why the wait ended without an answer: the person stopped it, or the time ran out. */
const endedFailure = (signal: AbortSignal | undefined, timeoutMs: number): SignInFailure =>
  signal?.aborted ? { _tag: 'Cancelled' } : { _tag: 'TimedOut', afterMs: timeoutMs }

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
