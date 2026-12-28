// The administration in the public API (ADR 0008), mounted under `/api/admin`: each route reaches
// the service that does what it asks (ADR 0056) and adds no rule.

import { Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv } from '../authz/port.ts'
import type { Input, ServiceEntry } from '../services/port.ts'

/** The answers of one level, whatever the body says of it. */
const ofInstance = (input: Input): Input => ({ ...input, level: 'instance' })
const ofOrganization = ({ organization, ...input }: Input): Input => ({
  ...input,
  level: 'organization',
  id: organization,
})

export function adminRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
}): Hono<AuthorizedEnv> {
  const { serve } = options.entry
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))
  app.get('/organizations', serve('list_all_organizations'))
  app.post('/organizations', serve('create_organization', 201))
  app.get('/organizations/:organization', serve('read_organization'))
  app.get('/organizations/:organization/candidates', serve('list_candidates'))
  app.post('/organizations/:organization/members', serve('add_member_by_email', 201))
  app.put('/organizations/:organization/members/:person', serve('set_member_role'))
  app.delete('/organizations/:organization/members/:person', serve('remove_member'))
  app.delete('/organizations/:organization/membership', serve('leave_organization'))
  // Caps above the agent (ADR 0005): the instance, an organization, a member, a person.
  app.put('/instance/cap', serve('set_spending_limit'))
  app.put('/organizations/:organization/cap', serve('set_spending_limit'))
  app.put('/organizations/:organization/members/:person/cap', serve('set_spending_limit'))
  app.put('/people/:person/cap', serve('set_spending_limit'))
  app.get('/instance/limits', serve('read_instance_limits'))
  app.get('/organizations/:organization/limits', serve('read_organization_limits'))
  app.get('/instance/admins', serve('list_administrators'))
  app.put('/instance/admins/:person', serve('add_administrator'))
  app.delete('/instance/admins/:person', serve('remove_administrator'))
  app.post('/setup', serve('use_setup_token'))
  app.get('/instance/permissions', serve('read_permissions', 200, ofInstance))
  app.put('/instance/permissions', serve('set_permission', 200, ofInstance))
  app.get(
    '/organizations/:organization/permissions',
    serve('read_permissions', 200, ofOrganization),
  )
  app.put('/organizations/:organization/permissions', serve('set_permission', 200, ofOrganization))
  app.get('/sign-up', serve('read_sign_up'))
  app.put('/sign-up', serve('set_sign_up'))
  app.post('/sign-up/invitations', serve('invite_to_sign_up'))
  app.delete('/sign-up/invitations/:email', serve('withdraw_invitation'))
  app.get('/accounts', serve('list_accounts'))
  app.delete('/accounts/:person', serve('erase_account'))
  app.post('/accounts/:person/link', serve('make_sign_in_link', 201))
  app.put('/accounts/:person/access', serve('give_access_back'))
  return app
}

/** What a person spent this month, which the meter of every screen shows. */
export function spendingRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
}): Hono<AuthorizedEnv> {
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))
  app.get('/', options.entry.serve('read_spending'))
  return app
}
