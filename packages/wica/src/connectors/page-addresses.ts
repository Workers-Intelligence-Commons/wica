// The addresses a page of a Connector may reach (ADR 0059): those its server declared, as the SDK
// checked them, without Wica's own and without those on a local network. Pure: the composition
// says what Wica's addresses are and which network addresses are public.

import type { McpAppPage, RefusedAddress } from '@workers-intelligence-commons/harness/mcp'

/** Why Wica refused an address the SDK let through. */
export type PageAddressRefusal = 'wica' | 'local' | 'frame'

export type KeptAddresses = {
  /** The origins the page reaches, by directive; frames get none. */
  readonly csp: McpAppPage['csp']
  /** Every declared address the page does not reach, with why. */
  readonly refused: readonly {
    readonly directive: RefusedAddress['directive']
    readonly address: string
    readonly reason: RefusedAddress['reason'] | PageAddressRefusal
  }[]
}

/** The host of an origin the SDK kept, such as `*.example.com` or `[::1]`, without its brackets. */
const hostOf = (origin: string) => {
  const host = origin.replace(/^[a-z][a-z0-9+.-]*:\/\//u, '').replace(/:\d+\/?$|\/$/u, '')
  return host.replace(/^\[|\]$/gu, '')
}

/**
 * Whether the host is `named`, a host without wildcard, or a wildcard on its domain or a parent of
 * it: `*.wica.app` covers `api.wica.app`, another of Wica's addresses beside `wica.app`.
 */
const covers = (host: string, named: string) => {
  if (!host.startsWith('*.')) return host === named
  const base = host.slice(2)
  return named === base || named.endsWith(`.${base}`)
}

/** Names that only a local network or this machine resolves. */
const LOCAL_NAMES = /(^|\.)(localhost|local|internal|lan|home\.arpa)$/u

const isAddress = (host: string) => /^[0-9.]+$/u.test(host) || host.includes(':')

/**
 * The declared addresses that the page reaches: each origin the SDK kept, unless it is or covers
 * one of `own`, Wica's own addresses, or names this machine or a local network, which an address
 * written as such shows by `isPublic`. A page reaches no frame: a frame from elsewhere would be a
 * page outside the closed frame's rules.
 */
export function keptAddresses(
  page: Pick<McpAppPage, 'csp' | 'refused'>,
  own: readonly string[],
  isPublic: (address: string) => boolean,
): KeptAddresses {
  const ownHosts = own.flatMap((address) =>
    URL.canParse(address) ? [new URL(address).hostname.replace(/^\[|\]$/gu, '')] : [],
  )
  const refused: KeptAddresses['refused'][number][] = [...page.refused]
  const csp: McpAppPage['csp'] = {
    connectDomains: [],
    resourceDomains: [],
    frameDomains: [],
    baseUriDomains: [],
  }
  for (const directive of Object.keys(csp) as (keyof McpAppPage['csp'])[]) {
    for (const origin of page.csp[directive] ?? []) {
      const host = hostOf(origin)
      const reason: PageAddressRefusal | null =
        directive === 'frameDomains'
          ? 'frame'
          : ownHosts.some((named) => covers(host, named))
            ? 'wica'
            : LOCAL_NAMES.test(host) || (isAddress(host) && !isPublic(host))
              ? 'local'
              : null
      if (reason === null) csp[directive].push(origin)
      else refused.push({ directive, address: origin, reason })
    }
  }
  return { csp, refused }
}
