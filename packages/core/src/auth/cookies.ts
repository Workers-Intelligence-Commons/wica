// The cookies of the module: the session, the guest's key, and the short-lived ones of a sign-in in progress.

export const SESSION_COOKIE = 'wica_session'
/** The key of the guest of this browser (ADR 0083). */
export const GUEST_COOKIE = 'wica_guest'

export function readCookie(request: Request, name: string): string | undefined {
  for (const part of (request.headers.get('cookie') ?? '').split(';')) {
    const [key, ...value] = part.trim().split('=')
    if (key !== name) continue
    try {
      return decodeURIComponent(value.join('='))
    } catch {
      // A value that does not decode is no cookie of Wica's.
      return undefined
    }
  }
  return undefined
}

export type CookieOptions = {
  readonly maxAgeSeconds: number
  readonly path?: string
}

/**
 * A `Set-Cookie` value for `request`'s site. Cookies are `Secure` over HTTPS only, so the local
 * server on `http://127.0.0.1` keeps them.
 */
export function setCookie(
  request: Request,
  name: string,
  value: string,
  { maxAgeSeconds, path = '/' }: CookieOptions,
): string {
  const secure = new URL(request.url).protocol === 'https:'
  return [
    `${name}=${encodeURIComponent(value)}`,
    `Path=${path}`,
    'HttpOnly',
    ...(secure ? ['Secure'] : []),
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ].join('; ')
}

export const clearCookie = (request: Request, name: string, path = '/'): string =>
  setCookie(request, name, '', { maxAgeSeconds: 0, path })
