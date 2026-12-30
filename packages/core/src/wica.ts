import { voiceRoutes } from './voice/routes.ts'
import { journalsOf } from './agents/port.ts'
import { Refusal } from './services/port.ts'
import { countAnswers, giveBackAnswers } from './authz/daily.ts'
import type { ConversationEntry } from '@workers-intelligence-commons/wica-client/api'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { Server } from '@modelcontextprotocol/server'
import { Hono } from 'hono'
import { agentsRoutes } from './agents/routes.ts'
import { linkRoutes } from './links/open.ts'
import { copyRoutes } from './gifts/open.ts'
import { agentStreamRights } from './api/rights.ts'
import { apiRoutes } from './api/routes.ts'
import { wicaMcpRoutes } from './wica-mcp/routes.ts'
import { peopleRoutes } from './people.ts'
import { crossOrigin, pageOrigins, sameOriginGuard } from './auth/origin.ts'
import { interfacePagesAt } from '@workers-intelligence-commons/wica-client/api'
import { adminRoutes } from './admin/routes.ts'
import { bankRoutes } from './banks/routes.ts'
import { spendingRoutes } from './spending/routes.ts'
import { authentication, identityRoutes } from './auth/routes.ts'
import { healthRoutes } from './health/routes.ts'
import { settingRoutes } from './settings/routes.ts'
import { skillRoutes } from './skills/routes.ts'
import { accountRoutes } from './account/routes.ts'
import { reachOf } from './agents/reach.ts'
import { fileRoutes } from './files/routes.ts'

import { connectorRoutes } from './connectors/routes.ts'
import { callerOfProgram, knownOf, offersOf, shownOf, wicaServices } from './services.ts'
import { serviceEntry, callerNamed } from './services/port.ts'
import { modelRoutes } from './models/routes.ts'
import { LOOPBACK_CALLBACK_PATH } from './models/sign-in.ts'
import { machineCalls } from './machines/calls.ts'
import { type MachinesMcpContext, machinesMcpServer } from './machines/mcp.ts'
import type { MachineCalls, MachineLinks, MachineStore } from './machines/port.ts'
import { machinesRoutes } from './machines/routes.ts'
import type { WicaOptions } from './options.ts'
import { type AuthorizedEnv, authenticated, rightsOf } from './authz/port.ts'

export type { ConnectorsOptions, MachinesOptions, WicaOptions, WicaPorts } from './options.ts'

