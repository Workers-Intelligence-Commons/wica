// What a conversation shows, from its journal and the text the model writes now. Pure: the screen
// renders the entries, and the journal stays the only record.

import type { Item, Part } from '@workers-intelligence-commons/wica-client'
import { REWRITE_META } from '@workers-intelligence-commons/wica-client/api'
import { ASK_USER_TOOL, type AskUserInput } from '@workers-intelligence-commons/question-tools'
import { toolDoing } from './tool-label.ts'

/** Where a call stands, in the words of the design system's `ToolCall`. */
export type CallState = 'running' | 'awaiting_approval' | 'done' | 'error'

export type Entry =
  /** A message of the person. */
  | { readonly type: 'person'; readonly key: string; readonly text: string; readonly files: Part[] }
  /** A message from another agent, such as a sub-agent reporting. */
  | { readonly type: 'agent'; readonly key: string; readonly from: string; readonly text: string }
  /**
   * What the model thought before it answered, as its provider gave it in words: shown with its
   * reply, folded until the person opens it.
   */
  | { readonly type: 'reasoning'; readonly key: string; readonly text: string }
  /** What the agent wrote; `streaming` while the model still writes it. */
  | {
      readonly type: 'assistant'
      readonly key: string
      readonly text: string
      readonly streaming: boolean
    }
  /**
   * What Wica put in the conversation other than the person's words: a wake-up by a timer, a
   * webhook or a server, or the note that an agent's conversation goes on from another.
   */
  | { readonly type: 'wake'; readonly key: string; readonly text: string }
  | {
      readonly type: 'tool'
      readonly key: string
      /** When the call was made, an ISO 8601 date. */
      readonly at: string
      readonly tool: string
      readonly input: unknown
      readonly state: CallState
      readonly output: Part[] | null
    }
  /** A call that waits for the person to allow it. */
  | {
      readonly type: 'approval'
      readonly key: string
      readonly callId: string
      readonly tool: string
      readonly input: unknown
    }
  /** A question of the agent that waits for the person's answer. */
  | {
      readonly type: 'question'
      readonly key: string
      readonly callId: string
      readonly input: AskUserInput
    }
  /** A question an MCP server asked the person while one of its tools ran. */
  | {
      readonly type: 'server-question'
      readonly key: string
      readonly callId: string
      readonly question: ServerQuestion
    }
  /** The person's answer to a question of the agent, as the agent read it. */
  | {
      readonly type: 'answered'
      readonly key: string
      readonly question: string
      readonly text: string
    }
  | { readonly type: 'failure'; readonly key: string; readonly text: string }
  | { readonly type: 'interrupted'; readonly key: string }
  | { readonly type: 'compacted'; readonly key: string }

/** One request of an MCP server to the person: a form to fill, or a page to open. */
export type ServerRequest = { readonly message: string } & (
  | { readonly mode: 'form'; readonly schema: Record<string, unknown> }
  | { readonly mode: 'url'; readonly url: string }
)

/**
 * What a call to an MCP tool asks the person (MCP elicitation), as the SDK writes it in the
 * `tool_question` item: several requests at once, each answered under its key.
 */
export type ServerQuestion = {
  readonly type: 'mcp_elicitation'
  readonly server: string
  readonly tool: string
  readonly requests: Readonly<Record<string, ServerRequest>>
}

const isServerQuestion = (question: unknown): question is ServerQuestion =>
  typeof question === 'object' &&
  question !== null &&
  (question as { type?: unknown }).type === 'mcp_elicitation'

export type ConversationView = {
  readonly entries: readonly Entry[]
  /** Whether the agent works now, so the person may stop it. */
  readonly working: boolean
  /** Whether a call waits for the person: an approval or a question. */
  readonly waiting: boolean
  /**
   * What the agent does now, as the live line says it ("Searching your conversations…"); `null`
   * while it does not work.
   */
  readonly doing: string | null
  /** Whether the agent stopped on a failure that a resume can lift. */
  readonly resumable: boolean
}

const textOf = (parts: readonly Part[]) =>
  parts
    .flatMap((p) => (p.type === 'text' ? [p.text] : []))
    .join('\n')
    .trim()

/** The words a wake-up shows, by its source as Wica recorded it on the item. */
function wakeText(item: Item, parts: readonly Part[]): string {
  const source = (item.meta as { wake?: { kind?: string; server?: string } } | undefined)?.wake
  switch (source?.kind) {
    case 'timer':
      return `Woken by a timer. ${textOf(parts)}`
    case 'webhook':
      return 'Woken by another service, through its address.'
    case 'mcp':
      return `Woken by a notification from ${source.server ?? 'a server'}.`
    case 'background':
      return 'Woken by the end of a background call.'
    default:
      return textOf(parts)
  }
}

/** The note of the tool calls that ran before a rewrite, in the person's words. */
function ranText(parts: readonly Part[]): string {
  const [, ...calls] = textOf(parts).split('\n')
  return ['Before your change, these tools ran. What they did stays done:', ...calls].join('\n')
}

/** The live channel that writes after `itemId`, as Wica names it. */

export const liveChannel = (itemId: string | null) => `after:${itemId ?? 'start'}`

/**
 * The entries of a conversation, in journal order, with the text being written placed after the
 * item it follows.
 */
