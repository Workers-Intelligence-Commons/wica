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
import { crossOrigin, pageOrigins, sameOriginGuard } from './auth/origin.ts'
import { hashToken } from './auth/tokens.ts'
import {
  GUEST_FINGERPRINT_HEADER,
  interfacePagesAt,
} from '@workers-intelligence-commons/wica-client/api'
import type { Authenticator, AuthStores } from './auth/port.ts'
import { readRules } from './api/bodies.ts'
import { grantable } from './api/grantable.ts'
import { adminRoutes } from './admin/routes.ts'
import { spendingRoutes } from './admin/spending.ts'
import type { AuthPages } from './auth/pages.ts'
import { type AuthMode, authentication } from './auth/routes.ts'
import type { ConsentStore } from './consent/port.ts'
import type { HealthStore } from './health/port.ts'
import { healthRoutes } from './health/routes.ts'
import type { Consents } from './consent/port.ts'
import type { OrgStore } from './orgs/port.ts'
import { type Authorization, guestIdOf, isGuest, placed, type RuleStore } from './authz/port.ts'
import type { QuotaStore } from './quotas/port.ts'
import { createQuotas } from './quotas/quotas.ts'
import type { Secrets, SecretStore } from './secrets/port.ts'
import type { ConnectorMachines, ConnectorStore } from './connectors/port.ts'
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
import { CHATGPT_CALLBACK_PATH } from './models/sign-ins/chatgpt.ts'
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
  /** Decides every action of Wica, on the roles and administrators `orgs` stores. */
  readonly authorization: Authorization
  /** The rules on tool calls of the instance and of each organization (ADR 0040). */
  readonly rules: RuleStore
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
  /** Reaches the servers of the Connectors behind a machine (ADR 0047); absent, none is. */
  readonly machines?: ConnectorMachines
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
   * The interface's public address, its origin and base path, such as `https://wica.app/space`,
   * where Wica sends a browser to the interface's pages (ADR 0041); absent, the interface is at
   * the root of Wica's own origin.
   */
  readonly interfaceAddress?: string
  /**
   * Wica's own origin as its deployment configures it, or as the address its server is bound
   * on, such as `https://wica.app` or `http://127.0.0.1:3000`. A provider's sign-in sends the
   * browser back there, and ChatGPT's runs only when it is a loopback address (ADR 0050). Absent,
   * the origin the request names, which its `Host` header writes: a deployment people reach over
   * a network sets it.
   */
  readonly ownAddress?: (request: Request) => string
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
  connectors,
  clientAddress,
  guestsApart,
  ownAddress,
  interfaceAddress = '',
}: WicaOptions): Hono {
  const pages = interfacePagesAt(interfaceAddress)
  const { routes, authenticator } = authentication({
    stores: ports.auth,
    orgs: ports.orgs,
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
  // The interface may live at another origin than the server, as on the official instance
  // (ADR 0042): its pages act with the person's cookie, and no other origin does.
  const pagesAllowed = pageOrigins(interfaceAddress, origins)
  app
    .use(crossOrigin(pagesAllowed))
    .use(sameOriginGuard({ origins: pagesAllowed }))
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
        mayPlace: async (c, machineId, placement) => {
          const found = await authenticator.authenticate(c.req.raw)
          if (!found.ok || found.value === null) return null
          const decided = await authorization.may(
            found.value,
            'resource.place',
            placed('machine', machineId, placement),
          )
          return decided.ok ? decided.value : null
        },
      }),
    )
  }
  // Erasing an account reaches each person's conversations, so only where they live here.
  const erasure = agents
    ? createErasure({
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
    : undefined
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
      rules: ports.rules,
      readRules,
      ...(passwords ? { passwords } : {}),
      ...(erasure ? { erasure } : {}),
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
  if (agents) {
    app.route('/agents', agentsRoutes(agents.agents, agents.newId))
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
        ...(connectors?.machines ? { machines: connectors.machines } : {}),
        ...(secrets
          ? {
              secrets,
              signIn: connectorSignIn({
                store: ports.connectors,
                secrets,
                now,
                ...(connectors?.fetch ? { fetch: connectors.fetch } : {}),
                ...(connectors?.machines ? { machines: connectors.machines } : {}),
              }),
            }
          : {}),
      }),
    )
    // ChatGPT's sign-in comes back on the path OpenAI's own client uses, and lands where the
    // other providers' sign-ins come back.
    app.get(CHATGPT_CALLBACK_PATH, (c) => {
      const to = new URL(c.req.url)
      to.pathname = '/api/models/sign-ins/callback'
      return app.fetch(new Request(to.href, c.req.raw), c.env)
    })
    app.route(
      '/api/models',
      modelRoutes({
        authenticator,
        authorization,
        access: agents.models,
        orgs: ports.orgs,
        ...(ownAddress ? { ownAddress } : {}),
        backPage: pages.modelSignIn,
      }),
    )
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
        ...(erasure ? { erasure } : {}),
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
        orgs: ports.orgs,
        grantable: grantable({
          authorization,
          orgs: ports.orgs,
          machines: ports.machines,
          skills: ports.skills,
          models: agents.models,
        }),
        async countMessage(personId, limit, request) {
          const day = now().toISOString().slice(0, 10)
          // The counts of earlier days are of no use any more. Forgetting them can fail and be done
          // at the next message: the count of today does not depend on it.
          await ports.auth.guests.forgetCountsBefore(day)
          const counted = await ports.auth.guests.count(
            await messageKeys(personId, request, clientAddress),
            day,
            limit,
          )
          if (!counted.ok || !counted.value || !isGuest(personId)) return counted
          // The guest is active today, so Wica keeps it for 30 more days (ADR 0029, 0040).
          const marked = await ports.auth.guests.markActive(guestIdOf(personId), now())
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
 * The keys a limited person's message counts under: the person, such as a guest by its key, and
 * its browser, named by the hash of the fingerprint the page sends and the request's network
 * address, when either is known.
 */
async function messageKeys(
  personId: string,
  request: Request,
  clientAddress: ((request: Request) => string | undefined) | undefined,
): Promise<string[]> {
  const own = isGuest(personId) ? `guest:${guestIdOf(personId)}` : `person:${personId}`
  const fingerprint = request.headers.get(GUEST_FINGERPRINT_HEADER)?.trim().slice(0, 512) ?? ''
  const address = clientAddress?.(request)?.trim() ?? ''
  if (fingerprint === '' && address === '') return [own]
  return [own, `browser:${await hashToken(`${fingerprint}|${address}`)}`]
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
  if (found.value.kind !== 'person' || isGuest(found.value.personId))
    return { refused: 'forbidden' }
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
