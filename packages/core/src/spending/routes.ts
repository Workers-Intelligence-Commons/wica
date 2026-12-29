// What was spent, in the public API (ADR 0088): each route reaches the service that does what it asks
// (ADR 0056) and adds no rule.

import { Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv } from '../authz/port.ts'
import type { Input, ServiceEntry } from '../services/port.ts'

/** Whose key it is, as an address says it. */
const ofOwner = ({ organization, owner, ...input }: Input): Input => ({
  ...input,
  ...(organization === undefined
    ? owner === 'instance'
      ? { owner: { kind: 'instance' } }
      : owner === undefined
        ? {}
        : { owner }
    : { owner: { kind: 'organization', id: organization } }),
})

export function spendingRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
}): Hono<AuthorizedEnv> {
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))
  app.get('/', options.entry.serve('read_spending'))
  app.get('/credit/:provider', options.entry.serve('read_key_credit', 200, ofOwner))
  app.put('/prices', options.entry.serve('set_model_price', 200, ofOwner))
  return app
}
