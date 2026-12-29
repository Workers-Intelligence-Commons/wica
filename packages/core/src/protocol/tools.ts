// The tools a machine offers Wica, as MCP declares them. Their list never changes, so the tool
// list Wica shows its agents never does either.

type Schema = Record<string, unknown>
const object = (properties: Record<string, Schema>, required: string[] = []): Schema => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
})
const text = (description: string): Schema => ({ type: 'string', description })
const count = (description: string): Schema => ({ type: 'integer', minimum: 0, description })

const PATH = text(
  'A path inside a folder the machine exposes: a full path, one that starts with ~/ for the own folder of the person, or one relative to the first exposed folder',
)
const CWD = text(
  'The working folder, inside a folder the machine exposes; its first folder by default',
)

/**
 * What Wica itself calls to show the person their notifications on a computer (ADR 0094). It stands
 * in no list, and no agent can name it: they reach only the tools of `MACHINE_TOOLS`.
 */
export const SHOW_NOTIFICATIONS = 'show_notifications'

/** The machine's own tools. */
export const MACHINE_TOOLS = [
  {
    name: 'read_file',
    description: 'Reads a text file, whole or from line `offset` for `limit` lines.',
    inputSchema: object(
      { path: PATH, offset: count('First line, from 0'), limit: count('Number of lines') },
      ['path'],
    ),
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_dir',
    description: 'Lists a folder; folders end with /.',
    inputSchema: object({ path: PATH }, ['path']),
    annotations: { readOnlyHint: true },
  },
  {
    name: 'write_file',
    description: 'Writes a text file, replacing its content and creating its folders.',
    inputSchema: object({ path: PATH, content: text('The whole new content') }, [
      'path',
      'content',
    ]),
    annotations: { destructiveHint: true, idempotentHint: true },
  },
  {
    name: 'edit_file',
    description:
      'Replaces a text that occurs exactly once in a file, or every occurrence with `all`.',
    inputSchema: object(
      {
        path: PATH,
        old_text: text('The exact text to replace'),
        new_text: text('The text to put instead'),
        all: { type: 'boolean', description: 'Replace every occurrence' },
      },
      ['path', 'old_text', 'new_text'],
    ),
    annotations: { destructiveHint: true },
  },
  {
    name: 'run_command',
    description: 'Runs a shell command and returns its output and exit code once it ends.',
    inputSchema: object(
      {
        command: text('The shell command'),
        cwd: CWD,
        timeout_ms: count('Time limit, 2 minutes by default'),
      },
      ['command'],
    ),
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  {
    name: 'start_process',
    description:
      'Starts a long shell command, such as a development server or a build, as a task, and returns its task identifier at once.',
    inputSchema: object({ command: text('The shell command'), cwd: CWD }, ['command']),
    annotations: { destructiveHint: true, openWorldHint: true },
  },
  {
    name: 'read_process',
    description:
      'Reads the output of a task from a position, and its state. Waits up to `wait_ms` when no output is there yet.',
    inputSchema: object(
      {
        task_id: text('The task identifier'),
        position: count('Where to read from; 0 by default'),
        wait_ms: count('At most 30000'),
      },
      ['task_id'],
    ),
    annotations: { readOnlyHint: true },
  },
  {
    name: 'stop_process',
    description: 'Stops a task and what it started.',
    inputSchema: object({ task_id: text('The task identifier') }, ['task_id']),
    annotations: { destructiveHint: true },
  },
  {
    name: 'list_processes',
    description: 'Lists the tasks of the machine and their states.',
    inputSchema: object({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: 'list_local_tools',
    description:
      "Lists the tools of the machine's Local servers and of the programs attached to it, such as an editor, those that see and use its applications once its person allows it, and the servers its policy refused.",
    inputSchema: object({}),
    annotations: { readOnlyHint: true },
  },
  {
    name: 'call_local_tool',
    description:
      "Calls a tool of one of the machine's Local servers or attached programs, or one that uses its applications, named `<server>__<tool>`.",
    inputSchema: object(
      { tool: text('The tool, as list_local_tools names it'), arguments: { type: 'object' } },
      ['tool'],
    ),
    annotations: { openWorldHint: true },
  },
] as const

/** The failure's tag travels in `_meta`, so that Wica tells failures apart without reading text. */
export const FAILURE_META = 'wica/failure'

/** The states of an MCP task that a process can be in. */
export type TaskStatus = 'working' | 'completed' | 'failed' | 'cancelled'

/** A process the machine runs as a task: what `start_process` answers, as JSON text. */
export type ProcessTask = {
  readonly taskId: string
  readonly command: string
  readonly cwd: string
  readonly status: TaskStatus
  readonly exitCode: number | null
}

/**
 * The task identifier in the result of `start_process`, or `null` when the result is a failure or
 * holds no task.
 */
export function startedTaskId(result: {
  readonly content: readonly unknown[]
  readonly isError?: boolean
}): string | null {
  if (result.isError) return null
  const first = result.content[0] as { type?: unknown; text?: unknown } | undefined
  if (first?.type !== 'text' || typeof first.text !== 'string') return null
  try {
    const task = JSON.parse(first.text) as Partial<ProcessTask>
    return typeof task.taskId === 'string' ? task.taskId : null
  } catch {
    return null
  }
}
