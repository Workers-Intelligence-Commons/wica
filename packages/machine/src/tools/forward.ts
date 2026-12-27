// The HTTP requests a machine forwards for Wica (ADR 0047). The machine sends a request as Wica
// gave it and returns the response as the destination gave it, as it arrives: it removes only
// the headers HTTP limits to one connection, and a compressed body stays compressed. Before each
// request, and again at each redirection, it resolves the destination's name and checks the
// addresses against its settings; the request then goes to the address that was checked, so a
// name that resolves elsewhere a moment later leads nowhere new.

import { lookup } from 'node:dns/promises'
import { type Address, formatAddress, parseAddress } from '../policy/addresses.ts'
import { checkDestination } from '../policy/policy.ts'
import type {
  ForwardHandler,
  ForwardRefusal,
  HeaderList,
} from '@workers-intelligence-commons/wica-core/protocol'
import { fail, ok } from '../result.ts'
import { authorize, describeFailure, type Guard } from './outcome.ts'

/** The addresses `hostname` resolves to. */
export type Resolve = (hostname: string) => Promise<readonly Address[]>

export const systemResolve: Resolve = async (hostname) => {
  const found = await lookup(hostname, { all: true, verbatim: true })
  return found.flatMap((f) => {
    const address = parseAddress(f.address)
    return address === null ? [] : [address]
  })
}

/**
 * Headers that hold for one connection only, which a proxy removes (RFC 9110, section 7.6.1),
 * with `Host`, which the machine sets from the target it sends to.
 */
const CONNECTION_HEADERS = new Set([
  'connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'te',
  'trailer',
  'host',
])

/** `headers` without those of one connection, nor those its `Connection` header names. */
export function endToEnd(headers: HeaderList): [string, string][] {
  const named = new Set(
    headers
      .filter(([name]) => name.toLowerCase() === 'connection')
      .flatMap(([, value]) => value.split(',').map((v) => v.trim().toLowerCase())),
  )
  return headers
    .filter(([name]) => {
      const lower = name.toLowerCase()
      return !CONNECTION_HEADERS.has(lower) && !named.has(lower) && !lower.startsWith('proxy-')
    })
    .map(([name, value]) => [name, value])
}

/**
 * The credentials a request carries for its first destination, which a redirection to another
 * origin does not take along: those fetch and browsers drop (Fetch standard, "HTTP-redirect
 * fetch", and the cookies and proxy credentials Node's fetch also drops), and the API keys the
 * model providers read.
 */
const CROSS_ORIGIN_DROPPED = new Set([
  'authorization',
  'cookie',
  'proxy-authorization',
  'x-api-key',
  'x-goog-api-key',
  'api-key',
])

const BODY_HEADERS = [
  'content-type',
  'content-length',
  'content-encoding',
  'content-language',
  'content-location',
]

const MAX_REDIRECTS = 20

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const failed = (message: string): { ok: false; failure: ForwardRefusal } =>
  fail({ _tag: 'Failed', message })

/** Bun's fetch, which can leave a body compressed and name the server a certificate must match. */
type Fetch = (url: string, init: RequestInit & Record<string, unknown>) => Promise<Response>

export type ForwarderOptions = {
  readonly resolve?: Resolve
  readonly fetch?: Fetch
}

/** The machine's end of forwarding: checks each request against `guard`, then sends it. */
export function httpForwarder(guard: Guard, options: ForwarderOptions = {}): ForwardHandler {
  const resolve = options.resolve ?? systemResolve
  const send = options.fetch ?? (fetch as unknown as Fetch)
  return async (request, signal) => {
    let url: URL
    try {
      url = new URL(request.url)
    } catch {
      return failed(`${request.url} is not an address`)
    }
    let method = request.method
    let headers = endToEnd(request.headers)
    let body = request.body
    for (let hop = 0; ; hop++) {
      const literal = parseAddress(url.hostname)
      let addresses: readonly Address[]
      try {
        addresses = literal === null ? await resolve(url.hostname) : [literal]
      } catch (cause) {
        return failed(`${url.hostname} could not be resolved: ${messageOf(cause)}`)
      }
      const decision = checkDestination(guard.policy, url, addresses)
      const allowed = await authorize(guard, decision, 'forward', `send ${method} ${url.href}`)
      if (!allowed.ok)
        return fail({
          _tag: 'Refused',
          reason: allowed.failure._tag,
          message: describeFailure(allowed.failure),
        })
      const address = addresses[0] as Address
      const target = new URL(url.href)
      target.hostname = formatAddress(address)
      let response: Response
      try {
        response = await send(target.href, {
          method,
          headers: [...headers, ['host', url.host]],
          ...(body === null ? {} : { body, duplex: 'half' }),
          redirect: 'manual',
          signal,
          // The body stays as the destination encoded it (Bun's fetch).
          decompress: false,
          // The certificate must still be the name's, though the request goes to its address.
          ...(url.protocol === 'https:' && literal === null
            ? { tls: { serverName: url.hostname } }
            : {}),
        })
      } catch (cause) {
        return failed(`${url.href} could not be reached: ${messageOf(cause)}`)
      }
      const location = response.headers.get('location')
      const redirection = [301, 302, 303, 307, 308].includes(response.status) && location !== null
      if (!redirection || request.redirect === 'manual') {
        return ok({
          status: response.status,
          statusText: response.statusText,
          headers: endToEnd([...response.headers]),
          body: response.body ?? new ReadableStream({ start: (c) => c.close() }),
        })
      }
      await response.body?.cancel().catch(() => undefined)
      if (request.redirect === 'error') return failed(`${url.href} redirects to ${location}`)
      if (hop + 1 >= MAX_REDIRECTS) return failed(`more than ${MAX_REDIRECTS} redirections`)
      let next: URL
      try {
        next = new URL(location, url)
      } catch {
        return failed(`${url.href} redirects to ${location}, which is not an address`)
      }
      // As fetch does (Fetch standard, "HTTP-redirect fetch").
      const toGet =
        (response.status === 303 && method !== 'HEAD') ||
        ([301, 302].includes(response.status) && method === 'POST')
      if (toGet) {
        method = 'GET'
        body = null
        headers = headers.filter(([name]) => !BODY_HEADERS.includes(name.toLowerCase()))
      } else if (body !== null) {
        return failed(
          `${url.href} redirects with ${response.status}, which resends a streamed body`,
        )
      }
      if (next.origin !== url.origin)
        headers = headers.filter(([name]) => !CROSS_ORIGIN_DROPPED.has(name.toLowerCase()))
      url = next
    }
  }
}
