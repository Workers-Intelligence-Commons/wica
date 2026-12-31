// The settings of the instance in the public API (ADR 0008, 0080), mounted under
// `/api/admin/instance/settings`: each route reaches the service that does what it asks (ADR 0056)
// and adds no rule.

import { Hono } from 'hono'
import type { Authenticator } from '../auth/port.ts'
import { authenticated, type AuthorizedEnv } from '../authz/port.ts'
import type { ServiceEntry } from '../services/port.ts'

export function settingRoutes(options: {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
}): Hono<AuthorizedEnv> {
  const { serve } = options.entry
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))
  app.get('/', serve('read_instance_settings'))
  app.put('/model', serve('set_instance_model'))
  app.delete('/model', serve('remove_instance_model'))
  app.put('/providers/:provider', serve('offer_provider'))
  app.put('/ways/:way', serve('set_provider_way'))
  app.put('/linked-billing', serve('set_linked_billing'))
  app.delete('/linked-billing', serve('remove_linked_billing'))
  app.put('/clients/:vendor', serve('set_connector_client'))
  app.delete('/clients/:vendor', serve('remove_connector_client'))
  app.put('/email', serve('set_email'))
  app.delete('/email', serve('remove_email'))
  app.post('/email/trial', serve('send_trial_email'))
  app.put('/search', serve('set_history_search'))
  app.delete('/search', serve('remove_history_search'))
  app.put('/limits', serve('set_server_limits'))
  app.put('/proxy', serve('set_proxy'))
  app.post('/proxy/trial', serve('try_proxy'))
  app.delete('/proxy', serve('remove_proxy'))
  app.post('/scim/token', serve('make_scim_token', 201))
  app.put('/scim/groups', serve('set_scim_groups'))
  app.put('/scim/claim', serve('set_scim_claim'))
  app.delete('/scim', serve('remove_scim'))
  app.put('/files/service', serve('set_files_service'))
  app.put('/files/here', serve('keep_files_here'))
  app.put('/files/without', serve('change_place_without_missing_files'))
  app.put('/files/given-up', serve('give_up_files_service'))
  app.delete('/files/move', serve('stop_moving_files'))
  app.delete('/files/left', serve('leave_files_service'))
  app.post('/check/:setting', serve('check_instance_setting'))
  return app
}
