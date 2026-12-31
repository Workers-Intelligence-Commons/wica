// The skills in the public API (ADR 0008), mounted under `/api/skills`: each route reaches the
// service that does what it asks (ADR 0056) and adds no rule.

import { Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv } from '../authz/port.ts'
import type { ServiceEntry } from '../services/port.ts'

export function skillRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
}): Hono<AuthorizedEnv> {
  const { serve } = options.entry
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))
  app.get('/', serve('list_skills'))
  app.post('/', serve('create_skill', 201))
  app.patch('/:skill', serve('update_skill'))
  app.delete('/:skill', serve('delete_skill'))
  return app
}
