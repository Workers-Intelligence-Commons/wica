// The Machines MCP: the MCP server Wica serves to its agents, to act on the person's machines.
// Its tool list never changes, whatever machines are online: every tool takes the machine as a
// parameter, and a machine's Local servers go through two fixed tools.

import { Server } from '@modelcontextprotocol/server'
import { MACHINE_TOOLS } from '../protocol/index.ts'
import type { WhileAllowed } from '../authz/port.ts'
import { nameOnly } from '../services/port.ts'
import type { Visibility } from '../orgs/port.ts'
import { fail, type Result } from '../result.ts'
import type {
  CallFailure,
  CallMode,
  Machine,
  MachineCalls,
  MachineTarget,
  SendDecision,
  MachineLinks,
  MachineStore,
  ToolResult,
} from './port.ts'

const MACHINE = {
  type: 'string',
  description: "The machine's identifier, as list_machines gives it; its whole name does too",
}

type Tool = {
  readonly name: string
  readonly description: string
  readonly inputSchema: {
    readonly type: 'object'
    readonly properties: Record<string, unknown>
    readonly required?: readonly string[]
  }
  readonly annotations?: Record<string, unknown>
}

/** The Machines MCP's name for each of the machine's tools that it renames. */
const RENAMED: Record<string, { name: string; description: string }> = {
  list_local_tools: {
    name: 'list_machine_tools',
    description:
      "Lists the tools of a machine's Local servers and of the programs attached to it, such as the editor of a `wica acp` session, and the servers its policy refused. When the person allows it on the machine, it also lists tools that see, click and write in its applications: call this first when a task needs an application of theirs.",
  },
  call_local_tool: {
    name: 'call_machine_tool',
    description:
      "Calls a tool of a machine's Local server or attached program, or one that uses its applications, named `<server>__<tool>` as list_machine_tools gives it.",
  },
}

/** Every machine tool, with the machine as its first parameter. */
const FORWARDED: readonly (Tool & { readonly machineTool: string })[] = MACHINE_TOOLS.map(
  (tool) => {
    const renamed = RENAMED[tool.name]
    const schema = tool.inputSchema as {
      properties: Record<string, unknown>
      required?: readonly string[]
    }
    return {
      name: renamed?.name ?? tool.name,
      description: renamed?.description ?? tool.description,
      machineTool: tool.name,
      inputSchema: {
        type: 'object',
        properties: { machine: MACHINE, ...schema.properties },
        required: ['machine', ...(schema.required ?? [])],
      },
      annotations: tool.annotations,
    }
  },
)

export const MACHINES_MCP_TOOLS: readonly Tool[] = [
  {
    name: 'list_machines',
    description:
      "Lists the person's machines: their identifiers and names, whether they are online, and what they run.",
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true },
  },
  ...FORWARDED.map((tool) => ({
    name: tool.name,
    description: tool.description,
    inputSchema: tool.inputSchema,
    ...(tool.annotations ? { annotations: tool.annotations } : {}),
  })),
]

const text = (value: string, isError = false): ToolResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError: true } : {}),
})

/** The failure's tag travels in `_meta`, so a caller tells failures apart without reading text. */
export const CALL_FAILURE_META = 'wica/call-failure'

export function failed(failure: CallFailure): ToolResult {
  const message = {
    UnknownMachine: () => `No machine is named ${'machine' in failure ? failure.machine : ''}.`,
    MachineOffline: () => `The machine ${'machine' in failure ? failure.machine : ''} is offline.`,
    DeadlineExceeded: () =>
      `The machine ${'machine' in failure ? failure.machine : ''} did not come back in time.`,
    ConnectionLost: () =>
      `The connection to ${'machine' in failure ? failure.machine : ''} dropped during the call; it may have acted.`,
    StorageUnavailable: () => 'Wica cannot reach its storage.',
    LinkUnavailable: () => 'Wica cannot reach the connections of its machines.',
  }[failure._tag]()
  return { ...text(message, true), _meta: { [CALL_FAILURE_META]: failure._tag } }
}

export type MachinesMcpContext = {
  readonly owner: string
  /** The conversation whose agent uses this server; the processes it starts belong to it. */
  readonly conversationId: string
  /** The people other than the agent's owner who asked for its calls (ADR 0082). */
  readonly askedBy?: readonly string[]
  /**
   * Whether the conversation may use the machine or endpoint, as the authorization decides;
   * absent, it uses every machine and endpoint of `owner`. One it may not use looks unknown.
   */
  readonly mayUse?: (
    machine: Pick<Machine, 'id' | 'owner' | 'visibility'>,
  ) => Promise<Result<boolean, { readonly _tag: string; readonly cause: unknown }>>
  /**
   * Those of these machines someone else than their owner may manage, and so rename. An agent reads
   * their names, and those of the machines of others, only as names (ADR 0082); absent, whole.
   */
  readonly managed?: (machines: readonly string[]) => Promise<ReadonlySet<string>>
  /** Stops a call that runs once `mayUse` says no; absent, a call that began runs to its end. */
  readonly whileAllowed?: WhileAllowed
}

export type MachinesToolDeps = {
  readonly store: MachineStore
  readonly links: MachineLinks
  readonly calls: MachineCalls
}

/**
 * The target the conversation names by `machine`, when it may use it. A machine it may not use
 * looks unknown.
 */
export async function usableTarget(
  deps: Pick<MachinesToolDeps, 'calls'>,
  context: Pick<MachinesMcpContext, 'owner' | 'mayUse'>,
  machine: string,
): Promise<Result<MachineTarget, CallFailure>> {
  const found = await deps.calls.find(context.owner, machine)
  if (!found.ok || !context.mayUse) return found
  const allowed = await context.mayUse(found.value)
  if (!allowed.ok) return fail({ _tag: 'StorageUnavailable', cause: allowed.failure.cause })
  return allowed.value ? found : fail({ _tag: 'UnknownMachine', machine })
}

