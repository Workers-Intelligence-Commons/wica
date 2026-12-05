// The tokens the command line holds for each remote hub, in one file only the person can read,
// and the requests that carry them, refreshed when the hub no longer takes the access token.

import { isRecord, readJson, writeJson } from './files.ts'
import { type HubTokens, refresh } from './oauth.ts'

const origin = (hub: string) => new URL(hub).origin

const isTokens = (value: unknown): value is HubTokens =>
  isRecord(value) &&
  typeof value.clientId === 'string' &&
  typeof value.accessToken === 'string' &&
  typeof value.refreshToken === 'string' &&
  typeof value.expiresAt === 'number'

async function all(path: string): Promise<Record<string, unknown>> {
  const read = await readJson(path)
  return read.ok && isRecord(read.value) ? read.value : {}
}

/** The tokens held for `hub`, or `null` when the command line never signed in to it. */
export async function tokensFor(path: string, hub: string): Promise<HubTokens | null> {
  const found = (await all(path))[origin(hub)]
  return isTokens(found) ? found : null
}

export async function saveTokens(path: string, hub: string, tokens: HubTokens) {
  return writeJson(path, { ...(await all(path)), [origin(hub)]: tokens })
}

/** How the client of a hub sends its requests and opens its sockets with a credential. */
export type HubAccess = {
  readonly fetch: (request: Request) => Promise<Response>
  readonly webSocket: (url: string) => WebSocket
}

/** Requests and sockets that carry `headers`, such as the local hub's session cookie. */
export function withHeaders(headers: Record<string, string>): HubAccess {
  return {
    fetch: (request) => {
      const sent = new Request(request)
      for (const [name, value] of Object.entries(headers)) sent.headers.set(name, value)
      return fetch(sent)
    },
    webSocket: (url) => new WebSocket(url, { headers }),
  }
}

/**
 * Requests and sockets that carry the access token of `hub`. When the hub answers 401, the tokens
 * are refreshed and saved once, and the request is sent again.
 */
export function withTokens(path: string, hub: string, first: HubTokens): HubAccess {
  let tokens = first
  let refreshing: Promise<boolean> | null = null
  const renew = () =>
    (refreshing ??= refresh(hub, tokens).then(async (renewed) => {
      refreshing = null
      if (!renewed.ok) return false
      tokens = renewed.value
      await saveTokens(path, hub, tokens)
      return true
    }))
  const signed = (request: Request) => {
    const sent = new Request(request)
    sent.headers.set('authorization', `Bearer ${tokens.accessToken}`)
    return sent
  }
  return {
    async fetch(request) {
      const again = request.clone() as Request
      const answer = await fetch(signed(request))
      if (answer.status !== 401 || !(await renew())) return answer
      return fetch(signed(again))
    },
    webSocket: (url) =>
      new WebSocket(url, { headers: { authorization: `Bearer ${tokens.accessToken}` } }),
  }
}
