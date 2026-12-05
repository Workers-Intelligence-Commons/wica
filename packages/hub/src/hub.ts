import type { Server } from '@modelcontextprotocol/server'
import { type Context, Hono } from 'hono'
import type { UpgradeWebSocket } from 'hono/ws'
import type { Agents } from './agents/port.ts'
import { agentsRoutes } from './agents/routes.ts'
import type { StreamServer } from './api/port.ts'
import { agentStreamRights } from './api/rights.ts'
import { apiRoutes } from './api/routes.ts'
import { hubMcpRoutes } from './hubmcp/routes.ts'
import { type PeopleOptions, peopleRoutes } from './people.ts'
import type { SyncLog } from './sync/port.ts'
import { sameOriginGuard } from './auth/origin.ts'
import { ALL_RIGHTS, type Authenticator, type AuthStores, within } from './auth/port.ts'
import type { AuthPages } from './auth/pages.ts'
import { type AuthMode, authentication } from './auth/routes.ts'
import type { ConsentStore } from './consent/port.ts'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import type { Consents } from './consent/port.ts'
import type { OrgStore } from './orgs/port.ts'
import type { QuotaStore } from './quotas/port.ts'
import type { Secrets, SecretStore } from './secrets/port.ts'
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

/**
 * What the machine endpoints need beyond storage: the platform's WebSocket and the suites. Without
 * `person`, the person of a request is the one the hub's authentication finds.
 */
export type MachinesOptions = Omit<MachinesRoutesOptions, 'store' | 'now' | 'person'> &
  Partial<Pick<MachinesRoutesOptions, 'person'>>

export type HubOptions = {
  readonly ports: HubPorts
  /** How people prove who they are: a single-person hub, or the sign-in methods turned on. */
  readonly auth: { readonly mode: AuthMode; readonly pages?: Partial<AuthPages> }
  /** The hub's clock. */
  readonly now: () => Date
  /** Absent, the hub serves no machine endpoint. */
  readonly machines?: MachinesOptions
  /**
   * Absent, the hub serves no agent endpoint: neither the agents' webhook addresses, nor the
   * public API under `/api`, nor the Hub MCP at `/mcp`.
   */
  readonly agents?: {
    readonly agents: Agents
    readonly newId: () => string
    /** The streams' log, which the API and the Hub MCP read. */
    readonly log: SyncLog
    /** Absent, the API serves streams over HTTP only. */
    readonly sockets?: {
      readonly server: StreamServer
      readonly upgradeWebSocket: UpgradeWebSocket
    }
  }
  /**
   * Where each person's agents live when they live apart from this hub, which then authenticates
   * the agent endpoints' requests and forwards them there. Used only without `agents`.
   */
  readonly people?: PeopleOptions
  /** The people's secrets, which the API writes and lists; absent, the API offers none. */
  readonly secrets?: Secrets
  /** The consents of an official instance; absent, the hub shows no contributor setting. */
  readonly consents?: Consents
  /**
   * Origins besides the hub's own whose pages may act with a person's cookie, such as the
   * interface's development server.
   */
  readonly origins?: readonly string[]
}

/** Builds the hub's HTTP server from the adapters a platform chose. */
export function createHub({
  ports,
  auth,
  now,
  machines,
  agents,
  people,
  secrets,
  consents,
  origins,
}: HubOptions): Hono {
  const { routes, authenticator } = authentication({ stores: ports.auth, now, ...auth })
  const app = new Hono()
    .use(sameOriginGuard(origins ? { origins } : {}))
    .route('/health', healthRoutes(ports.health, now))
  if (machines) {
    const person = machines.person ?? (async (c: Context) => personOf(authenticator, c.req.raw))
    app.route('/machines', machinesRoutes({ ...machines, person, store: ports.machines, now }))
  }
  if (agents) {
    app.route('/agents', agentsRoutes(agents.agents, agents.newId))
    const { log, sockets } = agents
    app.route(
      '/api',
      apiRoutes({
        authenticator,
        agents: agents.agents,
        now,
        log,
        rights: agentStreamRights(agents.agents),
        ...(secrets ? { secrets } : {}),
        ...(consents ? { consents } : {}),
        ...(sockets ? { sockets } : {}),
      }),
    )
    app.route('/mcp', hubMcpRoutes({ authenticator, agents: agents.agents, log, now }))
  } else if (people) {
    app.route('/', peopleRoutes(authenticator, people))
  }
  return app.route('/', routes)
}

/**
 * The person a request acts as on their machines, or `null` for a guest, an agent, no credential,
 * or a credential that does not hold every right: pairing a machine and choosing what it runs
 * hand it the person's tool calls, which a narrower API key or OAuth token may not grant.
 */
async function personOf(authenticator: Authenticator, request: Request): Promise<string | null> {
  const found = await authenticator.authenticate(request)
  if (!found.ok || found.value?.kind !== 'person') return null
  return within([ALL_RIGHTS], found.value.rights) ? found.value.personId : null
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
