// The MCP task a message to an agent becomes (ADR 0017). A task holds no state of its own: its
// identifier names the agent and the place in the conversation where the message was sent, and
// its status is read from the conversation each time a client asks.

import { type Item, replay } from '@workers-intelligence-commons/harness'

/** What a task identifier names. */
export type TaskRef = {
  readonly agentId: string
  /** The number of items the conversation held when the message was sent. */
  readonly after: number
  /** When the message was sent, as an ISO 8601 date. */
  readonly createdAt: string
}

export type TaskStatus = 'working' | 'completed' | 'failed' | 'cancelled'

export type TaskState =
  | { readonly status: 'working'; readonly statusMessage: string }
  | { readonly status: 'completed'; readonly answer: string }
  | { readonly status: 'failed'; readonly error: string }
  | { readonly status: 'cancelled' }

const toBase64Url = (text: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(text)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')

const fromBase64Url = (text: string) =>
  new TextDecoder().decode(
    Uint8Array.from(atob(text.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0)),
  )

export const taskId = (ref: TaskRef): string =>
  toBase64Url(JSON.stringify([ref.agentId, ref.after, ref.createdAt]))

/** The task an identifier names, or `null` for one this server never gave. */
export function readTaskId(id: string): TaskRef | null {
  try {
    const value: unknown = JSON.parse(fromBase64Url(id))
    if (!Array.isArray(value) || value.length !== 3) return null
    const [agentId, after, createdAt] = value as unknown[]
    if (typeof agentId !== 'string' || typeof createdAt !== 'string') return null
    if (!Number.isSafeInteger(after) || (after as number) < 0) return null
    return { agentId, after: after as number, createdAt }
  } catch {
    return null
  }
}

/** Whose wake-up an item records, as the agents module writes it in `meta.wake`. */
const wakeKind = (item: Item) =>
  (item.meta as { wake?: { kind?: unknown } } | undefined)?.wake?.kind

/**
 * Where the task stands, from the conversation's items in order. The message is the first one
 * from a person after the task's place; the task completes once the agent waits for nothing more
 * after it, and its answer is the text the agent wrote since.
 */
export function taskState(items: readonly Item[], after: number): TaskState {
  const start = items.findIndex(
    (item, index) => index >= after && item.kind === 'message' && wakeKind(item) === 'person',
  )
  if (start === -1) return { status: 'working', statusMessage: 'The message waits for the agent.' }
  const since = items.slice(start + 1)
  if (since.some((item) => item.kind === 'interrupted')) return { status: 'cancelled' }
  const state = replay(items)
  const last = since.at(-1)
  if (state.failed && last?.kind === 'model_failed') return { status: 'failed', error: last.error }
  if (state.calls.some((call) => call.permission === 'pending' && call.result === 'none'))
    return { status: 'working', statusMessage: "The agent waits for the person's permission." }
  if (state.needsAnswer || state.calls.some((call) => call.result === 'none'))
    return { status: 'working', statusMessage: 'The agent is working.' }
  const answer = since.flatMap((item) => (item.kind === 'text' ? [item.text] : [])).join('\n\n')
  return { status: 'completed', answer }
}
