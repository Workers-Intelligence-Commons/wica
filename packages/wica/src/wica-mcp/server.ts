import { type Item } from '@workers-intelligence-commons/harness'
import type { ConversationEntry } from '@workers-intelligence-commons/wica-client/api'
import { conversationStream } from '@workers-intelligence-commons/wica-client/protocol'
import { ProtocolError, ProtocolErrorCode, Server } from '@modelcontextprotocol/server'
import {
  type AgentFailure,
  type Conversation,
  conversationResource,
  currentJournal,
} from '../agents/port.ts'
import type { Principal } from '../auth/port.ts'
import { type Action, ownerIdOf } from '../authz/port.ts'
import type { WicaMcpOptions } from './port.ts'
import { readTaskId, type TaskRef, type TaskState, taskId, taskState } from './tasks.ts'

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
      'Sends a message to an agent as the person. The agent answers in its own time: a client that supports MCP tasks follows the task until the answer; another reads the answer with read_conversation from the position this tool returns.',
    inputSchema: {
      type: 'object',
      properties: { agent: AGENT, text: { type: 'string', description: 'The message' } },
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
      },
      required: ['agent', 'note'],
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
] as const

const failureText: Record<AgentFailure['_tag'], string> = {
  StorageUnavailable: 'Wica cannot reach its storage; try again later.',
  UnknownConversation: 'No agent has this identifier.',
  Forbidden: 'No agent has this identifier.',
  UnknownConfirmation: 'No address waits for this confirmation.',
  NotAnAgent: 'This identifier names a conversation without agent.',
  AgentStopped: 'The agent is stopped; it takes no message until it is started again.',
  InvalidTimer: 'Wica refused the timer.',
  InvalidLimit: 'Wica refused the limit.',
  NotAMember: 'The person is not a member of this organization.',
  HasAgent: 'This conversation already has an agent.',
  UnknownMessage: 'The conversation has no such message.',
  NotOffered: 'This server does not offer this.',
  DailyLimitReached: 'Wica reached its limit for today.',
  InTrash: 'The agent is in the trash; it takes no message until it is restored.',
  NotInTrash: 'Only a conversation in the trash can be erased.',
  NameTaken: 'Another agent of the person already has this name.',
}

const refused = (failure: AgentFailure): ToolResult =>
  text(
    'reason' in failure
      ? `${failureText[failure._tag]} ${failure.reason}`
      : failureText[failure._tag],
    true,
  )

const partsText = (parts: readonly { type: string; text?: string }[]) =>
  parts.map((p) => (p.type === 'text' ? (p.text ?? '') : `[${p.type}]`)).join('')

