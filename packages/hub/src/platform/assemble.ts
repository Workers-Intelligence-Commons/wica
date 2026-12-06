// The hub with its agents, assembled once for every platform (ADR 0010, 0018). A platform chooses
// its adapters, its model and its settings; this file holds the choices they all share: the
// quotas around each agent's model, the Machines MCP among each agent's tools, the notification
// channels, and the hub that serves them.

import type { ModelPort, ToolsPort } from '@workers-intelligence-commons/harness'
import type { Hono } from 'hono'
import type { UpgradeWebSocket } from 'hono/ws'
import type { Agent, Agents, Embeddings, NotificationChannel } from '../agents/port.ts'
import { builtinModels, type FindModel, modelCatalog } from '../agents/model.ts'
import { budgetPath } from '../agents/runner.ts'
import type { AuthPages } from '../auth/pages.ts'
import type { AuthMode } from '../auth/routes.ts'
import type { Consents } from '../consent/port.ts'
import { createHub, type HubPorts, type MachinesOptions } from '../hub.ts'
import { backgroundMachineCalls } from '../machines/background.ts'
import { machineCalls } from '../machines/calls.ts'
import type { MachineLinks } from '../machines/links.ts'
import type { MachineTask } from '../machines/port.ts'
import { MACHINES_SERVER, machinesTools } from '../machines/tools.ts'
import { quotaModel, type TokenPrices, tokenCost } from '../quotas/model.ts'
import type { QuotaFailure, QuotaPath, QuotaPeriod } from '../quotas/port.ts'
import { createQuotas } from '../quotas/quotas.ts'
import { type AgentsRuntimeOptions, agentsRuntime } from '../runtime.ts'
import type { Secrets } from '../secrets/port.ts'
import type { Wake } from '../sync/port.ts'

export type { TokenPrices }

/**
 * How the hub counts what agents use. A single-person hub counts nothing (ADR 0003); a hub of
 * several people checks every cap before a model call and records its cost after it (ADR 0005).
 */
export type QuotaSettings =
  | { readonly kind: 'none' }
  | {
      readonly kind: 'caps'
      /** Wake-ups an agent may take per day when it has no limit of its own. */
      readonly dailyWakes: number
      /** What tokens cost, in the unit the caps count. */
      readonly prices: TokenPrices
      readonly period?: QuotaPeriod
      /** Told of a cost that went through but could not be recorded. */
      readonly unrecorded?: (failure: QuotaFailure, path: QuotaPath, amount: number) => void
    }

export type AssembleHubOptions = {
  readonly ports: HubPorts
  /** The agents' storage on the platform's database, and the wake of their streams' readers. */
  readonly agentsStorage: AgentsRuntimeOptions['storage']
  readonly wake: Wake
  /** The platform's WebSocket upgrade, for the streams and the machines. */
  readonly upgradeWebSocket: UpgradeWebSocket
  readonly auth: { readonly mode: AuthMode; readonly pages?: Partial<AuthPages> }
  readonly now: () => Date
  /** The model of every agent that names none: the operator's. */
  readonly defaultModel: ModelPort
  /**
   * The models an agent can name as `<provider>/<model>`, which call the provider with the key
   * the agent's payer stored in the secrets. pi-ai's built-in providers when absent.
   */
  readonly findModel?: FindModel
  readonly quotas: QuotaSettings
  /**
   * The machines connected to this process, which the agents reach through the Machines MCP.
   * With `routes`, the hub also serves the machine endpoints, where machines pair and connect.
   */
  readonly machines?: {
    readonly links: MachineLinks
    readonly routes?: Omit<MachinesOptions, 'links' | 'upgradeWebSocket'>
    /** How long a background call waits for an offline machine. */
    readonly backgroundWaitMs?: number
  }
  /** The person's other tools, such as Connectors. */
  readonly toolSources?: (agent: Agent) => readonly ToolsPort[]
  readonly channels?: readonly NotificationChannel[]
  readonly embeddings?: Embeddings
  readonly secrets?: Secrets
  readonly consents?: Consents
  /** A new secret for a webhook address; a random one when absent. */
  readonly newToken?: () => string
  /** Keeps work going after a request answered, such as `waitUntil` on Cloudflare. */
  readonly background?: (work: Promise<unknown>) => void
  readonly newId?: () => string
}

