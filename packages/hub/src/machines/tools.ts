// The Machines MCP as the tools of one agent (ADR 0006, 0012). The agent's harness runs in the
// hub, so its calls reach the machines without going through an MCP transport. A background call
// waits for an offline machine until its deadline, and its outcome wakes the agent once it ends.

import {
  type Part,
  type ToolSpec,
  type ToolsPort,
  toolsFromPromise,
} from '@workers-intelligence-commons/harness'
import { annotations, toParts } from '@workers-intelligence-commons/harness/mcp'
import {
  callMachinesTool,
  forwardsToMachine,
  MACHINES_MCP_TOOLS,
  type MachinesMcpContext,
  type MachinesToolDeps,
} from './mcp.ts'

/** Prefixes each tool's name, as the server of the same name would through MCP. */
export const MACHINES_SERVER = 'machines'
const SEPARATOR = '__'

/** How long a background call waits for an offline machine when the hub sets nothing else. */
export const DEFAULT_BACKGROUND_WAIT_MS = 24 * 60 * 60 * 1000

export type MachinesToolsDeps = MachinesToolDeps & {
  readonly now: () => Date
  /** How long a background call waits for its machine to come back. */
  readonly backgroundWaitMs?: number
  /**
   * Delivers the end of a background call to the conversation that made it; a result that is not
   * `ok`, or a throw, means it was not delivered.
   */
  readonly outcome: (
    conversationId: string,
    callId: string,
    output: readonly Part[],
    isError: boolean,
  ) => Promise<{ readonly ok: boolean } | undefined>
  /** Keeps a background call going after the turn that started it ended. */
  readonly background: (work: Promise<unknown>) => void
}

const SPECS: readonly ToolSpec[] = MACHINES_MCP_TOOLS.map((tool) => ({
  name: `${MACHINES_SERVER}${SEPARATOR}${tool.name}`,
  description: tool.description,
  inputSchema: tool.inputSchema as Record<string, unknown>,
  modes: forwardsToMachine(tool.name) ? ['awaited', 'background'] : ['awaited'],
  annotations: annotations(tool.annotations),
}))

/** The Machines MCP's tools for one conversation of `context.owner`. */
export function machinesTools(deps: MachinesToolsDeps, context: MachinesMcpContext): ToolsPort {
  const waitMs = deps.backgroundWaitMs ?? DEFAULT_BACKGROUND_WAIT_MS
  return toolsFromPromise({
    list: () => SPECS,
    async run(request, signal) {
      const name = request.tool.startsWith(`${MACHINES_SERVER}${SEPARATOR}`)
        ? request.tool.slice(MACHINES_SERVER.length + SEPARATOR.length)
        : request.tool
      const input = (request.input ?? {}) as Record<string, unknown>
      if (request.mode === 'background' && forwardsToMachine(name)) {
        const deadline = new Date(deps.now().getTime() + waitMs)
        const call = async (): Promise<{ output: readonly Part[]; isError: boolean }> => {
          try {
            const result = await callMachinesTool(deps, context, {
              name,
              input,
              mode: { kind: 'background', deadline },
            })
            return { output: await toParts(result), isError: result.isError === true }
          } catch (error) {
            // The conversation waits for an outcome: a call that broke still gives one.
            const text = `The call on the machine failed: ${String(error)}`
            return { output: [{ type: 'text', text }], isError: true }
          }
        }
        deps.background(
          (async () => {
            const { output, isError } = await call()
            await deliver(deps, request.conversationId, request.callId, output, isError)
          })(),
        )
        return { type: 'running' }
      }
      const result = await callMachinesTool(deps, context, {
        name,
        input,
        mode: { kind: 'awaited' },
        signal,
      })
      const output = await toParts(result)
      return { type: 'done', output, ...(result.isError ? { isError: true } : {}) }
    },
  })
}

/** Tries to deliver a background call's outcome this many times before giving up. */
const DELIVERY_TRIES = 3

/**
 * Delivers an outcome, trying again when the storage refused it, and rejects when it never went
 * through, so that the platform's `background` reports a conversation left waiting.
 */
async function deliver(
  deps: Pick<MachinesToolsDeps, 'outcome'>,
  conversationId: string,
  callId: string,
  output: readonly Part[],
  isError: boolean,
): Promise<void> {
  let last: unknown = null
  for (let tries = 0; tries < DELIVERY_TRIES; tries++) {
    try {
      const delivered = await deps.outcome(conversationId, callId, output, isError)
      if (delivered === undefined || delivered.ok) return
      last = delivered
    } catch (error) {
      last = error
    }
  }
  throw new Error(
    `The outcome of the background call ${callId} could not reach ${conversationId}`,
    { cause: last },
  )
}
