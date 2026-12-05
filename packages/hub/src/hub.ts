import type { Server } from '@modelcontextprotocol/server'
import { Hono } from 'hono'
import type { Agents } from './agents/port.ts'
import { agentsRoutes } from './agents/routes.ts'
import type { AuthStores } from './auth/port.ts'
import type { AuthPages } from './auth/pages.ts'
import { type AuthMode, authentication } from './auth/routes.ts'
import type { ConsentStore } from './consent/port.ts'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import type { OrgStore } from './orgs/port.ts'
import type { QuotaStore } from './quotas/port.ts'
import type { SecretStore } from './secrets/port.ts'
import { machineCalls } from './machines/calls.ts'
import type { MachineLinks } from './machines/links.ts'
import { type MachinesMcpContext, machinesMcpServer } from './machines/mcp.ts'
import type { MachineCalls, MachineStore } from './machines/port.ts'
import { machinesRoutes, type MachinesRoutesOptions } from './machines/routes.ts'

/** The adapters a composition root chooses, one for each port the hub uses. */
export type HubPorts = {
  readonly health: HealthStore
  readonly auth: AuthStores
  readonly orgs: OrgStore
  readonly quotas: QuotaStore
  readonly consent: ConsentStore
  readonly secrets: SecretStore
  readonly machines: MachineStore
}

/** What the machine endpoints need beyond storage: the platform's WebSocket, the suites, the person. */
export type MachinesOptions = Omit<MachinesRoutesOptions, 'store' | 'now'>

export type HubOptions = {
  readonly ports: HubPorts
  /** How people prove who they are: a single-person hub, or the sign-in methods turned on. */
  readonly auth: { readonly mode: AuthMode; readonly pages?: Partial<AuthPages> }
  /** The hub's clock. */
  readonly now: () => Date
  /** Absent, the hub serves no machine endpoint. */
  readonly machines?: MachinesOptions
  /** Absent, the hub serves no agent endpoint, such as the agents' webhook addresses. */
  readonly agents?: { readonly agents: Agents; readonly newId: () => string }
}

/** Builds the hub's HTTP server from the adapters a platform chose. */
export function createHub({ ports, auth, now, machines, agents }: HubOptions): Hono {
  const { routes } = authentication({ stores: ports.auth, now, ...auth })
  const app = new Hono().route('/health', healthRoutes(ports.health, now))
  if (machines) app.route('/machines', machinesRoutes({ ...machines, store: ports.machines, now }))
  if (agents) app.route('/agents', agentsRoutes(agents.agents, agents.newId))
  return app.route('/', routes)
}

/**
 * Calls to a person's machines, and the Machines MCP server for one conversation, over the
 * machines connected to `links`.
 */
export function machinesAccess(deps: {
  readonly store: MachineStore
  readonly links: MachineLinks
  readonly now: () => Date
}): { readonly calls: MachineCalls; readonly mcpServer: (context: MachinesMcpContext) => Server } {
  const calls = machineCalls(deps)
  return { calls, mcpServer: (context) => machinesMcpServer({ ...deps, calls }, context) }
}
