// The editor's files and terminal as an MCP server, which `wica acp` adds to its machine for the
// length of the editor's connection (ADR 0017). Wica's agents reach them as tools of that
// machine; each call is carried out by the editor, through ACP, in the session the person is
// waiting on.

import type * as acp from '@agentclientprotocol/sdk'
import {
  type EditorCall,
  type EditorCapabilities,
  editorOffers,
  type EditorOperation,
  readEditorCall,
} from '@workers-intelligence-commons/acp'
import { Server } from '@modelcontextprotocol/server'
import type { Turns } from './turns.ts'

/**
 * The name of these tools when the editor gives none of its own: `editor__read_text_file`, and so
 * on.
 */
export const EDITOR_TOOLS = 'editor'

export type EditorToolsOptions = {
  /** The editor's side of the ACP connection. */
  readonly editor: acp.AgentContext
  /** What the editor announced at `initialize`: only the operations it offers are tools. */
  readonly capabilities: EditorCapabilities
  readonly turns: Turns
  /** The working folder of a session, when the editor gave it. */
  readonly cwdOf: (sessionId: string) => string | undefined
  /** The version of Wica the command line carries, which the server reports (ADR 0037). */
  readonly version: string
  /**
   * The editor's own name, which the server takes: the machine names the tools after it, and its
   * settings allow or deny the editor by it (ADR 0053). Absent, `EDITOR_TOOLS`.
   */
  readonly name?: string | undefined
}

type Text = { type: 'text'; text: string }
type CallResult = { content: Text[]; isError?: boolean }

const text = (value: string, isError = false): CallResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError: true } : {}),
})

const PATH = { type: 'string', description: "An absolute path, or one from the editor's folder" }

const TOOLS: readonly {
  readonly operation: EditorOperation
  readonly description: string
  readonly inputSchema: Record<string, unknown>
  readonly annotations: Record<string, boolean>
}[] = [
  {
    operation: 'read_text_file',
    description:
      'Reads a text file as the editor holds it, unsaved changes included, whole or from `line` for `limit` lines.',
    inputSchema: {
      type: 'object',
      properties: {
        path: PATH,
        line: { type: 'integer', minimum: 1, description: 'First line, from 1' },
        limit: { type: 'integer', minimum: 1, description: 'Number of lines' },
      },
      required: ['path'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    operation: 'write_text_file',
    description: 'Writes a text file through the editor, replacing its content.',
    inputSchema: {
      type: 'object',
      properties: { path: PATH, content: { type: 'string', description: 'The whole content' } },
      required: ['path', 'content'],
    },
    annotations: { destructiveHint: true, idempotentHint: true },
  },
  {
    operation: 'run_command',
    description:
      "Runs a command in the editor's terminal, which the person sees, and returns its output and exit code once it ends.",
    inputSchema: {
      type: 'object',
      properties: {
        command: { type: 'string', description: 'The program to run' },
        args: { type: 'array', items: { type: 'string' }, description: 'Its arguments' },
        cwd: { type: 'string', description: "The working folder; the editor's folder by default" },
      },
      required: ['command'],
    },
    annotations: { destructiveHint: true, openWorldHint: true },
  },
]

const isAbsolute = (path: string) => path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path)

/** `path` as the editor needs it, or `null` when it is relative and the folder is unknown. */
const absolute = (cwd: string | undefined, path: string) =>
  isAbsolute(path) ? path : cwd === undefined ? null : `${cwd.replace(/[\\/]+$/, '')}/${path}`

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error))

const relative = (path: string) =>
  text(`${path} is relative, and the editor gave no folder: give an absolute path.`, true)

/** Carries out `call` in the editor's session `sessionId`. */
async function run(
  options: EditorToolsOptions,
  sessionId: string,
  call: EditorCall,
  signal: AbortSignal | undefined,
): Promise<CallResult> {
  const { editor } = options
  const cwd = options.cwdOf(sessionId)
  const request = signal ? { cancellationSignal: signal } : {}
  switch (call.operation) {
    case 'read_text_file': {
      const path = absolute(cwd, call.path)
      if (path === null) return relative(call.path)
      const { content } = await editor.request(
        'fs/read_text_file',
        {
          sessionId,
          path,
          ...(call.line === undefined ? {} : { line: call.line }),
          ...(call.limit === undefined ? {} : { limit: call.limit }),
        },
        request,
      )
      return text(content)
    }
    case 'write_text_file': {
      const path = absolute(cwd, call.path)
      if (path === null) return relative(call.path)
      await editor.request(
        'fs/write_text_file',
        { sessionId, path, content: call.content },
        request,
      )
      return text(`Written: ${path}`)
    }
    case 'run_command': {
      const folder = call.cwd === undefined ? cwd : absolute(cwd, call.cwd)
      if (call.cwd !== undefined && folder === null) return relative(call.cwd)
      const terminal = await editor.createTerminal(
        {
          sessionId,
          command: call.command,
          args: call.args,
          ...(folder === undefined || folder === null ? {} : { cwd: folder }),
        },
        request,
      )
      const kill = () => void terminal.kill().catch(() => {})
      signal?.addEventListener('abort', kill, { once: true })
      try {
        const exit = await terminal.waitForExit()
        const { output } = await terminal.currentOutput()
        const code = exit.exitCode ?? null
        return text(`${output}\n[exit code: ${code ?? exit.signal ?? 'unknown'}]`, code !== 0)
      } finally {
        signal?.removeEventListener('abort', kill)
        await terminal.release().catch(() => {})
      }
    }
  }
}

/**
 * The session a call goes to: the one whose input is in progress, since Wica runs the agent's
 * calls while the editor waits for its answer.
 */
function sessionFor(turns: Turns): string | CallResult {
  const current = turns.current()
  if (current.length === 1) return current[0] as string
  return text(
    current.length === 0
      ? "The editor's tools work only while the person waits on the agent in the editor."
      : 'Several sessions of the editor wait on an agent, so the editor cannot tell which one this call is for.',
    true,
  )
}

/** A new MCP server over the editor's files and terminal, for one ACP connection. */
export function editorToolsServer(options: EditorToolsOptions): Server {
  const offered = TOOLS.filter((tool) => editorOffers(options.capabilities, tool.operation))
  const server = new Server(
    { name: options.name || EDITOR_TOOLS, version: options.version },
    { capabilities: { tools: {} } },
  )
  server.setRequestHandler('tools/list', async () => ({
    tools: offered.map((tool) => ({
      name: tool.operation,
      description: tool.description,
      inputSchema: tool.inputSchema as { type: 'object' },
      annotations: tool.annotations,
    })),
  }))
  server.setRequestHandler('tools/call', async (request, ctx) => {
    const signal = (ctx as { mcpReq?: { signal?: AbortSignal } }).mcpReq?.signal
    const tool = offered.find((t) => t.operation === request.params.name)
    if (tool === undefined) return text(`The editor offers no ${request.params.name}.`, true)
    const call = readEditorCall(tool.operation, request.params.arguments ?? {})
    if ('error' in call) return text(call.error, true)
    const sessionId = sessionFor(options.turns)
    if (typeof sessionId !== 'string') return sessionId
    try {
      return await run(options, sessionId, call, signal)
    } catch (error) {
      return text(`The editor refused: ${messageOf(error)}`, true)
    }
  })
  return server
}
