// The banks in the public API (ADR 0089): each route reaches the service that does what it asks
// (ADR 0056) and adds no rule.

import { Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv } from '../authz/port.ts'
import type { ServiceEntry } from '../services/port.ts'

export function bankRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
}): Hono<AuthorizedEnv> {
  const { entry } = options
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))
  app.get('/', entry.serve('list_banks'))
  app.post('/', entry.serve('make_bank', 201))
  // Before the banks, whose identifier could be read here.
  app.get('/payers/:room', entry.serve('read_payer'))
  app.put('/payers/:room', entry.serve('choose_payer'))
  app.get('/:bank', entry.serve('read_bank'))
  app.patch('/:bank', entry.serve('change_bank'))
  app.delete('/:bank', entry.serve('remove_bank'))
  app.post('/:bank/credit', entry.serve('credit_bank'))
  app.post('/:bank/asks/:person', entry.serve('answer_credit_request'))
  return app
}
