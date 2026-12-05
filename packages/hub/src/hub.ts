import { Hono } from 'hono'
import type { ConsentStore } from './consent/port.ts'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import type { OrgStore } from './orgs/port.ts'
import type { QuotaStore } from './quotas/port.ts'

/** The adapters a composition root chooses, one for each port the hub uses. */
export type HubPorts = {
  readonly health: HealthStore
  readonly orgs: OrgStore
  readonly quotas: QuotaStore
  readonly consent: ConsentStore
}

export type HubOptions = {
  readonly ports: HubPorts
  /** The hub's clock. */
  readonly now: () => Date
}

/** Builds the hub's HTTP server from the adapters a platform chose. */
export function createHub({ ports, now }: HubOptions): Hono {
  return new Hono().route('/health', healthRoutes(ports.health, now))
}
