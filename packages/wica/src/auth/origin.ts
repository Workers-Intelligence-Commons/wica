// The guard against requests another site makes with a person's cookie (cross-site request
// forgery). The session cookie is `SameSite=Lax`, which still travels from pages of the same site:
// sibling subdomains of a hosted instance, and any other port of 127.0.0.1 for the local server. A browser
// names the page's origin in `Origin` on every unsafe request and every WebSocket, so a request
// that carries a cookie and names another origin is refused. A request without `Origin` comes from
// a program, not a page, and keeps its cookie's rights.

import type { MiddlewareHandler } from 'hono'

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS'])

/**
 * Where an identity provider answers a sign-in from its own site, with a `form_post`: the OAuth
 * client's `callback` and SAML's `acs` under `/auth/methods/<id>/`. These routes check the
 * sign-in's own state and must take the provider's origin; the methods' other routes do not.
 */
const SIGN_IN_ANSWER = /^\/auth\/methods\/[^/]+\/(callback|acs)$/

/** Refuses a cookie-carrying unsafe request or WebSocket from an origin other than Wica's. */
export function sameOriginGuard(options: { readonly origins?: readonly string[] } = {}) {
  const allowed = new Set((options.origins ?? []).map((origin) => new URL(origin).origin))
  const handler: MiddlewareHandler = async (c, next) => {
    const request = c.req.raw
    const socket = request.headers.get('upgrade')?.toLowerCase() === 'websocket'
    if (SAFE.has(request.method) && !socket) return next()
    if (!request.headers.has('cookie')) return next()
    const url = new URL(request.url)
    if (SIGN_IN_ANSWER.test(url.pathname)) return next()
    const origin = request.headers.get('origin')
    const site = request.headers.get('sec-fetch-site')
    const foreignOrigin = origin !== null && origin !== url.origin && !allowed.has(origin)
    const foreignSite = site === 'cross-site' || (site === 'same-site' && origin === null)
    if (foreignOrigin || foreignSite) return c.json({ error: 'ForeignOrigin' }, 403)
    return next()
  }
  return handler
}
