import { createMcpHandler } from '@modelcontextprotocol/server'
import { AGENTS_RIGHT } from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import { within } from '../auth/port.ts'
import type { WicaMcpOptions } from './port.ts'
import { wicaMcpServer } from './server.ts'

/** The answer to a request without a person's bearer token: where an MCP client's OAuth starts. */
export function mcpChallenge(c: Context): Response {
  const metadata = new URL('/.well-known/oauth-protected-resource', c.req.url).href
  c.header('www-authenticate', `Bearer resource_metadata="${metadata}"`)
  return c.json({ error: 'invalid_token' }, 401)
}

/**
 * The Wica MCP over the Streamable HTTP transport, at `/` of where it is mounted. A request needs a
 * bearer token of a person, such as an access token from Wica's OAuth server; without one, the
 * answer points MCP clients to Wica's protected resource metadata, where their OAuth flow
 * starts. Each request is served by a fresh server: nothing is kept between two requests.
 */
export function wicaMcpRoutes(options: WicaMcpOptions): Hono {
  return new Hono().all('/', async (c) => {
    const found = await options.authenticator.authenticate(c.req.raw)
    if (!found.ok) return c.json({ error: 'temporarily_unavailable' }, 503)
    const principal = found.value
    const bearer = /^bearer /i.test(c.req.header('authorization') ?? '')
    if (principal === null || principal.kind !== 'person' || !bearer) return mcpChallenge(c)
    if (!within([AGENTS_RIGHT], principal.rights)) {
      c.header('www-authenticate', `Bearer error="insufficient_scope", scope="${AGENTS_RIGHT}"`)
      return c.json({ error: 'insufficient_scope' }, 403)
    }
    const handler = createMcpHandler(() => wicaMcpServer(options, principal))
    return handler.fetch(c.req.raw)
  })
}
