import type { Server } from '@modelcontextprotocol/server'
import { type Context, Hono } from 'hono'
import type { UpgradeWebSocket } from 'hono/ws'
import type { Agents } from './agents/port.ts'
import { agentsRoutes } from './agents/routes.ts'
import type { StreamServer } from './api/port.ts'
import { agentStreamRights } from './api/rights.ts'
import { apiRoutes } from './api/routes.ts'
import { wicaMcpRoutes } from './wica-mcp/routes.ts'
import { type PeopleOptions, peopleRoutes } from './people.ts'
import type { SyncLog } from './sync/port.ts'
import { embedding } from './auth/embed.ts'
import { sameOriginGuard } from './auth/origin.ts'
import { hashToken } from './auth/tokens.ts'
import {
  type ApiError,
  type EmbedView,
  GUEST_FINGERPRINT_HEADER,
  interfacePagesAt,
} from '@workers-intelligence-commons/wica-client/api'
import type { Authenticator, AuthStores, Identity } from './auth/port.ts'
import { adminRoutes } from './admin/routes.ts'
import { spendingRoutes } from './admin/spending.ts'
import type { AuthPages } from './auth/pages.ts'
import { type AuthMode, authentication } from './auth/routes.ts'
import type { ConsentStore } from './consent/port.ts'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import type { Consents } from './consent/port.ts'
import type { OrgStore } from './orgs/port.ts'
import type { Authorization } from './authz/port.ts'
import type { QuotaStore } from './quotas/port.ts'
import { createQuotas } from './quotas/quotas.ts'
import type { Secrets, SecretStore } from './secrets/port.ts'
import type { ConnectorStore } from './connectors/port.ts'
import type { SkillStore } from './skills/port.ts'
import { skillRoutes } from './skills/routes.ts'
import type { GuestsApart } from './account/port.ts'
import { accountRoutes } from './account/routes.ts'
import { createErasure } from './account/erasure.ts'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import { connectorRoutes } from './connectors/routes.ts'
import { connectorSignIn } from './connectors/sign-in.ts'
import type { ModelAccess, ModelAccessStore } from './models/port.ts'
import { modelRoutes } from './models/routes.ts'
import { machineCalls } from './machines/calls.ts'
import { type MachinesMcpContext, machinesMcpServer } from './machines/mcp.ts'
import { MACHINES_SERVER } from './machines/tools.ts'
import type { MachineCalls, MachineLinks, MachineStore } from './machines/port.ts'
import {
  type ManagerRefusal,
  machinesRoutes,
  type MachinesRoutesOptions,
} from './machines/routes.ts'

/** The adapters a composition root chooses, one for each port Wica uses. */
export type WicaPorts = {
  readonly health: HealthStore
  readonly auth: AuthStores
  readonly orgs: OrgStore
  /** Decides every action of Wica, on the roles `orgs` stores. */
  readonly authorization: Authorization
  /**
   * The identities the configuration names as the instance's first admins, which `authorization`
   * also knows; when there are none, the first person to sign up becomes an admin (ADR 0036).
   */
  readonly firstAdmins?: readonly Identity[]
  readonly quotas: QuotaStore
  readonly consent: ConsentStore
  readonly secrets: SecretStore
  readonly machines: MachineStore
  readonly connectors: ConnectorStore
  /** The sign-ins to providers of models in progress, and the warnings given (ADR 0022). */
  readonly models: ModelAccessStore
  readonly skills: SkillStore
}

/** How Wica reaches the Connectors people add (ADR 0017). */
export type ConnectorsOptions = {
  /** Which server addresses people may connect; only `https:` ones when absent. */
  readonly allow?: (url: URL) => boolean
  /** Reaches the servers and their authorization servers; the global `fetch` when absent. */
  readonly fetch?: typeof fetch
}

/**
 * What the machine endpoints need beyond storage: the platform's WebSocket and the suites. Without
 * `person`, the person of a request is the one Wica's authentication finds.
 */
