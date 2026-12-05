import { Hono } from 'hono'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import type { SecretStore } from './secrets/port.ts'

/** The adapters a composition root chooses, one for each port the hub uses. */
export type HubPorts = { readonly health: HealthStore; readonly secrets: SecretStore }

export type HubOptions = {
  readonly ports: HubPorts
  /** The hub's clock. */
  readonly now: () => Date
}

/** Builds the hub's HTTP server from the adapters a platform chose. */
export function createHub({ ports, now }: HubOptions): Hono {
  return new Hono().route('/health', healthRoutes(ports.health, now))
}
