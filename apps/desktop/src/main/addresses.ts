// Where a page of a Wica may lead, decided from addresses alone.

type At = { readonly page: string; readonly server: string }

export const originsOf = (at: At): readonly string[] => [
  new URL(at.page).origin,
  new URL(at.server).origin,
]

const originOf = (url: string) => (URL.canParse(url) ? new URL(url).origin : null)
const ofWica = (at: At, url: string) => {
  const origin = originOf(url)
  return origin !== null && originsOf(at).includes(origin)
}

/**
 * Where a page that goes from `from` to `to` opens. A link of Wica to elsewhere opens in the
 * person's browser. A page that is not of Wica is one it was led to, to sign in: the person goes on
 * in it until it leads back.
 */
export function goesTo(
  at: At,
  { from, to }: { readonly from: string; readonly to: string },
): 'here' | 'browser' | 'nowhere' {
  if (!/^https?:/i.test(to)) return /^mailto:/i.test(to) ? 'browser' : 'nowhere'
  if (ofWica(at, to)) return 'here'
  return ofWica(at, from) ? 'browser' : 'here'
}

/** Whether `host` names this computer. */
const isThisComputer = (host: string) => {
  const name = host
    .replace(/^\[|\]$/g, '')
    .toLowerCase()
    .replace(/[.]$/, '')
  return (
    name === 'localhost' ||
    name.endsWith('.localhost') ||
    /^127[.]/.test(name) ||
    name === '0.0.0.0' ||
    name === '::' ||
    name === '::1' ||
    /^::ffff:(7f|127[.]|0:0$|0[.]0[.]0[.]0$)/.test(name)
  )
}

/**
 * Whether the pages of this Wica may load `url`: anything a browser loads, but no program of this
 * computer other than the Wica itself.
 */
export function mayReach(at: At, url: string): boolean {
  if (!URL.canParse(url)) return false
  const asked = new URL(url)
  if (!/^(https?|wss?):$/.test(asked.protocol)) return true
  if (!isThisComputer(asked.hostname)) return true
  return originsOf(at).some((it) => new URL(it).host === asked.host)
}

/** The address a `wica:` link carries, such as `wica://open?url=https%3A%2F%2F…`, or `null`. */
export function linkedAddress(link: string): string | null {
  if (!URL.canParse(link)) return null
  const url = new URL(link)
  if (url.protocol !== 'wica:') return null
  const to = url.searchParams.get('url')
  return to !== null && /^https?:$/.test(originOf(to) === null ? '' : new URL(to).protocol)
    ? new URL(to).href
    : null
}
