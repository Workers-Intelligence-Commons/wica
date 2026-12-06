// The tokens a program holds for each remote hub, in one file only the person can read,
// and the requests that carry them, refreshed when the hub no longer takes the access token.

import { rm, stat, writeFile } from 'node:fs/promises'
import { isRecord, readJson, writeJson } from '@workers-intelligence-commons/wica-json-files'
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

/** The tokens held for `hub`, or `null` when the program never signed in to it. */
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
 * Runs `work` while holding the lock file `path`, which only one process holds at a time. A lock
 * older than `staleMs` was left by a process that died, and is taken over.
 */
async function withLock<A>(path: string, work: () => Promise<A>, staleMs = 30_000): Promise<A> {
  for (;;) {
    try {
      await writeFile(path, String(process.pid), { flag: 'wx', mode: 0o600 })
      break
    } catch (cause) {
      if ((cause as { code?: string }).code !== 'EEXIST') throw cause
      const held = await stat(path).catch(() => null)
      if (held !== null && Date.now() - held.mtimeMs > staleMs) await rm(path, { force: true })
      else await new Promise((resolve) => setTimeout(resolve, 50))
    }
  }
  try {
    return await work()
  } finally {
    await rm(path, { force: true })
  }
}

/**
 * Requests and sockets that carry the access token of `hub`. When the hub answers 401, the tokens
 * are renewed once and the request is sent again. Several processes share the file at `path`: the
 * hub revokes every token of a sign-in when a refresh token is used twice, so a process renews
 * under a lock, and takes the tokens another process saved instead of refreshing spent ones.
 */
export function withTokens(path: string, hub: string, first: HubTokens): HubAccess {
  let tokens = first
  let refreshing: Promise<boolean> | null = null
  const renewUnderLock = async () => {
    const saved = await tokensFor(path, hub)
    if (saved !== null && saved.refreshToken !== tokens.refreshToken) {
      tokens = saved
      return true
    }
    const renewed = await refresh(hub, tokens)
    if (!renewed.ok) return false
    tokens = renewed.value
    await saveTokens(path, hub, tokens)
    return true
  }
  const renew = () =>
    (refreshing ??= withLock(`${path}.lock`, renewUnderLock)
      .catch(() => false)
      .finally(() => {
        refreshing = null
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
    webSocket: (url) => {
      // A socket cannot be sent again: an expired token gets renewed for the next one, which the
      // stream's follower opens after this one is refused.
      if (tokens.expiresAt <= Date.now()) void renew()
      return new WebSocket(url, { headers: { authorization: `Bearer ${tokens.accessToken}` } })
    },
  }
}
