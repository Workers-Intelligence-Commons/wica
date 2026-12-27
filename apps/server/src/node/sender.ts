// Who sent a request, as an address on the network. A proxy in front of Wica writes it in a header,
// which anyone who reaches Wica without that proxy could write too. So a header is believed only from
// a proxy Wica knows by something the request cannot make up: the platform Wica runs on, or the
// address the request comes from.

import { BlockList, isIPv4 } from 'node:net'

/** The header Caddy writes, and that Wica writes again on each request once it knows. */
export const ADDRESS_HEADER = 'x-wica-client-address'
/** The name of Caddy on the network of the Compose file, where Docker alone gives names. */
export const PROXY = 'proxy'

/** How long the addresses of the proxy are kept. */
const KEPT_MS = 30_000

/** The addresses of private networks, where one may be a proxy that Wica does not know. */
const inside = new BlockList()
for (const [from, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.168.0.0', 16],
] as const)
  inside.addSubnet(from, bits, 'ipv4')
inside.addSubnet('fc00::', 7, 'ipv6')
inside.addSubnet('fe80::', 10, 'ipv6')
inside.addAddress('::1', 'ipv6')

const plain = (address: string) => address.replace(/^::ffff:(?=\d+\.)/iu, '')

export function senders(options: {
  /** Fly.io runs this server, and its proxy alone reaches it from outside. */
  readonly onFly: boolean
  /** The addresses of the proxy of the Compose file; it throws when there is none. */
  readonly proxies: () => Promise<readonly string[]>
  readonly now: () => number
}): (headers: Headers, peer: string | undefined) => Promise<string | undefined> {
  let known: { readonly at: number; readonly addresses: Promise<readonly string[]> } | null = null
  const proxies = () => {
    const at = options.now()
    if (known === null || at - known.at >= KEPT_MS)
      known = {
        at,
        addresses: options.proxies().then(
          (all) => all.map(plain),
          () => [],
        ),
      }
    return known.addresses
  }
  return async (headers, from) => {
    if (options.onFly) return headers.get('fly-client-ip') ?? undefined
    if (from === undefined) return undefined
    const peer = plain(from)
    const said = headers.get(ADDRESS_HEADER)
    if (said !== null && (await proxies()).includes(peer)) return said
    // Another proxy may stand there, which speaks for everyone: Wica then knows nobody apart.
    return inside.check(peer, isIPv4(peer) ? 'ipv4' : 'ipv6') ? undefined : peer
  }
}
