import type { Server } from '@modelcontextprotocol/server'
import { Hono } from 'hono'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import { machineCalls } from './machines/calls.ts'
import type { MachineLinks } from './machines/links.ts'
import { type MachinesMcpContext, machinesMcpServer } from './machines/mcp.ts'
import type { MachineCalls, MachineStore } from './machines/port.ts'
import { machinesRoutes, type MachinesRoutesOptions } from './machines/routes.ts'

/** The adapters a composition root chooses, one for each port the hub uses. */
export type HubPorts = { readonly health: HealthStore; readonly machines: MachineStore }

/** What the machine endpoints need beyond storage: the platform's WebSocket, the suites, the person. */
export type MachinesOptions = Omit<MachinesRoutesOptions, 'store' | 'now'>

export type HubOptions = {
  readonly ports: HubPorts
  /** The hub's clock. */
  readonly now: () => Date
  /** Absent, the hub serves no machine endpoint. */
  readonly machines?: MachinesOptions
}

/** Builds the hub's HTTP server from the adapters a platform chose. */
export function createHub({ ports, now, machines }: HubOptions): Hono {
  const app = new Hono().route('/health', healthRoutes(ports.health, now))
  if (machines) app.route('/machines', machinesRoutes({ ...machines, store: ports.machines, now }))
  return app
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