export type AssembledHub = {
  /** The hub's HTTP server. */
  readonly app: Hono
  /** The agents, whose `tick` the platform calls when their next timer is due. */
  readonly agents: Agents & { readonly drain: (agentId: string) => Promise<void> }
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
      const body = `The process ${task.taskId} on the machine ${task.machineId} ended: the machine restarted.`
      background(
        notify(task.conversationId, MACHINES_SERVER, body, `gone:${task.machineId}:${task.taskId}`),
      )
    }
  }
}

export function assembleHub(options: AssembleHubOptions): AssembledHub {
  const { ports, now } = options
  const newId = options.newId ?? randomId
  const background =
    options.background ??
    ((work: Promise<unknown>) => void work.catch((error: unknown) => console.error(error)))
  const settings = options.quotas
  const quotas = createQuotas(ports.quotas, {
    period: settings.kind === 'caps' ? (settings.period ?? { kind: 'month' }) : { kind: 'month' },
    dailyWakes: settings.kind === 'caps' ? settings.dailyWakes : Number.MAX_SAFE_INTEGER,
  })
  // The agents are built below with a model and tools that need them back: a sub-agent's path
  // reads the store, and a background call's outcome wakes its agent.
  const late: { agents?: Agents; store?: Parameters<typeof budgetPath>[0] } = {}

  const catalog = modelCatalog({
    defaultModel: options.defaultModel,
    find: options.findModel ?? builtinModels(),
    ...(options.secrets ? { secrets: options.secrets } : {}),
  })
  const model = (agent: Agent): ModelPort => {
    const base = catalog(agent)
    if (settings.kind === 'none') return base
    return quotaModel(base, {
      quotas,
      pathOf: async () => {
        if (!late.store) throw new Error('the agents are not built yet')
        return budgetPath(late.store, agent)
      },
      cost: tokenCost(settings.prices),
      now,
      unrecorded: settings.unrecorded ?? (() => undefined),
    })
  }

  const machines = options.machines
  const calls = machines
    ? machineCalls({ store: ports.machines, links: machines.links, now })
    : null
  // Kept in the storage, so a call that a restart of the hub interrupted is taken up again below.
  const backgroundCalls =
    machines && calls
      ? backgroundMachineCalls({
          store: ports.machines,
          links: machines.links,
          calls,
          now,
          background,
          outcome: async (conversationId, callId, output, isError) => {
            const delivered = await late.agents?.backgroundOutcome(
              conversationId,
              callId,
              output,
              isError,
            )
            // An agent removed since the call started waits for nothing: the call is done with.
            return delivered && !delivered.ok && delivered.failure._tag === 'UnknownAgent'
              ? { ok: true }
              : delivered
          },
        })
      : null
  const toolSources = (agent: Agent): readonly ToolsPort[] => {
    const others = options.toolSources?.(agent) ?? []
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
      { owner: agent.owner, conversationId: agent.id },
    )
    return [tools, ...others]
  }

  const runtime = agentsRuntime({
    storage: (changed) => {
      const storage = options.agentsStorage(changed)
      late.store = storage.store
      return storage
    },
    wake: options.wake,
    model,
    toolSources,
    channels: options.channels ?? [],
    quotas,
    orgs: ports.orgs,
    now,
    newId,
    newToken: options.newToken ?? (() => newId().replaceAll('-', '')),
    holder: newId(),
    background,
    ...(options.embeddings ? { embeddings: options.embeddings } : {}),
  })
  late.agents = runtime.agents
  if (backgroundCalls) {
    background(
      backgroundCalls.resume().then((resumed) => {
        if (!resumed.ok)
          throw new Error('could not read the background calls to take up', {
            cause: resumed.failure.cause,
          })
      }),
    )
  }

  const app = createHub({
    ports,
    auth: options.auth,
    now,
    ...(machines?.routes
      ? {
          machines: {
            tasksGone: tasksGoneNotices(runtime.agents.mcpNotification, background),
            ...machines.routes,
            links: machines.links,
            upgradeWebSocket: options.upgradeWebSocket,
          },
        }
      : {}),
    agents: {
      agents: runtime.agents,
      newId,
      log: runtime.log,
      sockets: { server: runtime.server, upgradeWebSocket: options.upgradeWebSocket },
    },
    ...(options.secrets ? { secrets: options.secrets } : {}),
    ...(options.consents ? { consents: options.consents } : {}),
  })
  return { app, agents: runtime.agents }
}
