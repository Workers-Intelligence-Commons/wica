import { Hono } from 'hono'
import type { Agents } from './port.ts'

/** Requests to a webhook address carry at most this many characters into the conversation. */
const MAX_BODY = 64_000

/**
 * The agents' webhook addresses: `POST /hooks/:token` wakes the agent with the request's body.
 * 202 once queued, 404 for an address no agent has, 413 for a body too large, 503 when the storage
 * did not answer. The request is named by its `Idempotency-Key` header when it has one, so a sender
 * that retries wakes the agent once.
 */
export function agentsRoutes(agents: Pick<Agents, 'receiveWebhook'>, newId: () => string): Hono {
  return new Hono().post('/hooks/:token', async (c) => {
    const body = await c.req.text()
    if (body.length > MAX_BODY) return c.json({ status: 'too-large' }, 413)
    const requestId = c.req.header('idempotency-key') ?? newId()
    const result = await agents.receiveWebhook(c.req.param('token'), body, requestId)
    if (!result.ok) return c.json({ status: 'unavailable' }, 503)
    if (!result.value) return c.json({ status: 'unknown' }, 404)
    return c.json({ status: 'queued' }, 202)
  })
}
