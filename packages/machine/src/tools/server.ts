// The MCP server a machine offers Wica: its file and terminal tools, its processes as tasks, and
// the tools of its Local servers and of the programs attached to it. Every call goes through the
// machine's policy and confirmations.

import { Server } from '@modelcontextprotocol/server'
import type { AttachedTools } from '../attach/attached.ts'
import { fail, ok } from '../result.ts'
import { allowedPath, editTextFile, listFolder, readTextFile, writeTextFile } from './files.ts'
import type { LocalServers } from './local-servers.ts'
import {
  args,
  authorize,
  confirmed,
  describeFailure,
  type Guard,
  InvalidInput,
  type ToolFailure,
  type ToolOutcome,
} from './outcome.ts'
import { type Processes, runCommand } from './processes.ts'
import { checkCommand } from '../policy/policy.ts'
import { FAILURE_META, MACHINE_TOOLS } from '../protocol/tools.ts'

export type MachineServices = {
  readonly guard: Guard
  readonly processes: Processes
  readonly localServers: LocalServers
  /** The tools other programs add while they run, such as an editor's during `wica acp`. */
  readonly attached?: AttachedTools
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

function workingFolder(guard: Guard, cwd: string | undefined, command: string) {
  // The command's own confirmation covers its working folder.
  return allowedPath(guard, cwd ?? '.', 'read', (real) => `run "${command}" in ${real}`, false)
}

const MAX_WAIT_MS = 30_000

/** Runs one call of a machine tool. */
export async function callMachineTool(
  services: MachineServices,
  name: string,
  input: unknown,
  signal?: AbortSignal,
): Promise<CallResult> {
  const { guard, processes, localServers, attached } = services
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
      case 'run_command': {
        const command = a.string('command')
        const decision = checkCommand(guard.policy, command)
        if (decision.kind === 'deny') return asResult(fail(decision.refusal))
        const cwd = await workingFolder(guard, a.optionalString('cwd'), command)
        if (!cwd.ok) return asResult(cwd)
        const asked = await authorize(
          guard,
          decision,
          'command',
          `run "${command}" in ${cwd.value}`,
        )
        if (!asked.ok) return asResult(asked)
        return asResult(
          await runCommand(command, cwd.value, {
            timeoutMs: a.optionalNumber('timeout_ms') ?? 120_000,
            maxOutput: 100_000,
            ...(signal ? { signal } : {}),
          }),
        )
      }
      case 'start_process': {
        const command = a.string('command')
        const decision = checkCommand(guard.policy, command)
        if (decision.kind === 'deny') return asResult(fail(decision.refusal))
        const cwd = await workingFolder(guard, a.optionalString('cwd'), command)
        if (!cwd.ok) return asResult(cwd)
        const asked = await authorize(
          guard,
          decision,
          'process',
          `start "${command}" in ${cwd.value}`,
        )
        if (!asked.ok) return asResult(asked)
        return asResult(json(processes.start(command, cwd.value)))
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
        const added = (await attached?.listTools()) ?? { tools: [], unavailable: [] }
        return asResult(
          json({
            tools: [...added.tools, ...local.tools],
            refused: [...localServers.status().refused, ...local.refused],
            unavailable: [...added.unavailable, ...local.unavailable],
          }),
        )
      }
      case 'call_local_tool': {
        const tool = a.string('tool')
        const asked = await confirmed(guard, 'local-server', `call ${tool}`)
        if (!asked.ok) return asResult(asked)
        const toolInput = a.optionalObject('arguments') ?? {}
        // An attached program's tools come before a Local server of the same name.
        const called = attached?.holds(tool)
          ? await attached.call(tool, toolInput, signal)
          : await localServers.call(tool, toolInput, signal)
        if (!called.ok) return asResult(called)
        return { content: called.value.content, ...(called.value.isError ? { isError: true } : {}) }
      }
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
