// The Machines MCP as the tools of one agent (ADR 0006, 0012). The agent's harness runs in
// Wica, so its calls reach the machines without going through an MCP transport. A background call
// is kept in the storage and waits for an offline machine until its deadline, and its outcome wakes
// the agent once it ends.

import {
  type ToolSpec,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { annotations, toParts } from '@workers-intelligence-commons/harness/mcp'
import { MACHINE_TOOL_META } from '../services/port.ts'
import type { BackgroundMachineCalls } from './background.ts'
import {
  callMachinesTool,
  failed,
  forwardsToMachine,
  MACHINES_MCP_TOOLS,
  type MachinesMcpContext,
  type MachinesToolDeps,
  usableTarget,
} from './mcp.ts'

/** Prefixes each tool's name, as the server of the same name would through MCP. */
export const MACHINES_SERVER = 'machines'
const SEPARATOR = '__'

/** How long a background call waits for an offline machine when Wica sets nothing else. */
export const DEFAULT_BACKGROUND_WAIT_MS = 24 * 60 * 60 * 1000

export type MachinesToolsDeps = MachinesToolDeps & {
  readonly now: () => Date
  /** How long a background call waits for its machine to come back. */
  readonly backgroundWaitMs?: number
  /** Keeps background calls in the storage and runs them past the turn that started them. */
  readonly backgroundCalls: BackgroundMachineCalls
}

/** The tools that act on the person's machines, as a conversation holds them. */
export const MACHINE_TOOLS: readonly ToolSpec[] = MACHINES_MCP_TOOLS.map((tool) => ({
  name: `${MACHINES_SERVER}${SEPARATOR}${tool.name}`,
  description: tool.description,
  inputSchema: tool.inputSchema as Record<string, unknown>,
  modes: forwardsToMachine(tool.name) ? ['awaited', 'background'] : ['awaited'],
  annotations: annotations(tool.annotations),
  meta: MACHINE_TOOL_META,
}))

/** The Machines MCP's tools for one conversation of `context.owner`. */
export function machinesTools(
  deps: MachinesToolsDeps,
  context: Omit<MachinesMcpContext, 'askedBy'>,
  /** Who asked for a call, by its identifier (ADR 0082). */
  askersOf: (callId: string) => Promise<readonly string[]> = async () => [],
): ToolsPort {
  const waitMs = deps.backgroundWaitMs ?? DEFAULT_BACKGROUND_WAIT_MS
  return toolsFromPromise({
    list: () => MACHINE_TOOLS,
    async run(request, signal) {
      const name = request.tool.startsWith(`${MACHINES_SERVER}${SEPARATOR}`)
        ? request.tool.slice(MACHINES_SERVER.length + SEPARATOR.length)
        : request.tool
      const input = (request.input ?? {}) as Record<string, unknown>
      const askedBy = await askersOf(request.callId)
      if (request.mode === 'background' && forwardsToMachine(name)) {
        // The call keeps the identifier of the machine it names now, so a machine that later
        // takes this name does not receive it. The authorization decides here, and again when
        // the call runs and right before it reaches the machine.
        let kept = input
        if (typeof input.machine === 'string') {
          const target = await usableTarget(deps, context, input.machine)
          if (!target.ok) {
            return { type: 'done', output: await toParts(failed(target.failure)), isError: true }
          }
          kept = { ...input, machine: target.value.id }
        }
        const started = await deps.backgroundCalls.start({
          conversationId: request.conversationId,
          callId: request.callId,
          askedBy,
          owner: context.owner,
          tool: name,
          input: kept,
          deadline: new Date(deps.now().getTime() + waitMs),
        })
        if (!started.ok) {
          const text = 'Wica cannot record the call, so it did not run.'
          return { type: 'done', output: [{ type: 'text', text }], isError: true }
        }
        return { type: 'running' }
      }
      const result = await callMachinesTool(
        deps,
        { ...context, askedBy },
        {
          name,
          input,
          mode: { kind: 'awaited' },
          signal,
        },
      )
      const output = await toParts(result)
      return { type: 'done', output, ...(result.isError ? { isError: true } : {}) }
    },
  })
}
