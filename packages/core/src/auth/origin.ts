// What Wica accepts from another origin than its own: the guard against requests another site makes
// with a person's cookie (cross-site request forgery), and the answer it gives a browser that asks
// whether a page may read its answers and send that cookie (CORS).
//
// The session cookie is `SameSite=Lax`, which still travels from pages of the same site: sibling
// subdomains of a hosted instance, and any other port of 127.0.0.1 for the local server. A browser
// names the page's origin in `Origin` on every unsafe request and every WebSocket, so a request
// that carries a cookie and names another origin is refused. A request without `Origin` comes from
// a program, not a page, and keeps its cookie's rights.
//
// The interface may live at another origin than the server, as on the official instance, where
// wica.app and api.wica.app are two origins of one site (ADR 0042). Its pages are then the one
// origin besides Wica's own whose requests carry the cookie, and the one the server answers CORS
// for, with credentials.

import type { Context, MiddlewareHandler } from 'hono'

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

/** What a page may ask the server to do with the person's cookie. */
const METHODS = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS'

/** The origins a page may act from: the interface's, when it lives elsewhere (ADR 0042), and those an assembly names. */
export function pageOrigins(
  interfaceAddress: string,
  origins: readonly string[] = [],
): readonly string[] {
  const named = interfaceAddress === '' ? [] : [new URL(interfaceAddress).origin]
  return [...new Set([...named, ...origins.map((origin) => new URL(origin).origin)])]
}

/** Refuses a cookie-carrying unsafe request or WebSocket from an origin other than Wica's. */
export function sameOriginGuard(options: { readonly origins?: readonly string[] } = {}) {
  const allowed = new Set((options.origins ?? []).map((origin) => new URL(origin).origin))
  const handler: MiddlewareHandler = async (c, next) => {
    const request = c.req.raw
    const socket = request.headers.get('upgrade')?.toLowerCase() === 'websocket'
    if (SAFE.has(request.method) && !socket) return next()
    if (!request.headers.has('cookie')) return next()
    const url = new URL(request.url)
    const origin = request.headers.get('origin')
    const site = request.headers.get('sec-fetch-site')
    const foreignOrigin = origin !== null && origin !== url.origin && !allowed.has(origin)
    const foreignSite = site === 'cross-site' || (site === 'same-site' && origin === null)
    if (foreignOrigin || foreignSite) return c.json({ error: 'ForeignOrigin' }, 403)
    return next()
  }
  return handler
}

/**
 * Answers the browser for the pages of the origins `allowed`: they read the server's answers and
 * send the person's cookie, and no other origin does. A preflight stops here, since no route of
 * Wica answers `OPTIONS` itself.
 */
export function crossOrigin(allowed: readonly string[]): MiddlewareHandler {
  const origins = new Set(allowed)
  const answer = (c: Context, origin: string | undefined) => {
    if (origin === undefined || !origins.has(origin)) return
    c.header('access-control-allow-origin', origin)
    c.header('access-control-allow-credentials', 'true')
    // How many parts an answer read aloud has (ADR 0103).
    c.header('access-control-expose-headers', 'x-wica-parts')
    // The answers differ by origin, so a cache keeps them apart.
    c.header('vary', 'Origin', { append: true })
  }
  return async (c, next) => {
    const origin = c.req.header('origin')
    const asked =
      c.req.method === 'OPTIONS' ? c.req.header('access-control-request-method') : undefined
    answer(c, origin)
    if (asked === undefined) return next()
    if (origin !== undefined && origins.has(origin)) {
      c.header('access-control-allow-methods', METHODS)
      c.header(
        'access-control-allow-headers',
        c.req.header('access-control-request-headers') ?? 'content-type, authorization',
      )
      c.header('access-control-max-age', '600')
    }
    return c.body(null, 204)
  }
}

/**
 * Whether what passes at an address stays unread on the way: the secret of Wica and what says who a
 * person is go there. This computer needs no certificate.
 */
export const safeAddress = (url: string): boolean => {
  if (!URL.canParse(url)) return false
  const { protocol, hostname } = new URL(url)
  return (
    protocol === 'https:' ||
    (protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(hostname))
  )
}
