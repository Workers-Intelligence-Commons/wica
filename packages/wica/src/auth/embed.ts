// The guest chat other sites hold (ADR 0029): the sites the operator lists in
// `WICA_EMBED_ORIGINS` may call the routes a guest chat needs, from their pages. A request from
// another site is always a guest's: its cookies and its authorization are dropped, and no answer
// allows credentials, so an account never answers another site. A site that is not on the list
// gets no header that lets its page read an answer.

import type { MiddlewareHandler } from 'hono'
import {
  GUEST_FINGERPRINT_HEADER,
  GUEST_HEADER,
} from '@workers-intelligence-commons/wica-client/api'

/** The routes a guest chat calls: a guest key, its conversations and their streams. */
const GUEST_ROUTES = [
  /^\/auth\/guests$/,
  /^\/auth\/embed$/,
  /^\/api\/conversations(\/|$)/,
  /^\/api\/streams\//,
]

const ALLOWED_HEADERS = ['content-type', GUEST_HEADER, GUEST_FINGERPRINT_HEADER].join(', ')
const PREFLIGHT_MAX_AGE_SECONDS = '600'

/** Adds `Origin` to the headers an answer varies by. */
function vary(headers: Headers): void {
  const current = headers.get('vary')
  headers.set('vary', current ? `${current}, Origin` : 'Origin')
}

/** Whether `text` is an origin, such as `https://example.org`, and nothing more. */
export function isOrigin(text: string): boolean {
  try {
    const url = new URL(text)
    return (url.protocol === 'https:' || url.protocol === 'http:') && url.origin === text
  } catch {
    return false
  }
}

/** Opens the guest routes to the pages of `origins`, as guests only. */
export function embedding(origins: readonly string[]): MiddlewareHandler {
  const allowed = new Set(origins)
  return async (c, next) => {
    const request = c.req.raw
    const origin = request.headers.get('origin')
    const url = new URL(request.url)
    if (origin === null || origin === url.origin || !allowed.has(origin)) return next()
    if (!GUEST_ROUTES.some((route) => route.test(url.pathname))) return next()
    // A socket carries no cookie of Wica from another site, and its answer is no page's to read.
    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') return next()
    if (request.method === 'OPTIONS') {
      const headers = new Headers({
        'access-control-allow-origin': origin,
        'access-control-allow-methods': 'GET, POST, OPTIONS',
        'access-control-allow-headers': ALLOWED_HEADERS,
        'access-control-max-age': PREFLIGHT_MAX_AGE_SECONDS,
      })
      vary(headers)
      return new Response(null, { status: 204, headers })
    }
    const guestOnly = new Headers(request.headers)
    guestOnly.delete('cookie')
    guestOnly.delete('authorization')
    c.req.raw = new Request(request, { headers: guestOnly })
    await next()
    const headers = new Headers(c.res.headers)
    headers.set('access-control-allow-origin', origin)
    headers.delete('access-control-allow-credentials')
    // A guest key is never a cookie: an answer that would set one is not for another site.
    headers.delete('set-cookie')
    vary(headers)
    c.res = new Response(c.res.body, { status: c.res.status, headers })
  }
}
