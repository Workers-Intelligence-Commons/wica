// Who sent a request, as an address on the network. A proxy in front of Wica writes it in a header,
// which anyone who reaches Wica without that proxy could write too. So a header is believed only from
// a proxy Wica knows by something the request cannot make up: the platform Wica runs on, or the
// address the request comes from. An administrator may name one more (ADR 0081).

import { BlockList, isIP, isIPv4 } from 'node:net'
import type { ProxySetting, Seen } from '@workers-intelligence-commons/wica-core/platform/settings'

/** The header Caddy writes, and that Wica writes again on each request once it knows. */
export const ADDRESS_HEADER = 'x-wica-client-address'
/** Where Caddy puts the `X-Forwarded-For` it received, since it writes that one for itself. */
const FORWARDED = 'x-forwarded-for'
const FORWARDED_TO_CADDY = 'x-wica-forwarded-for'
/** The name of Caddy on the network of the Compose file, where Docker alone gives names. */
export const PROXY = 'proxy'

/** How long the addresses of the proxy are kept. */
const KEPT_MS = 30_000

/**
 * The addresses of private networks. Behind one, a proxy that Wica does not know may speak for
 * everyone, and so does the gateway of Docker where it hides who sent what.
 */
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

const plain = (address: string) => address.trim().replace(/^::ffff:(?=\d+\.)/iu, '')
const kindOf = (address: string) => (isIPv4(address) ? 'ipv4' : 'ipv6')

/** Whether `address` is one of `ranges`, each an address or a range such as `203.0.113.0/24`. */
function among(address: string, ranges: readonly string[]): boolean {
  const list = new BlockList()
  for (const range of ranges) {
    const [from = '', bits] = range.split('/')
    if (bits === undefined) list.addAddress(from, kindOf(from))
    else list.addSubnet(from, Number(bits), kindOf(from))
  }
  return list.check(address, kindOf(address))
}

/** The address `proxy` wrote in `said`, counted from the end, which alone it wrote itself. */
function writtenIn(said: string | null, { count }: ProxySetting): string | null {
  const part = said?.split(',').at(-count)?.trim() ?? ''
  const bare = /^\[(.+)\](?::\d+)?$/u.exec(part)?.[1] ?? part.replace(/^([\d.]+):\d+$/u, '$1')
  const address = plain(bare)
  return isIP(address) === 0 ? null : address
}

export function senders(options: {
  /** Fly.io runs this server, and its proxy alone reaches it from outside. */
  readonly onFly: boolean
  /** The addresses of the proxy of the Compose file; it throws when there is none. */
  readonly proxies: () => Promise<readonly string[]>
  /** The proxy an administrator set; `null` when there is none. */
  readonly proxy: () => ProxySetting | null
  readonly now: () => number
}): (headers: Headers, peer: string | undefined, proxy?: ProxySetting | null) => Promise<Seen> {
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
  return async (headers, from, proxy = options.proxy()) => {
    if (options.onFly) return { address: headers.get('fly-client-ip'), through: null }
    if (from === undefined) return { address: null, through: null }
    const peer = plain(from)
    const said = headers.get(ADDRESS_HEADER)
    const byCaddy = said !== null && (await proxies()).includes(peer)
    const near = byCaddy ? plain(said) : peer
    if (isIP(near) === 0) return { address: null, through: null }
    const shared = inside.check(near, kindOf(near))
    if (proxy !== null && (shared || among(near, proxy.from))) {
      const header = byCaddy && proxy.header === FORWARDED ? FORWARDED_TO_CADDY : proxy.header
      return { address: writtenIn(headers.get(header), proxy), through: near }
    }
    return shared ? { address: null, through: near } : { address: near, through: null }
  }
}