export type MachinesOptions = Omit<MachinesRoutesOptions, 'store' | 'now' | 'person'> &
  Partial<Pick<MachinesRoutesOptions, 'person'>>

export type WicaOptions = {
  readonly ports: WicaPorts
  /** How people prove who they are: a single-person instance, or the sign-in methods turned on. */
  readonly auth: { readonly mode: AuthMode; readonly pages?: Partial<AuthPages> }
  /** Wica's clock. */
  readonly now: () => Date
  /** Absent, Wica serves no machine endpoint. */
  readonly machines?: MachinesOptions
  /**
   * Absent, Wica serves no agent endpoint: neither the agents' webhook addresses, nor the
   * public API under `/api`, nor the Wica MCP at `/mcp`.
   */
  readonly agents?: {
    readonly agents: Agents
    readonly newId: () => string
    /** The streams' log, which the API and the Wica MCP read. */
    readonly log: SyncLog
    /** Absent, the API serves streams over HTTP only. */
    readonly sockets?: {
      readonly server: StreamServer
      readonly upgradeWebSocket: UpgradeWebSocket
    }
    /** The models the agents call and the access people connect to them (ADR 0022). */
    readonly models: ModelAccess
  }
  /**
   * Where each person's agents live when they live apart from this server, which then authenticates
   * the agent endpoints' requests and forwards them there. Used only without `agents`.
   */
  readonly people?: PeopleOptions
  /** The people's secrets, which the API writes and lists; absent, the API offers none. */
  readonly secrets?: Secrets
  /** The consents of an official instance; absent, Wica shows no contributor setting. */
  readonly consents?: Consents
  /**
   * Origins besides Wica's own whose pages may act with a person's cookie, such as the
   * interface's development server.
   */
  readonly origins?: readonly string[]
  /**
   * The sites whose pages may hold Wica's guest chat (ADR 0029), as origins such as
   * `https://example.org`; absent or empty, no other site may.
   */
  readonly embedOrigins?: readonly string[]
  /** Messages a guest may send per day, counted in UTC days; 20 when absent (ADR 0016). */
  readonly guestDailyMessages?: number
  /**
   * The interface's public address, its origin and base path, such as `https://wica.app/space`,
   * where Wica sends a browser to the interface's pages (ADR 0041); absent, the interface is at
   * the root of Wica's own origin.
   */
  readonly interfaceAddress?: string
  /**
   * The network address a request came from, as the platform's proxy tells it. A guest's messages
   * count under its key and under its browser's fingerprint and this address, so new guest keys
   * do not give a browser more messages; absent, the fingerprint alone counts.
   */
  readonly clientAddress?: (request: Request) => string | undefined
  /** How the API's Connector routes reach the servers, served with the agents. */
  readonly connectors?: ConnectorsOptions
  /**
   * Each guest's conversations live apart from the people's, as in their own Durable Object on
   * Cloudflare, and this moves them to a person who signs in; absent, they live together.
   */
  readonly guestsApart?: GuestsApart
}

/** Messages a guest may send per day when the operator sets nothing else. */
export const GUEST_DAILY_MESSAGES = 20

