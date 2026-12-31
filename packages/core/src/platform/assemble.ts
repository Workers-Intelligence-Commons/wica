// Wica with its agents, assembled once for every platform (ADR 0010, 0018). A platform chooses
// its adapters, its model and its settings; this file holds the choices they all share: the
// quotas around each agent's model, the Machines MCP among each agent's tools, the notification
// channels, and Wica that serves them.

import type { ScriptMode } from '@workers-intelligence-commons/harness'
import { SPENDING_STOPS, SOURCE_LANGUAGE } from '@workers-intelligence-commons/wica-client/api'
import { usernames } from '../contacts/people.ts'
import { callerText } from '../services/port.ts'
import {
  ModelFailed,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { Effect, Result as Outcome } from 'effect'
import type { Hono } from 'hono'
import { platformFetch } from './fetch.ts'
import { isPublic } from './public-fetch.ts'
import type { UpgradeWebSocket } from 'hono/ws'
import {
  type Conversation,
  type Agents,
  isNewcomer,
  type NotificationChannel,
} from '../agents/port.ts'
import { computerChannel } from '../agents/adapters/computer/channel.ts'
import { ANSWERED_IN_WORDS } from '../agents/services.ts'
import { NEWCOMER_SERVICES } from '../agents/newcomer.ts'
import { createModelAccess, type PayingBank } from '../models/access.ts'
import { createPaying, type NoBank } from '../banks/paying.ts'
import type { Bank } from '../banks/port.ts'
import { WICA_VERSION } from '../version.ts'
import {
  type InstanceModel,
  type ModelAccess,
  NO_REAL_MODEL,
  NOT_LENT,
  TEST_PROVIDER,
} from '../models/port.ts'
import type { TestModelOptions } from '../models/test-provider.ts'
import { budgetPath } from '../agents/runner.ts'
import type { Principal } from '../auth/port.ts'
import type { AuthPages } from '../auth/pages.ts'
import type { AuthMode } from '../auth/routes.ts'
import type { Consents } from '../consent/port.ts'
import { connectorTools } from '../connectors/tools.ts'
import {
  type ConnectorsOptions,
  createWica,
  type WicaPorts,
  type MachinesOptions,
  type WicaOptions,
} from '../wica.ts'
import {
  asIn,
  callerOfAgent,
  callerOfCheck,
  knownOf,
  sharedThings,
  trustIn,
  decidingOf,
  wicaServices,
} from '../services.ts'
import { scriptedCalls } from '../services/scripted.ts'
import type { Scripts } from '../scripts/port.ts'
import type { Services } from '../services/port.ts'
import { checkedTools, servicePermission, serviceTools, lastingFor } from '../services/tools.ts'
import { backgroundMachineCalls } from '../machines/background.ts'
import { LOOK_AGAIN_MS, startedPrograms } from '../machines/programs.ts'
import { machineCalls } from '../machines/calls.ts'
import { forwardingMachine, machineFetch } from '../machines/forwarding.ts'
import type { LinkHost, MachineLinks, MachineTask } from '../machines/port.ts'
import type { MachineSockets } from '../machines/routes.ts'
import { MACHINES_SERVER, machinesTools } from '../machines/tools.ts'
import { machineResource } from '../machines/port.ts'
import { answeredPermissions, type ToolSources, toolsFor } from '../agents/assemble.ts'
import type { AccessServicesOptions } from '../authz/access-services.ts'
import {
  asAgent,
  asPerson,
  countAnswers,
  endingShares,
  readIn,
  THINGS_RIGHTS,
  whileAllowed,
  sharedThatFar,
} from '../authz/port.ts'
import { type TellRights, tellRights, toldPorts, toldStorage } from './told.ts'
import { withGrants } from '../grants/given.ts'
import { droppingUnshared } from '../grants/unshared.ts'
import { ofOthers } from '../skills/skills.ts'
import { agentSkills } from '../skills/tools.ts'
import { OWN_SKILLS } from '../agents/wicamarade.ts'
import { generalNoteOf } from '../notes/services.ts'
import { createQuotas } from '../quotas/quotas.ts'
import { guardsOf } from '../spending/limits.ts'
import { createLedger } from '../spending/meter.ts'
import type { SpentFor } from '../spending/port.ts'
import { mistralVoice } from '../voice/adapters/mistral.ts'
import { createVoice } from '../voice/voice.ts'
import { spentForOf } from '../spending/spent-for.ts'
import type { Elsewhere, Neighbour } from '../agents/elsewhere.ts'
import { type AgentsRuntimeOptions, agentsRuntime } from '../runtime.ts'
import type { EmailSender } from '../email/port.ts'
import type { SecretRef, Secrets } from '../secrets/port.ts'
import type { Wake } from '../sync/port.ts'
import { type ErasureFailure, forgetIdleGuests } from '../account/erasure.ts'
import { createFiles } from '../files/files.ts'
import type { InstanceSettings } from '../settings/port.ts'
import { createInstanceSettings } from '../settings/settings.ts'
import { type InstancePlatform, liveInstance } from './instance.ts'
import type { ObjectStore, StorageUnavailable } from '../files/port.ts'
import { fail, ok, type Result } from '../result.ts'

/** The store of the files' bytes (ADR 0072). */
export type FilesOptions = {
  /** Where the files are kept while the settings name no S3 service (ADR 0080). */
  readonly objects: ObjectStore
  /** The one person whose files this server serves, as in a person's Durable Object; absent, all. */
  readonly person?: string
}

export type AssembleWicaOptions = {
  readonly ports: WicaPorts
  /** The agents' storage on the platform's database, and the wake of their streams' readers. */
  readonly agentsStorage: AgentsRuntimeOptions['storage']
  readonly wake: Wake
  /**
   * The one place that ever runs these agents, by a name it keeps when it starts again: it then goes
   * on at once with those it was running, instead of waiting until another process may take them.
   * Absent where several processes may run them.
   */
  readonly place?: string
  /** Tells people whose agents live apart from these that their rights may have changed. */
  readonly tellElsewhere?: TellRights
  /** Finds a room or a folder that lives with another person's agents, apart from these. */
  readonly sharedElsewhere?: WicaOptions['sharedElsewhere']
  /** The agents of other people, where they live apart from these. */
  readonly elsewhere?: Elsewhere
  /** Where the files are kept, without which Wica does not start (ADR 0072). */
  readonly files: FilesOptions
  /** The platform's WebSocket upgrade, for the streams and the machines. */
  readonly upgradeWebSocket: UpgradeWebSocket
  readonly auth: { readonly mode: AuthMode; readonly pages?: Partial<AuthPages> }
  readonly now: () => Date
  /**
   * The settings of the instance (ADR 0080), when the composition root reads them too; those of
   * `ports` when absent.
   */
  readonly settings?: InstanceSettings
  /** What this platform lets the settings choose from. */
  readonly instance?: Omit<InstancePlatform, 'here' | 'model'>
  /** The instance's own model until its administrators set one, such as a demonstration's. */
  readonly defaultModel?: InstanceModel
  /**
   * Sends the requests of the providers' calls and their sign-ins, and those of the model servers
   * reached directly, such as a `fetch` that reaches only public addresses where a person could
   * name a private one (ADR 0049); the global `fetch` when absent.
   */
  readonly modelFetch?: typeof fetch
  /** How the Test provider streams its replies. */
  readonly testModels?: TestModelOptions
  /**
   * One person runs this Wica on their computer, so what it pays by itself is what they pay (ADR
   * 0088).
   */
  readonly alone?: boolean
  /**
   * The machines, which the agents reach through the Machines MCP. With `routes`, Wica also
   * serves the machine endpoints, where machines pair; their sockets arrive in this process and go
   * to `host`, or are forwarded as `sockets` says.
   */
  readonly machines?: {
    /** The way to the machines, wherever their sockets are, endpoints included. */
    readonly links: MachineLinks
    readonly routes?: Omit<MachinesOptions, 'links' | 'sockets'> &
      (
        | { readonly host: LinkHost; readonly heartbeatMs?: number }
        | { readonly sockets: Extract<MachineSockets, { kind: 'forward' }> }
      )
    /** How long a background call waits for an offline machine. */
    readonly backgroundWaitMs?: number
    /**
     * The person whose background calls this server takes up when it starts, when it serves the
     * agents of one person only, such as a person's Durable Object; absent, it takes up all.
     */
    readonly owner?: string
  }
  /** How Wica reaches the Connectors people add, whose tools the agents use. */
  readonly connectors?: Omit<ConnectorsOptions, 'clients'>
  /** The person's other tools, each used as a whole. */
  readonly toolSources?: (agent: Conversation) => readonly ToolsPort[]
  /** The channels that carry notifications, given how emails leave now; none when absent. */
  readonly channels?: (email: EmailSender | null) => readonly NotificationChannel[]
  /** How long a notification waits for the person to see what it is about; a few seconds when absent. */
  readonly notifyAfterMs?: number
  readonly secrets?: Secrets
  /**
   * Runs the searches of the notes (ADR 0058): without it, no one searches them. Also runs the
   * scripts agents write to be woken (ADR 0076), whose runs `secrets` seals: without
   * either, agents set no check.
   */
  readonly scripts?: Scripts
  /** Runs the scripts agents call their tools from (ADR 0104); absent, they call each tool themselves. */
  readonly turnScripts?: ScriptMode
  /** Told that a check or a notification waits for a moment, on a platform that sets an alarm. */
  readonly scheduled?: () => void
  /** Awaited before a script runs, on a platform that may end everything while one computes. */
  readonly begins?: () => Promise<unknown>
  readonly consents?: Consents
  /** A new secret for a webhook address; a random one when absent. */
  readonly newToken?: () => string
  /** Keeps work going after a request answered, such as `waitUntil` on Cloudflare. */
  readonly background?: (work: Promise<unknown>) => void
  readonly newId?: () => string
  /** The interface's public address, its origin and base path (ADR 0041). */
  readonly interfaceAddress?: string
  /** Wica's own origin as its deployment configures or binds it; the request's when absent. */
  readonly ownAddress?: (request: Request) => string
  /** The network address a request came from, as the platform's proxy tells it. */
  readonly clientAddress?: (request: Request) => string | undefined
  /** Erases the conversations of a person, wherever they live; those of these agents when absent. */
  readonly eraseConversations?: Agents['eraseOwner']
}

export type AssembledWica = {
  /** Wica's HTTP server. */
  readonly app: Hono
  /** The agents, whose `tick` the platform calls when their next timer is due. */
  readonly agents: Agents & { readonly drain: (agentId: string) => Promise<void> }
  /**
   * Forgets the guests idle for 30 days, with their conversations (ADR 0029): a platform whose
   * process keeps running calls it on a timer. Returns how many it forgot.
   */
  readonly forgetIdleGuests: () => Promise<Result<number, ErasureFailure>>
  /**
   * Keeps or removes the files that have waited for a day, and finishes what stopped half-way: a
   * platform whose process keeps running calls it on a timer (ADR 0072).
   */
  readonly tidyFiles: () => Promise<Result<void, StorageUnavailable>>
  /**
   * Goes on with a change of the files' place, and says whether
   * something is left to do (ADR 0080): a platform calls it every few seconds, as it costs nothing
   * while no change is under way.
   */
  readonly moveFiles: () => Promise<Result<boolean, StorageUnavailable>>
  /** Everything a person can do, which the routes and the agents' tools reach (ADR 0056). */
  readonly services: Services
  /** The thing of this kind and identifier that can be shared, as this server alone knows it. */
  readonly sharedThing: AccessServicesOptions['thingOf']
  /** What these agents do for those of others that live apart. */
  readonly neighbour: Neighbour
  /** Closes the connections the agents hold to their Connectors. */
  readonly close: () => Promise<void>
}

const randomId = () => crypto.randomUUID()

/**
 * Tells each conversation whose processes ended when their machine restarted, as a notification
 * of the Machines MCP, which wakes its agent (ADR 0012).
 */
export function tasksGoneNotices(
  notify: Pick<Agents, 'mcpNotification'>['mcpNotification'],
  background: (work: Promise<unknown>) => void,
): (tasks: readonly MachineTask[]) => void {
  return (tasks) => {
    for (const task of tasks) {
      if (task.conversationId === null) continue
      const body = `The process ${task.taskId} on the machine ${task.machineId} ended: the machine restarted.`
      background(
        notify(task.conversationId, MACHINES_SERVER, body, `gone:${task.machineId}:${task.taskId}`),
      )
    }
  }
}

const payingBank = ({ id, name, personId, provider }: Bank, asker?: string): PayingBank => ({
  id,
  name,
  ownerId: personId,
  provider,
  ...(asker === undefined ? {} : { asker }),
})

const noBank = ({ _tag }: NoBank): ModelFailed =>
  _tag === 'BankGone'
    ? new ModelFailed({
        message: SPENDING_STOPS.bankClosed,
        retryable: false,
        code: 'bank_closed',
      })
    : new ModelFailed({
        message: 'Wica could not read what pays for this.',
        retryable: true,
        code: 'access_unavailable',
      })

export function assembleWica(options: AssembleWicaOptions): AssembledWica {
  const { now } = options
  const tell = tellRights(options.wake, options.tellElsewhere)
  const ports = endingShares(toldPorts(droppingUnshared(options.ports), tell))
  const newId = options.newId ?? randomId
  const background =
    options.background ??
    ((work: Promise<unknown>) => void work.catch((error: unknown) => console.error(error)))
  const settings =
    options.settings ??
    createInstanceSettings({ store: ports.settings, secrets: options.secrets ?? null, now })
  const quotas = createQuotas(ports.quotas, {
    dailyWakes: () => settings.current().limits.dailyWakes,
  })
  // The agents are built below with a model and tools that need them back: an agent's budget path
  // reads the store, and a background call's outcome wakes its agent.
  const late: {
    agents?: Agents
    store?: Parameters<typeof budgetPath>[0]
    services?: Services
    startedProgram?: () => void
  } = {}
  const spentFor = spentForOf(async (agent) => {
    if (!late.store) throw new Error('the agents are not built yet')
    return budgetPath(late.store, agent)
  })
  /** Whoever's bank it is reads that someone waits, wherever they are. */
  const bankSpent = async (bankId: string, { personId }: SpentFor, agent: Conversation) => {
    if (personId === null) return
    const bank = await ports.banks.get(bankId)
    if (!bank.ok || bank.value === null) return
    const asked = await ports.banks.ask({ bankId, personId, roomId: agent.id, askedAt: now() })
    if (asked.ok && asked.value) await tell([bank.value.personId])
  }
  const ledger = createLedger({
    store: ports.spending,
    spentFor,
    guards: guardsOf(quotas, options.alone),
    bankRoom: ports.banks.left,
    bankSpent,
    now,
    newId,
  })
  const live = liveInstance({
    settings,
    platform: {
      several: true,
      ...options.instance,
      here: options.files.objects,
      ...(options.defaultModel ? { model: options.defaultModel } : {}),
    },
    records: ports.files,
    now,
    fetch: options.modelFetch ?? platformFetch,
    ledger,
    background,
  })
  const files = createFiles({
    places: live.places,
    maxBytes: () => settings.current().limits.fileMaxMb * 1_000_000,
    personMaxBytes: () => {
      const most = settings.current().limits.personFilesMb
      return most === undefined ? null : most * 1_000_000
    },
    ...(options.files.person === undefined ? {} : { person: options.files.person }),
    records: ports.files,
    now,
    apart: () => live.moves.apart(),
  })
  const servicesOf = (): Services => {
    if (!late.services) throw new Error('the services are not built yet')
    return late.services
  }

  const machines = options.machines
  const calls = machines
    ? machineCalls({
        store: ports.machines,
        links: machines.links,
        now,
        started: () => late.startedProgram?.(),
        // A person reaches the machines shared with their organizations.
        organizationsOf: async (personId) => {
          const viewer = await ports.orgs.viewer(personId)
          return viewer.ok
            ? { ok: true, value: [...viewer.value.organizations.keys()] }
            : { ok: false, failure: { _tag: 'StorageUnavailable', cause: viewer.failure } }
        },
      })
    : null
  const { authorization } = ports
  const send = options.modelFetch
  /** A person or an agent as the machines see it: they use a machine the authorization allows. */
  const machinePrincipal = (principal: Principal) => ({
    owner: principal.personId,
    mayUse: (machine: Parameters<typeof machineResource>[0]) =>
      authorization.may(principal, 'machine.use', machineResource(machine)),
  })
  /**
   * The one way through a machine (ADR 0047), for the model servers and the Connectors: each
   * request asks the authorization for the person or the agent, and a machine is named once, among
   * those its namer may use, then kept by its identifier. A request that carries secrets goes only
   * through the machine of a person who may manage them (ADR 0054), which `forwarding.ts` decides.
   */
  const reachMachines =
    machines && calls
      ? {
          // The forwarding fetch takes what `fetch` takes, without Bun's extra members.
          fetch: (principal: Principal, machineId: string, carried?: readonly SecretRef[]) =>
            machineFetch(
              { calls, links: machines.links, authorization },
              machinePrincipal(principal),
              machineId,
              carried,
            ) as typeof fetch,
          idOf: (principal: Principal, machine: string, carried?: readonly SecretRef[]) =>
            forwardingMachine(
              { calls, authorization },
              machinePrincipal(principal),
              machine,
              carried ?? [],
            ),
        }
      : null
  const allowedWhile = whileAllowed(options.wake)
  const paying = createPaying({
    banks: ports.banks,
    access: ports.access,
    contacts: ports.contacts,
    orgs: ports.orgs,
    authorization: ports.authorization,
    async hasModel(personId) {
      const reached = await models.reached({ principal: asPerson(personId) })
      return reached.ok
        ? ok(reached.value.some(({ provider }) => provider.id !== TEST_PROVIDER))
        : reached
    },
  })
  const models: ModelAccess = createModelAccess({
    store: ports.models,
    authorization: ports.authorization,
    providers: live.providers,
    known: live.knownProviders,
    instanceModel: live.model,
    async sharedWith(payer) {
      const reaching = await ports.access.sharedWith({
        personId: payer.kind === 'person' ? payer.personId : '',
        organizationIds: payer.kind === 'organization' ? [payer.organizationId] : [],
      })
      if (!reaching.ok) return reaching
      const used = reaching.value.filter(({ kind, level }) => kind === 'model' && level !== 'see')
      return ports.models.connections(used.map(({ id }) => id))
    },
    now,
    newId,
    meter: ledger.meter,
    async bankOf(agent) {
      const found = await paying.bankOf(agent)
      return found.ok
        ? ok(found.value && payingBank(found.value.bank, found.value.asker))
        : fail(noBank(found.failure))
    },
    async bankForNew(personId) {
      const found = await paying.bankForNew(personId)
      return found.ok ? ok(found.value && payingBank(found.value)) : fail(noBank(found.failure))
    },
    whileAllowed: allowedWhile,
    ...(options.secrets ? { secrets: options.secrets } : {}),
    ...(options.testModels ? { testModels: options.testModels } : {}),
    ...(send ? { fetch: send } : {}),
    // A provider that asks a coding agent to name itself, as OpenCode Go does, reads this.
    userAgent: `Wica/${WICA_VERSION}`,
    // A model server behind a machine is reached as any action of that machine is: for the
    // person or the agent, as the authorization lets them use it (ADR 0047, 0049).
    ...(reachMachines ? { machineFetch: reachMachines.fetch, machineOf: reachMachines.idOf } : {}),
  })
  const model = models.modelOf
  const voice = createVoice({
    providers: [mistralVoice({ fetch: options.modelFetch ?? platformFetch })],
    keyOf: models.keyOf,
    ledger,
    spentFor,
    bankSpent,
    whileAllowed: allowedWhile,
  })

  /** The conversation as it is now, with what it was given: a call may outlive the one it began with. */
  const current = async ({
    id,
    askedBy,
  }: Pick<Conversation, 'id' | 'askedBy'>): Promise<Conversation | null> => {
    if (!late.store) throw new Error('the agents are not built yet')
    const found = await late.store.conversation(id)
    if (!found.ok) throw new Error('the agent could not be read')
    return found.value && { ...found.value, ...(askedBy ? { askedBy } : {}) }
  }
  /**
   * Whether the conversation is out of the trash, and for a seat its agent and its channel too,
   * wherever they are kept: one put away has nothing run on a machine (ADR 0082).
   */
  const isKept = async (conversation: Conversation): Promise<boolean | null> => {
    if (conversation.deletedAt !== null) return false
    if (conversation.place?.kind !== 'seat') return true
    const { agent, channel } = conversation.place
    for (const id of [agent, channel]) {
      const found = await late.agents?.look(id)
      if (!found?.ok) return null
      if (found.value === null || found.value.deletedAt !== null) return false
    }
    return true
  }
  /** Names this process when it holds an agent or a background call. */
  const holder = newId()
  // Kept in the storage, so a call that a restart of Wica interrupted is taken up again below.
  const backgroundCalls =
    machines && calls
      ? backgroundMachineCalls({
          store: ports.machines,
          links: machines.links,
          calls,
          now,
          background,
          holder,
          whileAllowed: allowedWhile,
          // A background call asks the authorization for its conversation's agent as it is now.
          mayUse:
            ({ conversationId, askedBy }) =>
            async (machine) => {
              if (!late.store || !late.agents) throw new Error('the agents are not built yet')
              // One that does not say who asked for it, from an earlier Wica, may be anyone's.
              if (askedBy === null) return { ok: true, value: false }
              const asks = await late.agents.mayAsk(conversationId, askedBy)
              if (!asks.ok)
                return { ok: false, failure: { _tag: 'StorageUnavailable', cause: asks.failure } }
              if (!asks.value) return asks
              const agent = await late.store.conversation(conversationId)
              if (!agent.ok) return agent
              if (agent.value === null || (await isKept(agent.value)) === false)
                return { ok: true, value: false }
              return authorization.may(
                asAgent(agent.value),
                'machine.use',
                machineResource(machine),
              )
            },
          outcome: async (conversationId, callId, output, isError) => {
            const delivered = await late.agents?.backgroundOutcome(
              conversationId,
              callId,
              output,
              isError,
            )
            // An agent removed since the call started waits for nothing: the call is done with.
            return delivered && !delivered.ok && delivered.failure._tag === 'UnknownConversation'
              ? { ok: true }
              : delivered
          },
        })
      : null
  const programs = machines
    ? startedPrograms({
        store: ports.machines,
        links: machines.links,
        now,
        async mayUse(conversationId, machineId) {
          const agent = await late.store?.conversation(conversationId)
          const machine = await ports.machines.machine(machineId)
          // A conversation this Wica does not hold is looked at where it is kept.
          if (!agent?.ok || agent.value === null || !machine.ok || machine.value === null)
            return null
          if ((await isKept(agent.value)) === false) return false
          const used = machineResource(machine.value)
          const may = await authorization.may(asAgent(agent.value), 'machine.use', used)
          return may.ok ? may.value : null
        },
        async mayAsk(conversationId, askedBy) {
          const may = await late.agents?.mayAsk(conversationId, askedBy)
          return may?.ok ? may.value : null
        },
      })
    : null
  // One MCP client per Connector and agent, each Connector gated on its own placement; a server's
  // notification wakes the agent.
  const connectors = connectorTools({
    store: ports.connectors,
    authorization,
    organizationsOf: async (personId) => {
      const viewer = await ports.orgs.viewer(personId)
      return viewer.ok ? { ok: true, value: [...viewer.value.organizations.keys()] } : viewer
    },
    ...(options.secrets ? { secrets: options.secrets } : {}),
    notify: async (agentId, server, body, notificationId) =>
      late.agents?.mcpNotification(agentId, server, body, notificationId),
    now,
    ...(options.connectors?.fetch ? { fetch: options.connectors.fetch } : {}),
    clients: live.clients,
    ...(reachMachines ? { machines: reachMachines } : {}),
    newId,
    whileAllowed: allowedWhile,
    current,
  })
  const toolSources: ToolSources = (agent, askersOf) => {
    const space = { kind: 'person', id: agent.owner } as const
    const others = [
      connectors.forAgent(agent),
      // Any other source is used as a whole, as one Connector of the person.
      ...(options.toolSources?.(agent) ?? []).map((tools) =>
        toolsFor(authorization, agent, 'connector.use', space, tools),
      ),
    ]
    if (!machines || !calls || !backgroundCalls) return others
    const tools = machinesTools(
      {
        store: ports.machines,
        links: machines.links,
        calls,
        now,
        backgroundCalls,
        ...(machines.backgroundWaitMs === undefined
          ? {}
          : { backgroundWaitMs: machines.backgroundWaitMs }),
      },
      {
        owner: agent.owner,
        conversationId: agent.id,
        mayUse: async (machine) => {
          const found = await current(agent)
          if (found === null) return { ok: true, value: false }
          return authorization.may(asAgent(found), 'machine.use', machineResource(machine))
        },
        whileAllowed: allowedWhile,
        async managed(ids) {
          const things = ids.map((id) => ({
            kind: 'machine' as const,
            id,
            level: 'manage' as const,
          }))
          return new Set((await sharedThatFar(ports.access, things)).map(({ id }) => id))
        },
      },
      askersOf,
    )
    return [toolsFor(authorization, agent, 'machine.use', space, tools), ...others]
  }

  // The channels are the same until emails leave another way.
  let channels: { email: EmailSender | null; made: readonly NotificationChannel[] } | null = null
  const channelsOf = (email: EmailSender | null) => {
    if (channels?.email !== email || channels === null)
      channels = {
        email,
        made: [
          ...(options.channels?.(email) ?? []),
          ...(options.channels && machines
            ? [computerChannel({ machines: ports.machines, links: machines.links })]
            : []),
        ],
      }
    return channels.made
  }

  const decides = decidingOf(ports)
  const names = usernames({ store: ports.contacts, people: ports.auth.people, now })
  const runtime = agentsRuntime({
    ...(options.elsewhere ? { elsewhere: options.elsewhere } : {}),
    ...(options.turnScripts ? { turnScripts: options.turnScripts } : {}),
    files,
    knownTo: knownOf(options),
    storage: (changed) => {
      const storage = options.agentsStorage(changed)
      // Told outside of what keeps the grants, which is where a change of them is seen.
      const store = paying.withPayers(withGrants(storage.store, ports.grants))
      const told = toldStorage({ ...storage, store }, tell)
      late.store = told.store
      return told
    },
    wake: options.wake,
    model,
    async usernames(ids) {
      const found = await names.of(ids)
      return found.ok ? found.value : new Map()
    },
    async managed(ids) {
      const things = ids.map((id) => ({ kind: 'agent' as const, id, level: 'manage' as const }))
      return new Set((await sharedThatFar(ports.access, things)).map(({ id }) => id))
    },
    async apart(one, other) {
      const between = await ports.contacts.between(one, other)
      // What cannot be read is kept from both.
      return !between.ok || between.value.blocked || between.value.blocks
    },
    async sharedRooms(personId) {
      const viewer = await ports.orgs.viewer(personId)
      if (!viewer.ok) return viewer
      const shared = await ports.access.sharedWith({
        personId,
        organizationIds: [...viewer.value.organizations.keys()],
      })
      return shared.ok ? ok(new Set(shared.value.map(({ id }) => id))) : shared
    },
    async languageOf(personId) {
      const person = await ports.auth.people.get(personId)
      if (!person.ok || person.value === null) return SOURCE_LANGUAGE
      const { language, systemLanguage } = person.value
      return language === 'system' ? (systemLanguage ?? SOURCE_LANGUAGE) : language
    },
    skillsOfOthers: ofOthers(ports.skills),
    async personName(personId) {
      const person = await ports.auth.people.get(personId)
      return (person.ok && person.value?.name) || 'Someone'
    },
    // Read before each turn, so that a change at any level holds from the next one (ADR 0065).
    chosenModel: async (agent) => {
      await settings.refresh()
      const chosen = await models.chosen(agent)
      if (chosen.ok) return { model: chosen.value.model, reasoning: chosen.value.reasoning }
      const { _tag } = chosen.failure
      if (_tag === 'NoModelOfTheirOwn') return { unavailable: NOT_LENT }
      if (_tag === 'NoRealModel') return { unavailable: NO_REAL_MODEL }
      return { unavailable: 'Wica could not tell which model to use. It tries again next time.' }
    },
    toolSources,
    ...(programs
      ? {
          async leavePrograms(conversationIds: readonly string[]) {
            const left = await programs.leave(conversationIds)
            // The commands that still run for them end too.
            if (left.ok) await tell([])
            return left
          },
        }
      : {}),
    forgetRooms: (ids) => ports.buttons.forgetRooms(ids),
    permissions: decides,
    answers: ports.permissions,
    // An agent made before notes keeps its pinned memory as its general note (ADR 0058).
    generalNote: async (agentId) =>
      generalNoteOf(
        ports.notes,
        agentId,
        async () => {
          const memory = await late.store?.memory(agentId)
          return memory?.ok ? memory.value : ''
        },
        now(),
      ),
    skills: agentSkills({
      own: OWN_SKILLS,
      store: ports.skills,
      orgs: ports.orgs,
      authorization,
      grants: ports.grants,
    }),
    services: {
      checked: (agent, journal, tools) =>
        checkedTools(tools, {
          services: servicesOf,
          callerOf: async (callId) =>
            callerOfAgent(await asIn(journal, agent, callId), callId, trustIn(journal, agent)),
        }),
      tools: (agent, journal) =>
        toolsFromPromise(
          serviceTools({
            services: servicesOf,
            mode: agent.toolMode,
            withAgent: agent.agent !== null,
            ...(isNewcomer(agent) ? { only: NEWCOMER_SERVICES } : {}),
            openedWith: async (id) => {
              const opened = (await journal.read(id)).find(({ kind }) => kind === 'opened')
              return opened?.kind === 'opened' ? opened.tools.map(({ name }) => name) : []
            },
            callerOf: async (callId) =>
              callerOfAgent(await asIn(journal, agent, callId), callId, trustIn(journal, agent)),
          }),
        ),
      check: (agent, request, agreed) =>
        servicePermission(
          servicesOf(),
          callerOfAgent(agent, request.callId, async () => request.trust),
          request,
          agreed,
        ),
      lasting: (agent, request) =>
        lastingFor(
          servicesOf(),
          callerOfAgent(agent, request.callId, async () => request.trust),
          request,
        ),
      forget: (conversationId, callIds) =>
        callIds === undefined
          ? ports.calls.forgetCaller(callerText({ kind: 'agent', agentId: conversationId }))
          : ports.calls.forgetCalls(
              callerText({ kind: 'agent', agentId: conversationId }),
              callIds,
            ),
      refuse: (conversationId, callId, reason) =>
        ports.calls.move(
          { caller: callerText({ kind: 'agent', agentId: conversationId }), callId },
          ['waiting'],
          { status: 'denied', wait: null, state: null, reason },
          now(),
        ),
      scripted: (agent, check, tools) => {
        return scriptedCalls({
          services: servicesOf,
          tools,
          conversationId: agent.id,
          callerOf: (callId) => callerOfCheck(agent, check, callId, readIn(asAgent(agent))),
          now,
        })
      },
      ofCheck: ({ agentId, id }) => {
        const caller = callerText({ kind: 'check', agentId, checkId: id })
        return {
          withdraw: () => ports.calls.withdraw(caller),
          forget: (callIds) =>
            callIds === undefined
              ? ports.calls.forgetCaller(caller)
              : ports.calls.forgetCalls(caller, callIds),
        }
      },
    },
    ...(options.scripts && options.secrets
      ? {
          checks: {
            scripts: options.scripts,
            seal: options.secrets,
            ...(options.scheduled ? { scheduled: options.scheduled } : {}),
            ...(options.begins ? { begins: options.begins } : {}),
          },
        }
      : {}),
    channels: () => channelsOf(live.email()),
    ...(options.notifyAfterMs === undefined ? {} : { notifyAfterMs: options.notifyAfterMs }),
    ...(options.scheduled ? { scheduled: options.scheduled } : {}),
    quotas,
    countAnswer: countAnswers({ authorization, guests: ports.auth.guests, now }),
    authorization,
    forgetFolders: (ids) => ports.access.forgetFolders(ids),
    now,
    newId,
    newToken: options.newToken ?? (() => newId().replaceAll('-', '')),
    holder: options.place ?? holder,
    background,
    embeddings: (agent) => live.embeddings(() => spentFor(agent, { kind: 'instance' })),
  })
  late.agents = runtime.agents
  if (backgroundCalls) {
    background(
      backgroundCalls.resume(machines?.owner).then((resumed) => {
        if (!resumed.ok)
          throw new Error('could not read the background calls to take up', {
            cause: resumed.failure.cause,
          })
      }),
    )
  }

  const machinesOptions = (
    routes: NonNullable<NonNullable<AssembleWicaOptions['machines']>['routes']>,
  ): MachinesOptions => {
    const links = machines?.links as MachineLinks
    if ('sockets' in routes) return { ...routes, links }
    const { host, heartbeatMs, ...rest } = routes
    return {
      ...rest,
      links,
      sockets: {
        kind: 'here',
        host,
        suites: routes.suites,
        suite: routes.suite,
        upgradeWebSocket: options.upgradeWebSocket,
        tasksGone: tasksGoneNotices(runtime.agents.mcpNotification, background),
        ...(heartbeatMs === undefined ? {} : { heartbeatMs }),
      },
    }
  }

  const wica: WicaOptions = {
    ports,
    auth: options.auth,
    now,
    ...(machines?.routes ? { machines: machinesOptions(machines.routes) } : {}),
    agents: {
      agents: runtime.agents,
      async accessChanged(conversationId) {
        await runtime.accessChanged(conversationId)
        lookAtPrograms(conversationId)
      },
      newId,
      files,
      shelf: runtime.shelf,
      said: runtime.said,
      log: runtime.log,
      scripts: options.scripts,
      sockets: { server: runtime.server, upgradeWebSocket: options.upgradeWebSocket },
      models,
      voice,
      paying,
      tell,
      alone: options.alone === true,
    },
    ...(options.secrets ? { secrets: options.secrets } : {}),
    ...(options.consents ? { consents: options.consents } : {}),
    refreshed: () => settings.refresh(),
    administration: live.administration,
    scim: () => settings.current().scim,
    connectors: {
      ...options.connectors,
      clients: live.clients,
      ...(reachMachines ? { machines: reachMachines } : {}),
      // A page of a Connector reaches the account that brought it, as its agent's permissions allow.
      pages: {
        connectors,
        isPublic,
        async decide(agent, request) {
          const answer = await Effect.runPromise(
            Effect.result(answeredPermissions(decides, agent).check(request)),
          )
          return Outcome.isSuccess(answer) ? answer.success : null
        },
      },
    },
    ...(options.ownAddress ? { ownAddress: options.ownAddress } : {}),
    ...(options.clientAddress ? { clientAddress: options.clientAddress } : {}),
    ...(options.eraseConversations ? { eraseConversations: options.eraseConversations } : {}),
    ...(options.interfaceAddress ? { interfaceAddress: options.interfaceAddress } : {}),
    ...(options.sharedElsewhere ? { sharedElsewhere: options.sharedElsewhere } : {}),
  }
  /** Looks at the programs left running on machines, whose right may have ended. */
  const lookAtPrograms = (changed?: string) =>
    background((programs?.look(changed) ?? Promise.resolve(null)).then(() => undefined))
  late.startedProgram = lookAtPrograms
  const unlisten = programs
    ? options.wake.listen(THINGS_RIGHTS, (event) => {
        if (event.kind === 'rights') lookAtPrograms()
      })
    : null
  let lookAgain: { readonly from: number; readonly due: Date | null } | null = null
  /** When to look at those programs again, for what ends without a word, such as at a date. */
  const lookInTime = async (): Promise<Date | null> => {
    if (programs === null) return null
    if (lookAgain === null || now().getTime() >= lookAgain.from) {
      const due = await programs.look()
      lookAgain = { from: due?.getTime() ?? now().getTime() + LOOK_AGAIN_MS, due }
    }
    return lookAgain.due
  }
  const services = wicaServices(wica)
  late.services = services
  /** Has what someone wrote in a channel of another place answer what the seat kept here asks. */
  const answerInWords: Neighbour['answer'] = async (id, writer, seen) => {
    const doing = await runtime.agents.neighbour.doing(id, seen)
    if (!doing.ok) return doing
    const decision = { answer: 'deny', reason: ANSWERED_IN_WORDS }
    for (const callId of doing.value.asks) {
      const kept = { caller: callerText({ kind: 'agent', agentId: id }), callId }
      if (!(await services.answerableInWords(kept))) continue
      const given = { conversation: id, callId, decision }
      await services.byPerson(asPerson(writer), 'decide_call', given)
    }
    return { ok: true, value: undefined }
  }
  const app = createWica({ ...wica, services })
  const { sharedElsewhere: _elsewhere, ...here } = wica
  return {
    app,
    sharedThing: sharedThings(here),
    neighbour: {
      ...runtime.agents.neighbour,
      answer: answerInWords,
      async accessChanged(id) {
        await wica.agents?.accessChanged(id)
        return { ok: true, value: undefined }
      },
    },
    services,
    agents: {
      ...runtime.agents,
      async tick() {
        await settings.refresh()
        const ticked = await runtime.agents.tick()
        const again = await lookInTime()
        return ticked.ok && again !== null && (ticked.value === null || again < ticked.value)
          ? { ok: true, value: again }
          : ticked
      },
    },
    forgetIdleGuests: () =>
      forgetIdleGuests({
        guests: ports.auth.guests,
        people: ports.auth.people,
        eraseConversations: (ownerId) => runtime.agents.eraseOwner(ownerId),
        now,
      }),
    async moveFiles() {
      await settings.refresh()
      return live.moves.step()
    },
    async tidyFiles() {
      await settings.refresh()
      const settled = await runtime.settleFiles()
      const cleared = await files.clear()
      return settled.ok ? cleared : settled
    },
    close: async () => {
      unlisten?.()
      await connectors.close()
    },
  }
}
