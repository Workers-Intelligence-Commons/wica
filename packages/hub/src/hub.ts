import { Hono } from 'hono'
import type { AuthStores } from './auth/port.ts'
import type { AuthPages } from './auth/pages.ts'
import { type AuthMode, authentication } from './auth/routes.ts'
import type { ConsentStore } from './consent/port.ts'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import type { OrgStore } from './orgs/port.ts'
import type { QuotaStore } from './quotas/port.ts'
import type { SecretStore } from './secrets/port.ts'

/** The adapters a composition root chooses, one for each port the hub uses. */
export type HubPorts = {
  readonly health: HealthStore
  readonly auth: AuthStores
  readonly orgs: OrgStore
  readonly quotas: QuotaStore
  readonly consent: ConsentStore
  readonly secrets: SecretStore
}

export type HubOptions = {
  readonly ports: HubPorts
  /** How people prove who they are: a single-person hub, or the sign-in methods turned on. */
  readonly auth: { readonly mode: AuthMode; readonly pages?: Partial<AuthPages> }
  /** The hub's clock. */
  readonly now: () => Date
}

/** Builds the hub's HTTP server from the adapters a platform chose. */
export function createHub({ ports, auth, now }: HubOptions): Hono {
  const { routes } = authentication({ stores: ports.auth, now, ...auth })
  return new Hono().route('/health', healthRoutes(ports.health, now)).route('/', routes)
}
