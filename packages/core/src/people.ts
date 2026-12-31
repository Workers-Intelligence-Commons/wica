// A server whose agents live apart for each person, as on Cloudflare, where each person's agents,
// conversations and streams live in their own Durable Object. The front authenticates a request
// and hands it to where its person's agents live, which serves it as a server with agents does.

import type { ApiError } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { Authenticator, PeopleStore } from './auth/port.ts'
import { ownerIdOf } from './authz/port.ts'
import { mcpChallenge } from './wica-mcp/routes.ts'

export type PeopleOptions = {
  /**
   * Sends `request` to where the agents of `personId` live, and gives back its answer. A guest's
   * conversations live under the guest's owner id.
   */
  readonly forward: (personId: string, request: Request) => Promise<Response>
  /**
   * The people whose agents may hold what a request of `personId` names, to ask one after the
   * other until one knows it (ADR 0082); the person's own alone when absent.
   */
  readonly holders?: (request: Request, personId: string) => Promise<readonly string[]>
}

const encode = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')

const decode = (text: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)),
  )

/** A webhook token that names its person, so the front knows where to send the request. */
export const personToken = (personId: string, secret: string): string =>
  `${encode(personId)}.${secret}`

/** The person a token of `personToken` names, or `null` for any other text. */
export function personOfToken(token: string): string | null {
  const dot = token.indexOf('.')
  if (dot <= 0) return null
  try {
    return decode(token.slice(0, dot))
  } catch {
    return null
  }
}

/** The paths whose routes reach the services. */
const PERSON_PATHS = [
  '/api/*',
  '/auth/person',
  '/auth/ways',
  '/auth/ways/*',
  '/auth/api-keys/*',
  '/machines/*',
]

const unauthenticated = (c: Context) => c.json({ error: 'Unauthenticated' } satisfies ApiError, 401)

/**
 * The front's routes for everything that acts for a person: the API under `/api`, their ways
 * in and API keys, their machines, the Wica MCP at `/mcp`, and the webhook addresses under
 * `/agents/hooks`. All of it is served where the person's agents live, because their own rules on
 * tool calls are there, which a program's call answers to (ADR 0056). A request without a person
 * gets, here, the answer Wica with agents would give it.
 */
export function peopleRoutes(
  authenticator: Authenticator,
  people: Pick<PeopleStore, 'get'>,
  options: PeopleOptions,
): Hono {
  const app = new Hono()
  const toPerson = async (
    c: Context,
    refuse: (c: Context) => Response,
    guests: 'forward' | 'refuse',
  ) => {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return c.json({ error: 'StorageUnavailable' } satisfies ApiError, 503)
    const principal = found.value
    if (principal === null) return refuse(c)
    if (principal.kind === 'person' && principal.credential === 'guest' && guests === 'refuse')
      return refuse(c)
    const personId = ownerIdOf(principal)
    const holders = (await options.holders?.(c.req.raw, personId)) ?? [personId]
    for (const holder of holders.slice(0, -1)) {
      const answer = await options.forward(holder, c.req.raw.clone() as Request)
      if (answer.status !== 404) return answer
    }
    return options.forward(holders.at(-1) ?? personId, c.req.raw)
  }
  for (const path of PERSON_PATHS) app.all(path, (c) => toPerson(c, unauthenticated, 'forward'))
  app.all('/mcp', (c) => toPerson(c, mcpChallenge, 'refuse'))
  // Anyone may call a webhook address, so only a person Wica knows is reached: a made-up one
  // would start a place for agents that nobody has.
  app.post('/agents/hooks/:token', async (c) => {
    const person = personOfToken(c.req.param('token'))
    if (person === null) return c.json({ status: 'unknown' }, 404)
    const found = await people.get(person)
    if (!found.ok) return c.json({ error: 'StorageUnavailable' } satisfies ApiError, 503)
    if (found.value === null) return c.json({ status: 'unknown' }, 404)
    return options.forward(person, c.req.raw)
  })
  return app
}
