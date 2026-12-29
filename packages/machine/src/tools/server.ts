// The MCP server a machine offers Wica: its file and terminal tools, its processes as tasks, and
// the tools of its Local servers and of the programs attached to it. It reads each call and hands
// it to the code of its action, which checks it against the machine's settings (ADR 0052).

import { Server } from '@modelcontextprotocol/server'
import type { AttachedTools } from '../attach/attached.ts'
import { fail, ok } from '../result.ts'
import { editTextFile, listFolder, readTextFile, writeTextFile } from './files.ts'
import type { Computer } from './computer.ts'
import type { LocalServers } from './local-servers.ts'
import {
  args,
  describeFailure,
  type Guard,
  InvalidInput,
  type ToolFailure,
  type ToolOutcome,
} from './outcome.ts'
import type { Processes } from './processes.ts'
import {
  FAILURE_META,
  MACHINE_TOOLS,
  SHOW_NOTIFICATIONS,
} from '@workers-intelligence-commons/wica-core/protocol'

export type MachineServices = {
  readonly guard: Guard
  readonly processes: Processes
  readonly localServers: LocalServers
  /** The tools other programs add while they run, such as an editor's during `wica acp`. */
  readonly attached?: AttachedTools
  /** What uses the applications of this computer, on a machine whose program carries it. */
  readonly computer?: Computer | undefined
  /**
   * Shows the person the notifications of Wica, or takes them back, in a program that can (ADR
   * 0094). It receives the message as it came, to check.
   */
  readonly notify?: ((message: unknown) => void) | undefined
}

type Content = { type: 'text'; text: string }
type CallResult = { content: unknown[]; isError?: boolean; _meta?: Record<string, unknown> }

const asResult = (outcome: ToolOutcome): CallResult =>
  outcome.ok
    ? { content: [{ type: 'text', text: outcome.value } satisfies Content] }
    : {
        content: [{ type: 'text', text: describeFailure(outcome.failure) } satisfies Content],
        isError: true,
        _meta: { [FAILURE_META]: outcome.failure._tag },
      }

const json = (value: unknown): ToolOutcome => ok(JSON.stringify(value, null, 2))

const MAX_WAIT_MS = 30_000

/** Runs one call of a machine tool. */
export async function callMachineTool(
  services: MachineServices,
  name: string,
  input: unknown,
  signal?: AbortSignal,
): Promise<CallResult> {
  const { guard, processes, localServers, attached, computer } = services
  try {
    const a = args(input)
    switch (name) {
      case 'read_file':
        return asResult(
          await readTextFile(guard, {
            path: a.string('path'),
            offset: a.optionalNumber('offset'),
            limit: a.optionalNumber('limit'),
          }),
        )
      case 'list_dir':
        return asResult(await listFolder(guard, { path: a.string('path') }))
      case 'write_file':
        return asResult(
          await writeTextFile(guard, { path: a.string('path'), content: a.string('content') }),
        )
      case 'edit_file':
        return asResult(
          await editTextFile(guard, {
            path: a.string('path'),
            oldText: a.string('old_text'),
            newText: a.string('new_text'),
            all: a.optionalBoolean('all'),
          }),
        )
      case 'run_command':
        return asResult(
          await processes.run(a.string('command'), a.optionalString('cwd'), {
            timeoutMs: a.optionalNumber('timeout_ms') ?? 120_000,
            maxOutput: 100_000,
            signal,
          }),
        )
      case 'start_process': {
        const started = await processes.start(a.string('command'), a.optionalString('cwd'))
        return asResult(started.ok ? json(started.value) : started)
      }
      case 'read_process': {
        const wait = Math.min(a.optionalNumber('wait_ms') ?? 0, MAX_WAIT_MS)
        const read = await processes.read(
          a.string('task_id'),
          a.optionalNumber('position') ?? 0,
          wait,
        )
        return asResult(read.ok ? json(read.value) : read)
      }
      case 'stop_process': {
        const stopped = processes.stop(a.string('task_id'))
        return asResult(stopped.ok ? json(stopped.value) : stopped)
      }
      case 'list_processes':
        return asResult(json(processes.list()))
      case 'list_local_tools': {
        const local = await localServers.listTools()
        const added = (await attached?.listTools()) ?? { tools: [], refused: [], unavailable: [] }
        const used = (await computer?.listTools()) ?? { tools: [], unavailable: [] }
        const others = [...added.tools, ...local.tools].filter((t) => !computer?.holds(t.name))
        return asResult(
          json({
            tools: [...used.tools, ...others],
            refused: [...localServers.refused, ...local.refused, ...added.refused],
            unavailable: [...used.unavailable, ...added.unavailable, ...local.unavailable],
          }),
        )
      }
      case 'call_local_tool': {
        const tool = a.string('tool')
        // Each of them checks its own tools against the settings (ADR 0052, ADR 0053).
        const toolInput = a.optionalObject('arguments') ?? {}
        // An attached program's tools come before a Local server of the same name, and those that
        // use this computer before both: no other program can pass for them.
        const holder = [computer, attached].find((h) => h?.holds(tool)) ?? localServers
        const called = await holder.call(tool, toolInput, signal)
        if (!called.ok) return asResult(called)
        return { content: called.value.content, ...(called.value.isError ? { isError: true } : {}) }
      }
      case SHOW_NOTIFICATIONS:
        if (services.notify) {
          services.notify(input)
          return { content: [] }
        }
      // falls through
      default:
        return asResult(fail({ _tag: 'NotFound', what: `the tool ${name}` } satisfies ToolFailure))
    }
  } catch (error) {
    if (error instanceof InvalidInput)
      return asResult(fail({ _tag: 'InvalidInput', message: error.message }))
    return asResult(
      fail({ _tag: 'Failed', message: error instanceof Error ? error.message : String(error) }),
    )
  }
}

/** A new MCP server over the machine's services, for one connection to Wica. */
export function machineServer(services: MachineServices): Server {
  const server = new Server(
    { name: 'wica-machine', version: '0.0.0' },
    { capabilities: { tools: {} } },
  )
  server.setRequestHandler('tools/list', async () => ({
    tools: MACHINE_TOOLS.map((t) => ({ ...t, inputSchema: t.inputSchema as { type: 'object' } })),
  }))
  server.setRequestHandler('tools/call', async (request, ctx) => {
    const signal = (ctx as { mcpReq?: { signal?: AbortSignal } }).mcpReq?.signal
    return (await callMachineTool(
      services,
      request.params.name,
      request.params.arguments,
      signal,
    )) as never
  })
  return server
}
