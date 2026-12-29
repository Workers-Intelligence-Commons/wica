// The way notifications leave this server. `publicOnlyFetch` checks the address a name has before the
// request, but the runtime looks the name up again to connect, and whoever holds the name may answer
// otherwise then. Here the connection itself is checked: it goes to an address that was looked at.

import { lookup as lookUp, type LookupAddress } from 'node:dns'
import * as http from 'node:http'
import * as https from 'node:https'
import type { LookupFunction } from 'node:net'
import { isPublic } from '@workers-intelligence-commons/wica-core/platform/public-fetch'

/** What is read of an answer: a notification needs its status, and an error a few words. */
const ANSWER_MAX = 64 * 1024
const NO_BODY: ReadonlySet<number> = new Set([204, 205, 304])

type Addresses = (
  hostname: string,
  done: (error: Error | null, found: readonly LookupAddress[]) => void,
) => void

/** A `fetch` that follows no redirect, and connects only to an address that `allows` accepts. */
export function checkedFetch(
  addresses: Addresses = (hostname, done) => lookUp(hostname, { all: true, verbatim: true }, done),
  allows: (address: string) => boolean = isPublic,
): typeof fetch {
  const lookup: LookupFunction = (hostname, options, done) =>
    addresses(hostname, (error, found) => {
      const [first] = found
      const refused = found.find(({ address }) => !allows(address))
      if (error !== null) return done(error, '')
      if (first === undefined || refused !== undefined)
        return done(
          new TypeError(`Wica does not reach ${hostname}: its address is not public.`),
          '',
        )
      return options.all ? done(null, [...found]) : done(null, first.address, first.family)
    })
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const asked =
      input instanceof Request ? new Request(input, init) : new Request(String(input), init)
    const url = new URL(asked.url)
    const body = asked.body === null ? null : Buffer.from(await asked.arrayBuffer())
    return new Promise<Response>((resolve, reject) => {
      const request = (url.protocol === 'https:' ? https : http).request(
        url,
        {
          method: asked.method,
          headers: Object.fromEntries(asked.headers),
          signal: asked.signal,
          lookup,
          // A connection kept from before would not be looked at again.
          agent: false,
        },
        (answer) => {
          const chunks: Buffer[] = []
          let size = 0
          const end = () => {
            const status = answer.statusCode ?? 502
            const headers = new Headers()
            for (const [name, value] of Object.entries(answer.headers))
              for (const one of [value ?? []].flat()) headers.append(name, one)
            resolve(
              new Response(NO_BODY.has(status) ? null : Buffer.concat(chunks), { status, headers }),
            )
          }
          answer.on('data', (chunk: Buffer) => {
            chunks.push(chunk)
            size += chunk.length
            if (size <= ANSWER_MAX) return
            end()
            answer.destroy()
          })
          answer.on('end', end)
          answer.on('error', reject)
        },
      )
      request.on('error', reject)
      request.end(body)
    })
  }) as typeof fetch
}
