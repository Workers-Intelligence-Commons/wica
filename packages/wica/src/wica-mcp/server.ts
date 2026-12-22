import type { AgentView, TimerView } from '@workers-intelligence-commons/wica-client/api'
import { ProtocolError, ProtocolErrorCode, Server } from '@modelcontextprotocol/server'
import type { AnswerState } from '../agents/port.ts'
import type { Principal } from '../auth/port.ts'
import type { WicaMcpOptions } from './port.ts'
import { readTaskId, type TaskRef, taskId } from './tasks.ts'

/** The name of the MCP tasks extension of protocol revision 2026-07-28. */
export const TASKS_EXTENSION = 'io.modelcontextprotocol/tasks'
const CLIENT_CAPABILITIES = 'io.modelcontextprotocol/clientCapabilities'

/** Items one read returns at most. */
const READ_LIMIT = 200

type ToolResult = {
  content: { type: 'text'; text: string }[]
  structuredContent?: Record<string, unknown>
  isError?: boolean
}

const text = (value: string, isError = false): ToolResult => ({
  content: [{ type: 'text', text: value }],
  ...(isError ? { isError: true } : {}),
})

const json = (value: Record<string, unknown>): ToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
  structuredContent: value,
})

const AGENT = { type: 'string', description: "The agent's identifier, as list_agents gives it" }

const CALL = {
  type: 'string',
  minLength: 1,
  maxLength: 200,
  description:
    'A name you choose for this call, different for each one. The same call sent again under the same name acts once and gives the same result; without a name, it acts again.',
}

