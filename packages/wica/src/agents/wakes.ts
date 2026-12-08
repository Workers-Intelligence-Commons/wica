// What each source of a wake-up hands the harness, and how the journal item of a wake-up names its
// source. Pure.

import type { Input, Item, Meta, Part } from '@workers-intelligence-commons/harness'
import type { QueuedWake, SendOptions, Timer, Wake } from './port.ts'

const text = (value: string): Part[] => [{ type: 'text', text: value }]

export function personMessage(parts: Part[], options: SendOptions = {}): Wake {
  const { reasoning, actionId, model } = options
  return {
    source: {
      kind: 'person',
      ...(actionId === undefined ? {} : { actionId }),
      ...(model === undefined ? {} : { model }),
    },
    input: { type: 'message', parts, ...(reasoning ? { reasoning } : {}) },
    ...(actionId === undefined ? {} : { key: `message:${actionId}` }),
  }
}

export function permissionDecision(
  callId: string,
  decision: { answer: 'allow' } | { answer: 'deny'; reason: string },
): Wake {
  return {
    source: { kind: 'person' },
    input: { type: 'permission', callId, decision, decidedBy: 'person' },
  }
}

/** A timer that fired at `due`, with the earlier firings it missed. */
export function timerWake(timer: Timer, due: Date, missed: number): Wake {
  const late =
    missed > 0 ? ` It was due at ${due.toISOString()} and missed ${missed} earlier times.` : ''
  return {
    source: {
      kind: 'timer',
      timerId: timer.id,
      setBy: timer.setBy,
      due: due.toISOString(),
      missed,
    },
    // A timer the agent set carries the agent's own words, which may come from text it read.
    input: {
      type: 'context',
      role: 'user',
      trust: timer.setBy === 'person' ? 'owner' : 'known',
      parts: text(`Timer ${timer.id} fired: ${timer.note}.${late}`),
    },
    key: `timer:${timer.id}:${due.toISOString()}`,
  }
}

export const deadlineWake = (at: Date): Wake => ({
  source: { kind: 'deadline' },
  input: { type: 'timeout' },
  key: `deadline:${at.toISOString()}`,
})

/** A request to the agent's webhook address: anyone who knows the address may send it. */
export const webhookWake = (body: string, requestId: string): Wake => ({
  source: { kind: 'webhook' },
  input: {
    type: 'context',
    role: 'user',
    trust: 'untrusted',
    parts: text(`A request reached your webhook address:\n${body}`),
  },
  key: `webhook:${requestId}`,
})

export const mcpWake = (server: string, body: string, notificationId: string): Wake => ({
  source: { kind: 'mcp', server },
  input: {
    type: 'context',
    role: 'user',
    trust: 'untrusted',
    parts: text(`The MCP server ${server} sent a notification:\n${body}`),
  },
  key: `mcp:${server}:${notificationId}`,
})

/** The end of a background call; delivered twice, it reaches the conversation once. */
export const backgroundOutcomeWake = (callId: string, output: Part[], isError: boolean): Wake => ({
  source: { kind: 'background', callId },
  input: { type: 'tool_outcome', callId, output, ...(isError ? { isError: true } : {}) },
  key: `background:${callId}`,
})

/** The harness input of a queued wake-up, at `at`; the key makes a retried delivery write once. */
export function inputOf(wake: QueuedWake, at: Date): Input {
  const key = wake.key ?? `wake:${wake.agentId}:${wake.seq}`
  const keyed =
    wake.input.type === 'message' ||
    wake.input.type === 'context' ||
    wake.input.type === 'agent_message'
  return { ...wake.input, at: at.toISOString(), ...(keyed ? { key } : {}) }
}

/** The kinds of item an input writes as its own, in the order the harness writes them. */
const written: Record<Input['type'], readonly Item['kind'][]> = {
  message: ['message'],
  context: ['context'],
  agent_message: ['agent_message'],
  tool_outcome: ['tool_result', 'tool_outcome'],
  permission: ['permission'],
  tool_answer: ['tool_answer'],
  interrupt: ['interrupted'],
  resume: ['resumed'],
  timeout: [],
}

/** The key under which the item of a wake-up keeps its source. */
export const WAKE_META = 'wake'

/**
 * The items of the first write of a call to `send`, with the wake-up's source on the item the
 * input wrote. When the input wrote nothing of its own, as a message already delivered, the items
 * are returned as they are.
 */
export function withWakeSource(items: readonly Item[], input: Input, wake: Wake): Item[] {
  const kinds = written[input.type]
  const index = items.findLastIndex((item) => kinds.includes(item.kind))
  if (index < 0) return [...items]
  return items.map((item, i) =>
    i === index
      ? ({ ...item, meta: { ...item.meta, [WAKE_META]: wake.source } as Meta } as Item)
      : item,
  )
}