/** A plain view of an item for another tool, which knows nothing of the harness's journal. */
function itemView(seq: number, item: Item): Record<string, unknown> {
  switch (item.kind) {
    case 'message':
      return { position: seq, kind: 'message', from: 'person', text: partsText(item.parts) }
    case 'agent_message':
      return { position: seq, kind: 'message', from: item.agent, text: partsText(item.parts) }
    case 'context':
      return { position: seq, kind: 'context', text: partsText(item.parts) }
    case 'text':
      return { position: seq, kind: 'answer', text: item.text }
    case 'tool_call':
      return { position: seq, kind: 'tool_call', tool: item.tool, callId: item.callId }
    case 'tool_result':
    case 'tool_outcome':
      return {
        position: seq,
        kind: 'tool_result',
        callId: item.callId,
        text: partsText(item.output),
        ...(item.isError ? { isError: true } : {}),
      }
    case 'model_failed':
      return { position: seq, kind: 'failure', text: item.error }
    default:
      return { position: seq, kind: item.kind }
  }
}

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
function resultOf(state: TaskState): ToolResult | null {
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

const unknown = (conversationId: string) => refused({ _tag: 'UnknownConversation', conversationId })
const unavailable = (cause: unknown) => refused({ _tag: 'StorageUnavailable', cause })
const isAgent = (value: Conversation | ToolResult): value is Conversation => 'id' in value

/**
 * A Wica MCP server for one request of `principal`; each tool asks the authorization before it
 * acts.
 */
export function wicaMcpServer(options: WicaMcpOptions, principal: Principal): Server {
  const { agents, authorization, log, now } = options

  /** The agent once the principal may do `action` on it; one it may not see looks unknown. */
  async function reach(agentId: string, action: Action): Promise<Conversation | ToolResult> {
    const found = await agents.find(agentId)
    if (!found.ok) return refused(found.failure)
    const agent = found.value
    if (agent === null) return unknown(agentId)
    for (const wanted of ['conversation.see', action] as const) {
      const allowed = await authorization.may(principal, wanted, conversationResource(agent))
      if (!allowed.ok) return unavailable(allowed.failure.cause)
      if (!allowed.value)
        return wanted === 'conversation.see'
          ? unknown(agentId)
          : refused({ _tag: 'Forbidden', conversationId: agentId })
    }
    return agent
  }

  const pollIntervalMs = options.pollIntervalMs ?? 2000
  const resultWaitMs = options.resultWaitMs ?? 30_000
  const sleep = options.sleep ?? ((ms: number) => new Promise((r) => setTimeout(r, ms)))

  /** The items of the person's agent, in order, or why they cannot be read. */
  async function items(agentId: string): Promise<{ seq: number; item: Item }[] | ToolResult> {
    const agent = await reach(agentId, 'conversation.see')
    if (!isAgent(agent)) return agent
    const snapshot = await log.snapshot(conversationStream(currentJournal(agent)))
    if (!snapshot.ok) return refused({ _tag: 'StorageUnavailable', cause: snapshot.failure })
    return snapshot.value.entries
      .map((e) => e.value as unknown as ConversationEntry)
      .toSorted((a, b) => a.seq - b.seq)
      .map((e) => ({ seq: e.seq, item: e.item }))
  }

  /** The task's state, read from its conversation now. */
  async function stateOf(ref: TaskRef): Promise<TaskState> {
    const found = await items(ref.agentId)
    if (!Array.isArray(found))
      throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task')
    return taskState(
      found.map((e) => e.item),
      ref.after,
    )
  }

  /** The task's fields common to both revisions. */
  function task(ref: TaskRef, state: TaskState) {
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

  async function sendMessage(input: Record<string, unknown>, ask: TaskAsk) {
    const { agent, text: message } = input
    if (typeof agent !== 'string' || typeof message !== 'string' || message === '')
      return text('"agent" and "text" must be text.', true)
    const before = await items(agent)
    if (!Array.isArray(before)) return before
    const ref: TaskRef = { agentId: agent, after: before.length, createdAt: now().toISOString() }
    const target = await reach(agent, 'conversation.talk')
    if (!isAgent(target)) return target
    const sent = await agents.send(target.owner, agent, [{ type: 'text', text: message }])
    if (!sent.ok) return refused(sent.failure)
    const working: TaskState = {
      status: 'working',
      statusMessage: 'The message waits for the agent.',
    }
    if (ask === 'extension') return { resultType: 'task', ...task(ref, working) }
    // The SDK reads every answer to `tools/call` as a tool's result, so the task comes with a
    // text for a client that reads only that.
    const note = text('The message was sent; the task follows the answer.')
    if (ask === '2025') return { ...note, task: task(ref, working) }
    const position = before.at(-1)?.seq ?? 0
    return json({
      status: 'sent',
      readAfter: position,
      note: 'Read the answer with read_conversation after this position.',
    })
  }

  async function readConversation(input: Record<string, unknown>) {
    const { agent } = input
    const after = input.after ?? 0
    const limit = input.limit ?? READ_LIMIT
    if (typeof agent !== 'string') return text('"agent" must be text.', true)
    if (!Number.isSafeInteger(after) || !Number.isSafeInteger(limit))
      return text('"after" and "limit" must be whole numbers.', true)
    const found = await items(agent)
    if (!Array.isArray(found)) return found
    const page = found
      .filter((e) => e.seq > (after as number))
      .slice(0, Math.min(Math.max(limit as number, 1), READ_LIMIT))
    const last = page.at(-1)?.seq ?? (after as number)
    return json({
      items: page.map((e) => itemView(e.seq, e.item)),
      last,
      more: found.some((e) => e.seq > last),
    })
  }

  async function setTimer(input: Record<string, unknown>) {
    const { agent, note, at, inMinutes, everyMinutes } = input
    if (typeof agent !== 'string' || typeof note !== 'string')
      return text('"agent" and "note" must be text.', true)
    const target = await reach(agent, 'agent.manage')
    if (!isAgent(target)) return target
    const set = await agents.setTimer(target.owner, agent, {
      note,
      ...(typeof at === 'string' ? { at } : {}),
      ...(typeof inMinutes === 'number' ? { inMinutes } : {}),
      ...(typeof everyMinutes === 'number' ? { everyMinutes } : {}),
    })
    if (!set.ok) return refused(set.failure)
    return json({
      id: set.value.id,
      nextAt: set.value.nextAt.toISOString(),
      everyMs: set.value.everyMs,
    })
  }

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
    const input = (request.params.arguments ?? {}) as Record<string, unknown>
    switch (request.params.name) {
      case 'list_agents': {
        const person = ownerIdOf(principal)
        const allowed = await authorization.may(principal, 'conversation.see', {
          kind: 'person',
          id: person,
        })
        if (!allowed.ok) return unavailable(allowed.failure.cause) as never
        if (!allowed.value) return refused({ _tag: 'Forbidden', conversationId: '' }) as never
        const list = await agents.list(person)
        if (!list.ok) return refused(list.failure) as never
        return json({
          agents: list.value.map((a) => ({ id: a.id, name: a.title, stopped: a.stopped })),
        }) as never
      }
      case 'send_message':
        return (await sendMessage(input, taskAsk(params, envelope))) as never
      case 'read_conversation':
        return (await readConversation(input)) as never
      case 'set_timer':
        return (await setTimer(input)) as never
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
    const target = await reach(ref.agentId, 'conversation.talk')
    if (!isAgent(target)) throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task')
    const stopped = await agents.interrupt(target.owner, ref.agentId)
    if (!stopped.ok) throw new ProtocolError(ProtocolErrorCode.InvalidParams, 'Unknown task')
    return { resultType: 'complete', ...task(ref, await stateOf(ref)) }
  }) as never)
  return server
}
