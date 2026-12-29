// Finds the Wica at an address a person gives: where it answers, and where its interface is, which
// may be two addresses (ADR 0042).

/** A Wica that runs elsewhere: where it answers, and where its interface is. */
export type WicaPlace = { readonly server: string; readonly page: string }

/** The association's own Wica. */
export const ONLINE: WicaPlace = {
  server: 'https://api.wica.app',
  page: 'https://wica.app/space',
}

const WAIT_MS = 10_000

type Fetch = (url: string, init: { signal: AbortSignal }) => Promise<Response>

/** An address as a person writes it, with `https://` when they left it out. */
export function writtenAddress(written: string): URL | null {
  const text = written.trim()
  if (text === '') return null
  const local = /^(localhost|127[.]|\[::1\])/i.test(text)
  const whole = /^[a-z][a-z0-9+.-]*:\/\//i.test(text)
    ? text
    : `${local ? 'http' : 'https'}://${text}`
  if (!URL.canParse(whole)) return null
  const url = new URL(whole)
  return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
}

export type PlaceFailure = 'not-an-address' | 'unreachable' | 'not-wica'

/** Whether a Wica answers at `origin`: only Wica says which keys it wants of a machine. */
async function answers(origin: string, fetch: Fetch): Promise<'yes' | 'no' | 'unreachable'> {
  try {
    const response = await fetch(`${origin}/machines/suites`, {
      signal: AbortSignal.timeout(WAIT_MS),
    })
    if (!response.ok) return 'no'
    const body = (await response.json().catch(() => null)) as { suite?: unknown } | null
    return typeof body?.suite === 'string' ? 'yes' : 'no'
  } catch {
    return 'unreachable'
  }
}

/** The server a page of the interface names, when it is served from elsewhere. */
async function serverNamedAt(page: string, fetch: Fetch): Promise<string | null> {
  try {
    const response = await fetch(page, { signal: AbortSignal.timeout(WAIT_MS) })
    const html = (await response.text()).slice(0, 200_000)
    const tag = /<meta\s+name="wica-server"\s+content="([^"]+)"/i.exec(html)?.[1]
    return tag !== undefined && URL.canParse(tag) ? new URL(tag).origin : null
  } catch {
    return null
  }
}

export async function wicaAt(
  written: string,
  fetch: Fetch,
): Promise<{ ok: true; value: WicaPlace } | { ok: false; failure: PlaceFailure }> {
  const address = writtenAddress(written)
  if (address === null) return { ok: false, failure: 'not-an-address' }
  for (const known of [ONLINE.server, ONLINE.page])
    if (address.host === new URL(known).host) return { ok: true, value: ONLINE }
  const { origin } = address
  const here = await answers(origin, fetch)
  if (here === 'yes') return { ok: true, value: { server: origin, page: origin } }
  if (here === 'unreachable') return { ok: false, failure: 'unreachable' }
  const page = `${origin}${address.pathname.replace(/\/+$/, '')}`
  const server = await serverNamedAt(page, fetch)
  return server !== null && (await answers(server, fetch)) === 'yes'
    ? { ok: true, value: { server, page } }
    : { ok: false, failure: 'not-wica' }
}
