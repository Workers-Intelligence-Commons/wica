// Where a page of a Wica may lead, decided from addresses alone.

import { inRange, parseAddress, parseRange } from '@workers-intelligence-commons/wica-machine'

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

/** The addresses only this computer answers at, whatever its network. */
const LOOPBACK = ['127.0.0.0/8', '0.0.0.0/8', '::1', '::'].flatMap((it) => parseRange(it) ?? [])
/** The addresses of a home or an office, which the web does not reach. */
const PRIVATE = [
  '10.0.0.0/8',
  '172.16.0.0/12',
  '192.168.0.0/16',
  '100.64.0.0/10',
  '169.254.0.0/16',
  'fc00::/7',
  'fe80::/10',
].flatMap((it) => parseRange(it) ?? [])

/** From the closest to the farthest: a page reaches only what is as far as its Wica, or farther. */
const CLOSEST = { computer: 0, network: 1, web: 2 }

/** How close the closest of `addresses` is; `own` are those of this computer on its networks. */
function closest(addresses: readonly string[], own: readonly string[]): number {
  const each = addresses.flatMap((it) => {
    const address = parseAddress(it)
    if (address === null) return []
    if (own.includes(it) || LOOPBACK.some((range) => inRange(address, range)))
      return [CLOSEST.computer]
    return [PRIVATE.some((range) => inRange(address, range)) ? CLOSEST.network : CLOSEST.web]
  })
  return Math.min(CLOSEST.web, ...each)
}

/** What the network says now. */
export type Network = {
  /** The addresses a name leads to; none when it leads nowhere. */
  readonly addressesOf: (host: string) => Promise<readonly string[]>
  /** The addresses this computer has on its networks. */
  readonly own: () => readonly string[]
}

/**
 * Whether the pages of this Wica may load `url`: anything a browser loads, except from a program of
 * this computer other than the Wica itself, or from the person's own network when the Wica is on
 * the web. The addresses decide, because any name can lead to any of them.
 */
export async function mayReach(at: At, url: string, network: Network): Promise<boolean> {
  if (!URL.canParse(url)) return false
  const asked = new URL(url)
  if (!/^(https?|wss?):$/.test(asked.protocol)) return true
  if (originsOf(at).some((it) => new URL(it).host === asked.host)) return true
  const { hostname } = asked
  if (/(^|[.])localhost[.]?$/i.test(hostname)) return false
  const own = network.own()
  const howClose = async (host: string) => {
    const bare = host.replace(/^\[|\]$/g, '')
    return closest(parseAddress(bare) === null ? await network.addressesOf(bare) : [bare], own)
  }
  const target = await howClose(hostname)
  if (target === CLOSEST.web) return true
  return (
    target === CLOSEST.network && (await howClose(new URL(at.page).hostname)) <= CLOSEST.network
  )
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