/** Builds Wica's HTTP server from the adapters a platform chose. */
export function createWica({
  ports,
  auth,
  now,
  machines,
  agents,
  people,
  secrets,
  consents,
  origins,
  guestDailyMessages,
  connectors,
  clientAddress,
  guestsApart,
  embedOrigins = [],
  interfaceAddress = '',
}: WicaOptions): Hono {
  const pages = interfacePagesAt(interfaceAddress)
  const { routes, authenticator } = authentication({
    stores: ports.auth,
    orgs: ports.orgs,
    ...(ports.firstAdmins ? { firstAdmins: ports.firstAdmins } : {}),
    now,
    ...auth,
    pages: { home: pages.home, signIn: pages.signIn, consent: pages.consent, ...auth.pages },
    ...(interfaceAddress === '' ? {} : { interfaceAddress }),
  })
  const { authorization } = ports
  // Wica's own accounts, when they send no email: their admins set forgotten passwords.
  const passwords =
    auth.mode.kind === 'sign-in'
      ? auth.mode.methods.find(
          (method) => method.setPassword !== undefined && method.emailLinks !== true,
        )
      : undefined
  const app = new Hono()
  // Before the guard: a request it lets through from another site carries no cookie any more.
  if (embedOrigins.length > 0) app.use(embedding(embedOrigins))
  app
    .use(sameOriginGuard(origins ? { origins } : {}))
    .route('/health', healthRoutes(ports.health, now))
  if (machines) {
    const person =
      machines.person ??
      (async (c: Context) => machineManager(authenticator, authorization, c.req.raw))
    app.route(
      '/machines',
      machinesRoutes({
        approvalPage: (code) => `${pages.pair}?code=${encodeURIComponent(code)}`,
        ...machines,
        person,
        store: ports.machines,
        now,
        viewer: (personId) => ports.orgs.viewer(personId),
      }),
    )
  }
  // Administration reaches Wica's own storage, so it is served here even where each person's
  // agents live apart.
  app.route(
    '/api/admin',
    adminRoutes({
      authenticator,
      authorization,
      orgs: ports.orgs,
      // Setting a cap needs neither the period nor the wake-ups' default.
      quotas: createQuotas(ports.quotas, { period: { kind: 'month' }, dailyWakes: 0 }),
      now,
      people: ports.auth.people,
      sessions: ports.auth.sessions,
      signUp: ports.auth.signUp,
      ...(passwords ? { passwords } : {}),
    }),
  )
  // Before `/api/me`, whose routes would answer first.
  app.route(
    '/api/me/spending',
    spendingRoutes({
      authenticator,
      authorization,
      orgs: ports.orgs,
      quotas: createQuotas(ports.quotas, { period: { kind: 'month' }, dailyWakes: 0 }),
      now,
    }),
  )
  const limit = guestDailyMessages ?? GUEST_DAILY_MESSAGES
  // What a guest chat on another site learns before its first message (ADR 0029).
  app.get('/auth/embed', (c) =>
    embedOrigins.length === 0
      ? c.json({ error: 'NotOffered' } satisfies ApiError, 404)
      : c.json({ dailyMessages: limit } satisfies EmbedView),
  )
  if (agents) {
    app.route('/agents', agentsRoutes(agents.agents, agents.newId))
    const erasure = createErasure({
      agents: agents.agents,
      people: ports.auth.people,
      methods: auth.mode.kind === 'sign-in' ? auth.mode.methods : [],
      orgs: ports.orgs,
      skills: ports.skills,
      connectors: ports.connectors,
      secrets: ports.secrets,
      machines: ports.machines,
      ...(machines ? { disconnect: (id: string) => machines.links.disconnect(id) } : {}),
      models: ports.models,
      // Forgetting nodes needs neither the period nor the wake-ups' default.
      quotas: createQuotas(ports.quotas, { period: { kind: 'month' }, dailyWakes: 0 }),
      consents: ports.consent,
    })
    const { log, sockets } = agents
    // Before `/api`, whose routes would answer first.
    app.route(
      '/api/connectors',
      connectorRoutes({
        authenticator,
        authorization,
        store: ports.connectors,
        orgs: ports.orgs,
        now,
        newId: agents.newId,
        reservedNames: [MACHINES_SERVER],
        settingsPage: pages.connectors,
        ...(connectors?.allow ? { allow: connectors.allow } : {}),
        ...(secrets
          ? {
              secrets,
              signIn: connectorSignIn({
                store: ports.connectors,
                secrets,
                now,
                ...(connectors?.fetch ? { fetch: connectors.fetch } : {}),
              }),
            }
          : {}),
      }),
    )
    app.route('/api/models', modelRoutes({ authenticator, authorization, access: agents.models }))
    app.route(
      '/api/me',
      accountRoutes({
        authenticator,
        authorization,
        people: ports.auth.people,
        orgs: ports.orgs,
        agents: agents.agents,
        guests: ports.auth.guests,
        ...(guestsApart ? { guestsApart } : {}),
        log,
        skills: ports.skills,
        apiKeys: ports.auth.apiKeys,
        connectors: ports.connectors,
        conversationStream,
        now,
        erasure,
        ...(secrets ? { secrets } : {}),
        ...(consents ? { consents } : {}),
      }),
    )
    app.route(
      '/api/skills',
      skillRoutes({
        authenticator,
        authorization,
        store: ports.skills,
        orgs: ports.orgs,
        now,
        newId: agents.newId,
      }),
    )
    app.route(
      '/api',
      apiRoutes({
        notificationsPage: pages.notifications,
        models: agents.models,
        authenticator,
        authorization,
        agents: agents.agents,
        now,
        log,
        rights: agentStreamRights(agents.agents, authorization),
        async guestMessage(guestId, request) {
          const day = now().toISOString().slice(0, 10)
          // The counts of earlier days are of no use any more. Forgetting them can fail and be done
          // at the next message: the count of today does not depend on it.
          await ports.auth.guests.forgetCountsBefore(day)
          const counted = await ports.auth.guests.count(
            await guestKeys(guestId, request, clientAddress),
            day,
            limit,
          )
          if (!counted.ok || !counted.value) return counted
          // The guest is active today, so Wica keeps it for 30 more days (ADR 0029).
          const marked = await ports.auth.guests.markActive(guestId, now())
          return marked.ok ? counted : marked
        },
        ...(secrets ? { secrets } : {}),
        ...(consents ? { consents } : {}),
        ...(sockets ? { sockets } : {}),
      }),
    )
    app.route(
      '/mcp',
      wicaMcpRoutes({ authenticator, authorization, agents: agents.agents, log, now }),
    )
  } else if (people) {
    app.route('/', peopleRoutes(authenticator, ports.auth.people, people))
  }
  return app.route('/', routes)
}

