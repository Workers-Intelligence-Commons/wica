// A `fetch` that reaches only public addresses, for the requests the hub sends to addresses people
// give it: Connectors, their OAuth discovery and the endpoints of machines. Without it, anyone who
// may add a Connector could make the hub call a database or a metadata service on its own network.

/** The addresses a host name resolves to, as the platform's resolver gives them. */
export type Resolve = (hostname: string) => Promise<readonly string[]>

/** Thrown, as `fetch` throws, for a request to an address that is not public. */
export class AddressRefused extends TypeError {
  readonly url: string
  constructor(url: string, reason: string) {
    super(`The hub does not reach ${url}: ${reason}.`)
    this.name = 'AddressRefused'
    this.url = url
  }
}

export type PublicFetchOptions = {
  /**
   * Resolves host names, so that a name that points to a private address is refused. Without
   * it, only addresses written as such and local names are refused, which is enough where the
   * runtime itself reaches only public addresses, as a Cloudflare Worker does.
   */
  readonly resolve?: Resolve
  /** Sends the requests that pass; the global `fetch` when absent. */
  readonly fetch?: typeof fetch
  /** Redirects followed, each checked like the first address; 5 when absent. */
  readonly maxRedirects?: number
}

/**
 * A `fetch` that refuses loopback, private, link-local, shared, multicast and reserved addresses,
 * checking again at each redirect it follows. A name is checked through its resolved addresses;
 * the runtime resolves it again to connect, so a name whose answers change between the two is
 * not covered.
 */
export function publicOnlyFetch(options: PublicFetchOptions = {}): typeof fetch {
  const send = options.fetch ?? globalThis.fetch
  const maxRedirects = options.maxRedirects ?? 5
  const check = async (url: URL) => {
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase()
    if (host === 'localhost' || host.endsWith('.localhost'))
      throw new AddressRefused(url.href, 'it names this machine')
    if (isIp(host)) {
      if (!isPublic(host)) throw new AddressRefused(url.href, 'its address is not public')
      return
    }
    if (!options.resolve) return
    const addresses = await options.resolve(host)
    if (addresses.length === 0) throw new AddressRefused(url.href, 'its name does not resolve')
    for (const address of addresses)
      if (!isPublic(address))
        throw new AddressRefused(url.href, `its name resolves to ${address}, which is not public`)
  }

  const guarded = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const first =
      input instanceof Request ? new Request(input, init) : new Request(String(input), init)
    const follow = first.redirect === 'follow'
    const { headers, signal } = first
    let method = first.method
    // The body is read once, so that a redirect that keeps it can send it again.
    let body: ArrayBuffer | null = first.body === null ? null : await first.arrayBuffer()
    let url = new URL(first.url)
    for (let redirects = 0; ; redirects++) {
      await check(url)
      const response = await send(url.href, { method, headers, body, signal, redirect: 'manual' })
      const location = response.headers.get('location')
      if (!follow || location === null || response.status < 300 || response.status > 399)
        return response
      if (redirects >= maxRedirects) throw new TypeError(`Too many redirects from ${first.url}`)
      await response.body?.cancel()
      // A 303, and a 301 or 302 after a POST, turn into a GET without a body, as browsers do.
      if (
        response.status === 303 ||
        ((response.status === 301 || response.status === 302) && method === 'POST')
      ) {
        method = 'GET'
        body = null
      }
      url = new URL(location, url)
    }
  }
  return guarded as typeof fetch
}

const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/

function isIp(host: string): boolean {
  return IPV4.test(host) || host.includes(':')
}

/** The four bytes of an IPv4 address, or `null`. */
function v4(address: string): number[] | null {
  const match = IPV4.exec(address)
  if (!match) return null
  const bytes = match.slice(1).map(Number)
  return bytes.every((b) => b <= 255) ? bytes : null
}

function isPublicV4([a, b, c]: number[]): boolean {
  if (a === 0 || a === 10 || a === 127) return false
  if (a === 100 && b! >= 64 && b! <= 127) return false // shared address space
  if (a === 169 && b === 254) return false // link-local, cloud metadata
  if (a === 172 && b! >= 16 && b! <= 31) return false
  if (a === 192 && b === 168) return false
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return false
  if (a === 198 && (b === 18 || b === 19)) return false // benchmarking
  if (a === 198 && b === 51 && c === 100) return false
  if (a === 203 && b === 0 && c === 113) return false
  return a! < 224 // multicast and reserved above
}

const part = (s: string) => (s === '' ? [] : s.split(':'))

/** The eight 16-bit groups of an IPv6 address, or `null`. */
function v6(address: string): number[] | null {
  let text = address.split('%')[0]!
  // An IPv4 address at the end takes the last two groups.
  const tail = /(\d+\.\d+\.\d+\.\d+)$/.exec(text)
  if (tail) {
    const bytes = v4(tail[1]!)
    if (!bytes) return null
    text = `${text.slice(0, -tail[1]!.length)}${((bytes[0]! << 8) | bytes[1]!).toString(16)}:${((bytes[2]! << 8) | bytes[3]!).toString(16)}`
  }
  const halves = text.split('::')
  if (halves.length > 2) return null
  const head = part(halves[0]!)
  const rest = halves.length === 2 ? part(halves[1]!) : []
  const missing = 8 - head.length - rest.length
  if (halves.length === 1 ? missing !== 0 : missing < 0) return null
  const groups = [...head, ...Array<string>(halves.length === 2 ? missing : 0).fill('0'), ...rest]
  const values = groups.map((g) => (/^[0-9a-f]{1,4}$/i.test(g) ? parseInt(g, 16) : NaN))
  return values.some(Number.isNaN) ? null : values
}

/** Whether an IPv4 or IPv6 address is a public one; anything unreadable is not. */
export function isPublic(address: string): boolean {
  const four = v4(address)
  if (four) return isPublicV4(four)
  const groups = v6(address.toLowerCase())
  if (!groups) return false
  const [g0, , , , g4, g5, g6, g7] = groups as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ]
  const embedded = [g6 >> 8, g6 & 0xff, g7 >> 8, g7 & 0xff]
  if (groups.slice(0, 6).every((g) => g === 0)) return false // unspecified, loopback, IPv4-compatible
  if (groups.slice(0, 5).every((g) => g === 0) && g5 === 0xffff) return isPublicV4(embedded)
  if (g0 === 0x64 && groups[1] === 0xff9b && g4 === 0 && g5 === 0) return isPublicV4(embedded)
  if ((g0 & 0xfe00) === 0xfc00) return false // unique local
  if ((g0 & 0xffc0) === 0xfe80) return false // link-local
  if ((g0 & 0xff00) === 0xff00) return false // multicast
  if (g0 === 0x2001 && groups[1] === 0x0db8) return false // documentation
  return true
}