export function conversationView(
  items: readonly Item[],
  live: ReadonlyMap<string, string>,
): ConversationView {
  const results = new Map<string, { output: Part[]; isError: boolean }>()
  const permissions = new Map<string, Extract<Item, { kind: 'permission' }>['answer']>()
  /** The questions a tool asked that wait for their answer, by call. */
  const asking = new Map<string, unknown>()
  for (const item of items) {
    if (item.kind === 'permission') permissions.set(item.callId, item.answer)
    else if (item.kind === 'tool_question') asking.set(item.callId, item.question)
    else if (item.kind === 'tool_answer') asking.delete(item.callId)
    // The outcome of a background call replaces its receipt.
    else if (item.kind === 'tool_result' || item.kind === 'tool_outcome')
      results.set(item.callId, { output: item.output, isError: item.isError === true })
  }

  const entries: Entry[] = []
  const placeLive = (after: string | null) => {
    const text = live.get(liveChannel(after))
    if (text) entries.push({ type: 'assistant', key: `live:${after}`, text, streaming: true })
  }
  placeLive(null)
  for (const item of items) {
    const entry = entryOf(item, results, permissions, asking)
    if (entry) entries.push(entry)
    // An answered question stays in the conversation, with what the person chose.
    if (entry?.type === 'tool' && entry.tool === ASK_USER_TOOL && entry.state === 'done') {
      const text = textOf(entry.output ?? []).trim()
      const question = (entry.input as { question?: unknown } | null)?.question
      if (text !== '')
        entries.push({
          type: 'answered',
          key: `${entry.key}:answered`,
          question: typeof question === 'string' ? question : '',
          text,
        })
    }
    placeLive(item.id)
  }

  const waiting = entries.some(
    (e) => e.type === 'approval' || e.type === 'question' || e.type === 'server-question',
  )
  const last = items.at(-1)
  const working = live.size > 0 || (!waiting && last !== undefined && startsWork(last))
  return {
    entries,
    working,
    waiting,
    doing: working ? doingOf(entries, live.size > 0) : null,
    resumable: last?.kind === 'model_failed',
  }
}

/** The entries that start a piece of work: what the person, another agent or Wica sent. */
const INPUTS = new Set<Entry['type']>(['person', 'agent', 'wake'])

/**
 * What the agent does now: the tool it runs, the reply it writes, or its thinking before either.
 */
function doingOf(entries: readonly Entry[], writing: boolean): string {
  if (writing) return 'Writing its reply…'
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i]!
    if (INPUTS.has(entry.type)) break
    if (entry.type === 'tool' && entry.state === 'running') return `${toolDoing(entry.tool)}…`
  }
  return 'Thinking…'
}

function entryOf(
  item: Item,
  results: ReadonlyMap<string, { output: Part[]; isError: boolean }>,
  permissions: ReadonlyMap<string, string>,
  asking: ReadonlyMap<string, unknown>,
): Entry | null {
  const key = item.id
  switch (item.kind) {
    case 'message':
      return {
        type: 'person',
        key,
        text: textOf(item.parts),
        files: item.parts.filter((p) => p.type === 'file'),
      }
    case 'agent_message':
      return { type: 'agent', key, from: item.agent, text: textOf(item.parts) }
    case 'context': {
      // A rewrite opens its new journal with a note for the model alone; its note of the tool
      // calls that ran before the change is the person's to read too (ADR 0033).
      const rewrite = item.meta?.[REWRITE_META]
      if (rewrite === 'opening') return null
      if (rewrite === 'ran') return { type: 'wake', key, text: ranText(item.parts) }
      // A deferred context, such as the note that an agent's conversation goes on from another,
      // waits for the next model call, and the person sees it in place.
      return item.role === 'user' ? { type: 'wake', key, text: wakeText(item, item.parts) } : null
    }
    case 'reasoning':
      return item.text?.trim() ? { type: 'reasoning', key, text: item.text.trim() } : null
    case 'text':
      return item.text.trim() === ''
        ? null
        : { type: 'assistant', key, text: item.text, streaming: false }
    case 'tool_call': {
      const result = results.get(item.callId)
      const permission = permissions.get(item.callId)
      if (!result && item.tool === ASK_USER_TOOL && permission !== 'deny')
        return { type: 'question', key, callId: item.callId, input: item.input as AskUserInput }
      const question = asking.get(item.callId)
      if (!result && isServerQuestion(question))
        return { type: 'server-question', key, callId: item.callId, question }
      if (!result && permission === 'pending')
        return { type: 'approval', key, callId: item.callId, tool: item.tool, input: item.input }
      return {
        type: 'tool',
        key,
        at: item.at,
        tool: item.tool,
        input: item.input,
        state: result
          ? result.isError
            ? 'error'
            : 'done'
          : permission === 'deny'
            ? 'error'
            : 'running',
        output: result?.output ?? null,
      }
    }
    case 'model_failed':
      return { type: 'failure', key, text: item.error }
    case 'interrupted':
      return { type: 'interrupted', key }
    case 'compacted':
      return { type: 'compacted', key }
    default:
      return null
  }
}

/** Whether the agent goes on working after this item, until the model answers. */
function startsWork(item: Item): boolean {
  switch (item.kind) {
    case 'message':
    case 'agent_message':
    case 'resumed':
    case 'reasoning':
    case 'tool_result':
    case 'tool_outcome':
    // The call that asked runs again with the answer.
    case 'tool_answer':
      return true
    case 'context':
      return item.defer !== true
    case 'tool_call':
    case 'permission':
      // A call the harness still runs, or a decision it acts on.
      return item.kind === 'tool_call' || item.answer !== 'pending'
    default:
      return false
  }
}