export const WICA_MCP_TOOLS = [
  {
    name: 'list_agents',
    description:
      "Lists the person's agents: their identifiers, names and whether they are stopped.",
    inputSchema: { type: 'object', properties: {} },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'send_message',
    description:
      'Sends a message to an agent, which reads that it comes from this program. The agent answers in its own time: a client that supports MCP tasks follows the task until the answer; another reads the answer with read_conversation from the position this tool returns.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: AGENT,
        text: { type: 'string', description: 'The message' },
        call: CALL,
      },
      required: ['agent', 'text'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: true },
    execution: { taskSupport: 'optional' },
  },
  {
    name: 'read_conversation',
    description:
      "Reads an agent's conversation after a position, oldest first. Each item has its position; read again from the last one to follow the conversation.",
    inputSchema: {
      type: 'object',
      properties: {
        agent: AGENT,
        after: {
          type: 'integer',
          minimum: 0,
          description: 'The last position already read; 0 for the start',
        },
        limit: { type: 'integer', minimum: 1, maximum: READ_LIMIT },
      },
      required: ['agent'],
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'set_timer',
    description:
      'Sets a timer of an agent, which wakes it with the note: at a date, after some minutes, or every so many minutes.',
    inputSchema: {
      type: 'object',
      properties: {
        agent: AGENT,
        note: { type: 'string', description: 'What the agent reads when the timer fires' },
        at: { type: 'string', description: 'An ISO 8601 date' },
        inMinutes: { type: 'number' },
        everyMinutes: { type: 'number' },
        call: CALL,
      },
      required: ['agent', 'note'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
] as const

/** How the client asked for a task: the 2025-11-25 revision's field, or the 2026 extension. */
type TaskAsk = 'none' | '2025' | 'extension'

function taskAsk(
  params: Record<string, unknown>,
  envelope: Record<string, unknown> | undefined,
): TaskAsk {
  if (params.task !== undefined) return '2025'
  const capabilities = envelope?.[CLIENT_CAPABILITIES] as
    | { extensions?: Record<string, unknown> }
    | undefined
  return capabilities?.extensions?.[TASKS_EXTENSION] === undefined ? 'none' : 'extension'
}

const anything = {
  '~standard': {
    version: 1 as const,
    vendor: 'wica',
    validate: (value: unknown) => ({ value }),
  },
}

const taskParams = (params: unknown): TaskRef => {
  const id = (params as { taskId?: unknown } | undefined)?.taskId
  const ref = typeof id === 'string' ? readTaskId(id) : null
  if (ref === null) throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task')
  return ref
}

/** The tool result a finished task gives, or `null` while it runs. */
function resultOf(state: AnswerState): ToolResult | null {
  switch (state.status) {
    case 'completed':
      return text(state.answer)
    case 'failed':
      return text(state.error, true)
    case 'cancelled':
      return text('The person stopped the agent before it answered.', true)
    default:
      return null
  }
}

/**
 * A Wica MCP server for one request of `principal`. Each tool reaches the service that does it, as
 * every program the person connected does (ADR 0056), and adds no rule.
 */
export function wicaMcpServer(options: WicaMcpOptions, principal: Principal): Server {
  const { services, now } = options
  const pollIntervalMs = options.pollIntervalMs ?? 2000
  const resultWaitMs = options.resultWaitMs ?? 30_000
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))

  // MCP gives nothing that tells a call sent again from a new equal one: the number of a request
  // starts again with each connection. Only the name the client chose does.
  const call = (name: string, input: Record<string, unknown>, named?: string) =>
    services.callOfProgram((callId) => options.programOf(principal, callId), name, input, named)

  /** What the tool answers: what `view` shows of the result, why it is refused, or what it waits for. */
  async function answered(
    name: string,
    input: Record<string, unknown>,
    view: (value: never) => ToolResult | object,
    named?: string,
  ): Promise<ToolResult | object> {
    const outcome = await call(name, input, named)
    switch (outcome.type) {
      case 'done':
        return view(outcome.value as never)
      case 'refused': {
        const { error, reason } = outcome.refusal
        return text(reason === undefined ? error : `${error}: ${reason}`, true)
      }
      case 'waiting':
        return text(
          'This waits for the person, who answers it in Wica. Call again with the same arguments once they have.',
        )
      case 'ran':
        throw new Error(`${name} runs in a conversation only`)
    }
  }

  /** The task's state, read from its conversation now. */
  async function stateOf({ agentId, after }: TaskRef): Promise<AnswerState> {
    const read = await call('read_answer', { conversation: agentId, after })
    if (read.type !== 'done')
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task')
    return read.value as AnswerState
  }

  /** The task's fields common to both revisions. */
  function task(ref: TaskRef, state: AnswerState) {
    return {
      taskId: taskId(ref),
      status: state.status,
      ...(state.status === 'working' ? { statusMessage: state.statusMessage } : {}),
      createdAt: ref.createdAt,
      lastUpdatedAt: now().toISOString(),
      // The 2026 extension's names, then the 2025-11-25 revision's.
      ttlMs: null,
      pollIntervalMs,
      ttl: null,
      pollInterval: pollIntervalMs,
    }
  }

  const sendMessage = (
    { agent, text: message }: Record<string, unknown>,
    ask: TaskAsk,
    named: string | undefined,
  ) =>
    answered(
      'send_to_conversation',
      { conversation: agent, text: message },
      (sent: { after: number }) => {
        const ref: TaskRef = {
          agentId: String(agent),
          after: sent.after,
          createdAt: now().toISOString(),
        }
        const working: AnswerState = {
          status: 'working',
          statusMessage: 'The message waits for the agent.',
        }
        if (ask === 'extension') return { resultType: 'task', ...task(ref, working) }
        // The SDK reads every answer to `tools/call` as a tool's result, so the task comes with a
        // text for a client that reads only that.
        const note = text('The message was sent; the task follows the answer.')
        if (ask === '2025') return { ...note, task: task(ref, working) }
        return json({
          status: 'sent',
          readAfter: sent.after,
          note: 'Read the answer with read_conversation after this position.',
        })
      },
      named,
    )

  const server = new Server(
    { name: 'wica', version: '0.0.0' },
    {
      capabilities: {
        tools: {},
        // The 2025-11-25 revision's tasks; the 2026-07-28 revision drops this field and reads
        // the extension instead.
        tasks: { requests: { tools: { call: {} } }, cancel: {} },
        extensions: { [TASKS_EXTENSION]: {} },
      } as never,
    },
  )
  server.setRequestHandler('tools/list', async () => ({ tools: WICA_MCP_TOOLS as never }))
  server.setRequestHandler('tools/call', async (request, ctx) => {
    const params = request.params as unknown as Record<string, unknown>
    // The 2026-07-28 revision lifts the request's `_meta` envelope out of its parameters.
    const envelope = (ctx as { mcpReq?: { envelope?: Record<string, unknown> } }).mcpReq?.envelope
    const tool = WICA_MCP_TOOLS.find(({ name }) => name === request.params.name)
    // What the tool does not name is neither read nor asked about.
    const { call: named, ...input } = Object.fromEntries(
      Object.entries((request.params.arguments ?? {}) as Record<string, unknown>).filter(
        ([name]) => tool !== undefined && name in tool.inputSchema.properties,
      ),
    )
    if (named !== undefined && (typeof named !== 'string' || !/^.{1,200}$/su.test(named)))
      return text('InvalidRequest: call is a name of 1 to 200 characters.', true) as never
    switch (request.params.name) {
      case 'list_agents':
        return (await answered('list_agents', {}, (found: { agents: readonly AgentView[] }) =>
          json({ agents: found.agents.map(({ id, name, stopped }) => ({ id, name, stopped })) }),
        )) as never
      case 'send_message':
        return (await sendMessage(input, taskAsk(params, envelope), named)) as never
      case 'read_conversation': {
        const { agent, ...page } = input
        return (await answered('read_messages', { conversation: agent, ...page }, json)) as never
      }
      case 'set_timer':
        return (await answered(
          'set_agent_timer',
          input,
          ({ id, nextAt, everyMs }: TimerView) => json({ id, nextAt, everyMs }),
          named,
        )) as never
      default:
        return text(`No tool is named ${request.params.name}.`, true) as never
    }
  })

  // Tasks have no runtime in the MCP SDK: their methods are served from the conversation.
  server.setRequestHandler('tasks/get', { params: anything as never }, (async (params: unknown) => {
    const ref = taskParams(params)
    const state = await stateOf(ref)
    const result = resultOf(state)
    return {
      resultType: 'complete',
      ...task(ref, state),
      ...(state.status === 'completed' && result ? { result } : {}),
      ...(state.status === 'failed'
        ? { error: { code: ProtocolErrorCode.InternalError, message: state.error } }
        : {}),
    }
  }) as never)
  server.setRequestHandler('tasks/result', { params: anything as never }, (async (
    params: unknown,
  ) => {
    const ref = taskParams(params)
    for (let waited = 0; ; waited += pollIntervalMs) {
      const result = resultOf(await stateOf(ref))
      if (result) return result
      if (waited >= resultWaitMs)
        throw new ProtocolError(ProtocolErrorCode.InternalError, 'The agent has not answered yet')
      await sleep(pollIntervalMs)
    }
  }) as never)
  server.setRequestHandler('tasks/cancel', { params: anything as never }, (async (
    params: unknown,
  ) => {
    const ref = taskParams(params)
    const stopped = await call('interrupt_conversation', { conversation: ref.agentId })
    // Stopping it may wait for the person: the task then goes on, as its state says.
    if (stopped.type === 'refused')
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task')
    return { resultType: 'complete', ...task(ref, await stateOf(ref)) }
  }) as never)
  return server
}
