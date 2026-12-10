// The server the interface calls (ADR 0042). On the official instance the interface is served from
// `wica.app/space` and the server lives at `api.wica.app`, so the web build writes the server's
// address into the page as `<meta name="wica-server">`, and the server counts the interface's
// origin among those whose pages may act with the person's cookie. Without the tag, the origin that
// served the page is the server, as on every other Wica.

/** The server's address, as the page names it; the origin that served the page when it names none. */
export function serverAddress(): string {
  const named =
    typeof document === 'undefined'
      ? null
      : document.querySelector('meta[name="wica-server"]')?.getAttribute('content')
  if (typeof named === 'string' && named !== '') return named
  return typeof location === 'undefined' ? '' : location.origin
}

/**
 * The person's cookies travel to the server and come back from it, even when it lives at another
 * origin than the page: the server answers such a page with CORS and credentials.
 */
export const withCookies = (request: Request): Promise<Response> =>
  fetch(new Request(request, { credentials: 'include' }))