/** Builds Wica's HTTP server from the adapters a platform chose. */
export function createWica(options: WicaOptions): Hono {
  const {
    ports,
    auth,
    now,
    machines,
    agents,
    people,
    origins,
    ownAddress,
    interfaceAddress = '',
  } = options
  const services = options.services ?? wicaServices(options)
  const entry = serviceEntry(services, callerOfProgram, ownAddress)
  /** Whether what acts for a person is served by the server their agents live on. */
  const apart = !agents && people !== undefined
  const pages = interfacePagesAt(interfaceAddress)
  const { routes, authenticator, guests } = authentication({
    stores: ports.auth,
    orgs: ports.orgs,
    now,
    ...auth,
    ...(options.scim ? { scim: options.scim } : {}),
    ...(options.clientAddress ? { clientAddress: options.clientAddress } : {}),
    // The guest is forgotten like any other, once idle.
    async guestCame(guest, personId) {
      // What a link no longer opens for the guest stays closed to their account.
      const removed = await ports.links.removeToo(guest, personId)
      if (!removed.ok) return removed
      // What they spent of a bank stays counted for them.
      const spent = await ports.banks.handOver(guest, personId)
      return spent.ok ? ports.access.handOver(guest, personId) : spent
    },
    pages: { home: pages.home, signIn: pages.signIn, consent: pages.consent, ...auth.pages },
    ...(interfaceAddress === '' ? {} : { interfaceAddress }),
  })
  const { authorization } = ports
  /** The interface's page of a conversation, whose address starts with its owner (ADR 0041). */
  const roomOf = async (id: string): Promise<string | null> => {
    const found = await agents?.agents.find(id)
    if (!found?.ok || found.value === null) return null
    const { owner, organizationId, agent } = found.value
    const path = [organizationId ?? owner, ...(agent === null ? ['c'] : []), id]
    return `${interfaceAddress.replace(/\/+$/u, '')}/${path.map(encodeURIComponent).join('/')}`
  }
  const app = new Hono()
  const { refreshed } = options
  if (refreshed)
    app.use(async (_c, next) => {
      await refreshed()
      await next()
    })
  // The interface may live at another origin than the server, as on the official instance
  // (ADR 0042): its pages act with the person's cookie, and no other origin does.
  const pagesAllowed = pageOrigins(interfaceAddress, origins)
  app
    .use(crossOrigin(pagesAllowed))
    .use(sameOriginGuard({ origins: pagesAllowed }))
    .route('/health', healthRoutes(ports.health, now))
  if (machines) {
    app.route(
      '/machines',
      machinesRoutes({
        approvalPage: (code) => `${pages.pair}?code=${encodeURIComponent(code)}`,
        ...machines,
        authenticator,
        ...(apart ? {} : { entry }),
        store: ports.machines,
        now,
      }),
    )
  }
  if (!apart) {
    app.route('/api/admin', adminRoutes({ authenticator, entry }))
    if (options.administration)
      app.route('/api/admin/instance/settings', settingRoutes({ authenticator, entry }))
    app.route(
      '/auth',
      identityRoutes({
        authenticator,
        entry,
        own: auth.mode.kind === 'sign-in' && auth.mode.signIn.way === 'wica',
      }),
    )
  }
  if (agents) {
    app.route('/agents', agentsRoutes(agents.agents, agents.newId))
    const { sockets } = agents
    // Before `/api` and `/api/me`, whose routes would answer first.
    app.route('/api/me/spending', spendingRoutes({ authenticator, entry }))
    app.route('/api/banks', bankRoutes({ authenticator, entry }))
    app.route(
      '/api/connectors',
      connectorRoutes({
        authenticator,
        entry,
        settingsPage: pages.connectors,
        // What waited for this account goes on by itself, in the conversation it waits in.
        async signedIn(person, account) {
          const waiting = await ports.calls.waiting(person)
          if (!waiting.ok) return null
          let page: string | null = null
          for (const call of waiting.value) {
            if (call.wait?.for !== 'sign-in' || call.wait.account !== account) continue
            const caller = callerNamed(call.caller)
            if (caller?.kind === 'check')
              await agents.agents.checkAnswered(person, caller.agentId, caller.checkId)
            if (caller?.kind !== 'agent') continue
            const { agentId } = caller
            const woken = await agents.agents.answerTool(person, agentId, call.callId, {})
            if (woken.ok) page ??= await roomOf(agentId)
          }
          return page
        },
      }),
    )
    // A sign-in that comes back on the loopback path lands where the others come back.
    app.get(LOOPBACK_CALLBACK_PATH, (c) => {
      const to = new URL(c.req.url)
      to.pathname = '/api/models/sign-ins/callback'
      return app.fetch(new Request(to.href, c.req.raw), c.env)
    })
    app.route(
      '/api/models',
      modelRoutes({ authenticator, entry, access: agents.models, backPage: pages.modelSignIn }),
    )
    app.route('/api/me', accountRoutes({ authenticator, entry }))
    const requests = new Hono<AuthorizedEnv>()
    requests.use(authenticated(authenticator))
    requests.get('/', entry.serve('list_requests'))
    requests.get('/:caller/:callId', entry.serve('read_waiting_request'))
    requests.post('/', entry.serve('answer_request'))
    app.route('/api/requests', requests)
    app.route('/api/skills', skillRoutes({ authenticator, entry }))
    app.route(
      '/api',
      fileRoutes({
        authenticator,
        files: agents.files,
        onShelf: agents.shelf.filesOf,
        reach: reachOf(agents.agents, rightsOf(authorization, ports.orgs)),
        knownTo: knownOf(options),
      }),
    )
    app.route(
      '/api',
      voiceRoutes({
        authenticator,
        voice: agents.voice,
        reach: reachOf(agents.agents, rightsOf(authorization, ports.orgs)),
        async mayStart(principal, organizationId) {
          const rights = rightsOf(authorization, ports.orgs)
          if (await rights.denyOwn(principal, 'conversation.start')) return false
          if (organizationId === null) return true
          const viewer = await ports.orgs.viewer(principal.personId)
          const role = viewer.ok ? viewer.value.organizations.get(organizationId) : undefined
          return role !== undefined && role !== 'viewer'
        },
        async itemOf(conversation, id) {
          for (const journal of journalsOf(conversation).toReversed()) {
            const read = await agents.log.snapshot(conversationStream(journal))
            if (!read.ok) return new Refusal('StorageUnavailable')
            const found = read.value.entries.find(({ key }) => key === id)
            if (found) return (found.value as unknown as ConversationEntry).item
          }
          return null
        },
        countAnswer: countAnswers({ authorization, guests: ports.auth.guests, now }),
        giveBackAnswer: giveBackAnswers(ports.auth.guests, now),
      }),
    )
    app.route(
      '/api',
      apiRoutes({
        notificationsPage: pages.notifications,
        authenticator,
        entry,
        log: shownOf(options, agents),
        rights: agentStreamRights(agents.agents, authorization),
        ...(sockets ? { sockets } : {}),
      }),
    )
    app.route('/mcp', wicaMcpRoutes({ authenticator, services, programOf: callerOfProgram, now }))
  } else if (people) {
    app.route('/', peopleRoutes(authenticator, ports.auth.people, people))
  }
  app.route(
    '/auth/links',
    linkRoutes({
      stores: ports.auth,
      authenticator,
      guests,
      links: ports.links,
      access: ports.access,
      orgs: ports.orgs,
      now,
    }),
  )
  app.route(
    '/auth/copies',
    copyRoutes({ ...offersOf(options), tries: ports.auth.tries, authenticator, guests, now }),
  )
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
