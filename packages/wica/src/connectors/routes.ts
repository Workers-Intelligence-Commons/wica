// The Connectors in the public API (ADR 0008), mounted under `/api/connectors`: each route reaches
// the service that does what it asks (ADR 0056) and adds no rule.

import { interfacePages } from '@workers-intelligence-commons/wica-client/api'
import { Hono } from 'hono'
import { type AuthorizedEnv, authenticated } from '../authz/port.ts'
import type { Authenticator } from '../auth/port.ts'
import { Refusal, type ServiceEntry } from '../services/port.ts'

/** Where the person lands after a sign-in, in Wica's interface. */
export const CONNECTORS_SETTINGS_PATH = interfacePages.connectors

export type ConnectorRoutesOptions = {
  readonly authenticator: Authenticator
  readonly entry: ServiceEntry
  /** The interface's page of the Connectors, where a sign-in ends. */
  readonly settingsPage?: string
  /**
   * Goes on with what waited for the account the person just signed in, and returns the
   * interface's page where it does, or `null` when nothing waited.
   */
  readonly signedIn?: (person: string, account: string) => Promise<string | null>
}

export function connectorRoutes(options: ConnectorRoutesOptions): Hono<AuthorizedEnv> {
  const { serve, reach } = options.entry
  const app = new Hono<AuthorizedEnv>()
  app.use(authenticated(options.authenticator))

  app.get('/', serve('list_connectors'))
  app.post('/', serve('connect_service', 201))
  // Before `/:connector`, which would read these as an id.
  app.get('/catalog', serve('list_known_services'))
  app.get('/clients', serve('list_registered_clients'))
  app.put('/clients/:service', serve('set_registered_client'))
  app.delete('/clients/:service', serve('remove_registered_client'))
  app.get(
    '/callback',
    reach('finish_connector_sign_in', async (c, done) => {
      const back = (query: string) =>
        c.redirect(`${options.settingsPage ?? CONNECTORS_SETTINGS_PATH}?${query}`, 303)
      if (done instanceof Refusal) {
        if (done.error === 'Forbidden' || done.error === 'StorageUnavailable') return null
        return back(`error=${encodeURIComponent(done.reason ?? done.error)}`)
      }
      const { connector, account } = done as { connector: string; account: string }
      const page = await options.signedIn?.(c.var.person, account)
      return page ? c.redirect(page, 303) : back(`connected=${encodeURIComponent(connector)}`)
    }),
  )
  app.patch('/:connector', serve('update_connector'))
  app.delete('/:connector', serve('remove_connector'))
  app.post('/:connector/accounts', serve('add_connector_account', 201))
  app.patch('/:connector/accounts/:account', serve('rename_connector_account'))
  app.delete('/:connector/accounts/:account', serve('remove_connector_account'))
  app.post('/:connector/accounts/:account/sign-in', serve('start_connector_sign_in'))
  app.put('/:connector/accounts/:account/key', serve('give_connector_key'))
  app.delete('/:connector/accounts/:account/credential', serve('sign_out_connector_account'))
  return app
}