/**
 * The keys a guest's message counts under: its guest key, and its browser, named by the hash of
 * the fingerprint the page sends and the request's network address, when either is known.
 */
async function guestKeys(
  guestId: string,
  request: Request,
  clientAddress: ((request: Request) => string | undefined) | undefined,
): Promise<string[]> {
  const fingerprint = request.headers.get(GUEST_FINGERPRINT_HEADER)?.trim().slice(0, 512) ?? ''
  const address = clientAddress?.(request)?.trim() ?? ''
  if (fingerprint === '' && address === '') return [`guest:${guestId}`]
  return [`guest:${guestId}`, `browser:${await hashToken(`${fingerprint}|${address}`)}`]
}

/**
 * The person a request acts as on their machines; `null` for no credential; refused for a guest,
 * an agent, or a credential the authorization does not let manage the person's machines, since
 * pairing a machine and choosing what it runs hand it the person's tool calls; unavailable when
 * the credential or the rights could not be read.
 */
async function machineManager(
  authenticator: Authenticator,
  authorization: Authorization,
  request: Request,
): Promise<string | null | ManagerRefusal> {
  const found = await authenticator.authenticate(request)
  if (!found.ok) return { refused: 'unavailable' }
  if (found.value === null) return null
  if (found.value.kind !== 'person') return { refused: 'forbidden' }
  const { personId } = found.value
  const allowed = await authorization.may(found.value, 'machine.manage', {
    kind: 'person',
    id: personId,
  })
  if (!allowed.ok) return { refused: 'unavailable' }
  return allowed.value ? personId : { refused: 'forbidden' }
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
