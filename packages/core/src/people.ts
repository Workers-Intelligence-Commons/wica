// A server whose agents live apart for each person, as on Cloudflare, where each person's agents,
// conversations and streams live in their own Durable Object. The front authenticates a request
// and hands it to where its person's agents live, which serves it as a server with agents does.

import type { ApiError } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { Authenticator, PeopleStore } from './auth/port.ts'
import { isGuest, ownerIdOf } from './authz/port.ts'
import { mcpChallenge } from './wica-mcp/routes.ts'

export type PeopleOptions = {
  /**
   * Sends `request` to where the agents of `personId` live, and gives back its answer. A guest's
   * conversations live under the guest's owner id.
   */
  readonly forward: (personId: string, request: Request) => Promise<Response>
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
  '/auth/link/*',
  '/auth/person',
  '/auth/identities/*',
  '/auth/api-keys/*',
  '/machines/*',
]

const unauthenticated = (c: Context) => c.json({ error: 'Unauthenticated' } satisfies ApiError, 401)

/**
 * The front's routes for everything that acts for a person: the API under `/api`, their sign-in
 * methods and API keys, their machines, the Wica MCP at `/mcp`, and the webhook addresses under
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
    if (principal === null || (isGuest(principal.personId) && guests === 'refuse')) return refuse(c)
    return options.forward(ownerIdOf(principal), c.req.raw)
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