/**
 * Why the conversation may not use the machine named `machine`, as a tool result, or `null` when
 * it may. A machine it may not use looks unknown.
 */
export async function useRefused(
  deps: Pick<MachinesToolDeps, 'calls'>,
  context: MachinesMcpContext,
  machine: string,
): Promise<ToolResult | null> {
  if (!context.mayUse) return null
  const target = await usableTarget(deps, context, machine)
  return target.ok ? null : failed(target.failure)
}

/** What the agent reads of a call whose right ended while it ran. */
const NO_LONGER =
  'Whoever this was for may no longer use this machine, so Wica stopped the call; the machine may have acted.'

/** Whether the Machines MCP's tool `name` acts on a machine, so a call may wait for it. */
export const forwardsToMachine = (name: string): boolean => FORWARDED.some((t) => t.name === name)

/**
 * Runs the Machines MCP's tool `name` for one conversation of `owner`. An awaited call to an
 * offline machine fails at once; a background call waits for the machine until its deadline.
 */
export async function callMachinesTool(
  deps: MachinesToolDeps,
  context: MachinesMcpContext,
  call: {
    readonly name: string
    readonly input: Record<string, unknown>
    readonly mode: CallMode
    readonly signal?: AbortSignal
    readonly beforeSend?: () => Promise<SendDecision>
  },
): Promise<ToolResult> {
  const { name, input, signal, beforeSend } = call
  if (name === 'list_machines') {
    const machines = await deps.calls.reachable(context.owner)
    if (!machines.ok) return failed(machines.failure)
    const endpoints = await deps.store.endpoints(context.owner)
    if (!endpoints.ok) return failed({ _tag: 'StorageUnavailable', cause: endpoints.failure.cause })
    const usable = async <
      T extends { readonly id: string; readonly owner: string; readonly visibility?: Visibility },
    >(
      targets: readonly T[],
    ) => {
      const kept: T[] = []
      for (const target of targets) {
        const allowed = context.mayUse
          ? await context.mayUse({
              id: target.id,
              owner: target.owner,
              visibility: target.visibility ?? { level: 'private' },
            })
          : { ok: true as const, value: true }
        if (!allowed.ok) return allowed
        if (allowed.value) kept.push(target)
      }
      return { ok: true as const, value: kept }
    }
    const machinesUsed = await usable(machines.value)
    if (!machinesUsed.ok)
      return failed({ _tag: 'StorageUnavailable', cause: machinesUsed.failure.cause })
    const endpointsUsed = await usable(endpoints.value)
    if (!endpointsUsed.ok)
      return failed({ _tag: 'StorageUnavailable', cause: endpointsUsed.failure.cause })
    const online = async (id: string) => {
      const found = await deps.links.online(id)
      return found.ok && found.value
    }
    const managed = await context.managed?.(machinesUsed.value.map(({ id }) => id))
    const listed = await Promise.all([
      ...machinesUsed.value.map(async (m) => ({
        id: m.id,
        name:
          managed === undefined || (m.owner === context.owner && !managed.has(m.id))
            ? m.name
            : nameOnly(m.name),
        online: await online(m.id),
        lastSeenAt: m.lastSeenAt?.toISOString() ?? null,
        description: m.description,
      })),
      ...endpointsUsed.value.map(async (e) => ({
        id: e.id,
        name: e.name,
        online: await online(e.id),
        url: e.url,
      })),
    ])
    return text(JSON.stringify(listed, null, 2))
  }
  const tool = FORWARDED.find((t) => t.name === name)
  if (tool === undefined) return text(`No tool is named ${name}.`, true)
  const { machine, ...rest } = input
  if (typeof machine !== 'string') return text('"machine" must be text.', true)
  const refused = await useRefused(deps, context, machine)
  if (refused) return refused
  const run = (running: AbortSignal | undefined) =>
    deps.calls.call({
      owner: context.owner,
      machine,
      tool: tool.machineTool,
      input: rest,
      mode: call.mode,
      conversationId: context.conversationId,
      askedBy: context.askedBy ?? [],
      ...(running ? { signal: running } : {}),
      ...(beforeSend ? { beforeSend } : {}),
    })
  const allowed = async () => {
    const target = await usableTarget(deps, context, machine)
    if (target.ok) return true
    return target.failure._tag === 'UnknownMachine' ? false : null
  }
  const ran = context.whileAllowed
    ? await context.whileAllowed(context.owner, allowed, signal, run)
    : ({ kind: 'done', value: await run(signal) } as const)
  if (ran.kind === 'lost') return text(NO_LONGER, true)
  return ran.value.ok ? ran.value.value : failed(ran.value.failure)
}

/**
 * A Machines MCP server for one conversation of `owner`, for a client outside Wica. Calls
 * through it are awaited: a call to an offline machine fails at once.
 */
export function machinesMcpServer(deps: MachinesToolDeps, context: MachinesMcpContext): Server {
  const server = new Server(
    { name: 'wica-machines', version: '0.0.0' },
    { capabilities: { tools: {} } },
  )
  server.setRequestHandler('tools/list', async () => ({ tools: MACHINES_MCP_TOOLS as never }))
  server.setRequestHandler('tools/call', async (request, ctx) => {
    const signal = (ctx as { mcpReq?: { signal?: AbortSignal } }).mcpReq?.signal
    const result = await callMachinesTool(deps, context, {
      name: request.params.name,
      input: (request.params.arguments ?? {}) as Record<string, unknown>,
      mode: { kind: 'awaited' },
      ...(signal ? { signal } : {}),
    })
    return result as never
  })
  return server
}
