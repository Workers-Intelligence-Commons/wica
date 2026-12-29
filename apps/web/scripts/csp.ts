// The Content-Security-Policy of the interface (ADR 0042). The interface shares wica.app with the
// site on the official instance, and the API answers that origin with the person's cookies, so the
// page says exactly what it loads: its own files, the styles it sets while it draws, and the
// server's origin for its requests. The site sends its own policy, which allows the site's files.

/** The policy, for the server the page calls; the page's own origin when it calls no other. */
export function contentSecurityPolicy(server: string): string {
  // The streams of the client go over a socket to the same origin as the API.
  const called = server === '' ? [] : [server, server.replace(/^http/u, 'ws')]
  return [
    "default-src 'self'",
    "script-src 'self'",
    // The page's template holds one style block, and the interface sets styles as it draws.
    "style-src 'self' 'unsafe-inline'",
    // A message's pictures arrive as data, and the design system's marks are files of the build.
    "img-src 'self' data: blob:",
    // An answer read aloud is played from the page's memory (ADR 0094).
    "media-src 'self' blob:",
    "font-src 'self' data:",
    `connect-src ${["'self'", ...called].join(' ')}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; ')
}
