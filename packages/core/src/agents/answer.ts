// Where the answer to a message stands, read from the conversation each time someone asks, so
// nothing else keeps it.

import { type Item, replay } from '@workers-intelligence-commons/harness'

export type AnswerStatus = 'working' | 'completed' | 'failed' | 'cancelled'

export type AnswerState =
  | { readonly status: 'working'; readonly statusMessage: string }
  | { readonly status: 'completed'; readonly answer: string }
  | { readonly status: 'failed'; readonly error: string }
  | { readonly status: 'cancelled' }

/** Whose wake-up an item records, as the agents module writes it in `meta.wake`. */
const wakeKind = (item: Item) =>
  (item.meta as { wake?: { kind?: unknown } } | undefined)?.wake?.kind

/**
 * Where the answer stands, from the conversation's items in order. The message is the first one
 * from a person or another agent after the place it was sent at; the answer is complete once the agent waits for nothing more
 * after it, and is the text the agent wrote since.
 */
export function answerState(items: readonly Item[], after: number): AnswerState {
  const start = items.findIndex(
    (item, index) =>
      index >= after &&
      (item.kind === 'agent_message' || (item.kind === 'message' && wakeKind(item) === 'person')),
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

const waitingIn = (items: readonly Item[]) =>
  replay(items).calls.filter(
    (call) => call.permission === 'pending' && call.result !== 'final' && !call.outcome,
  )

/**
 * The calls of a journal that wait for the permission of a person. With `seen`, the last items
 * someone had before them as they wrote, only those that waited there already (ADR 0105).
 */
export function waitingCalls(items: readonly Item[], seen?: readonly string[] | null) {
  const waiting = waitingIn(items)
  if (seen == null || waiting.length === 0) return waiting
  const last = items.findLastIndex(({ id }) => seen.includes(id))
  const then = new Set(waitingIn(items.slice(0, last + 1)).map(({ callId }) => callId))
  return waiting.filter(({ callId }) => then.has(callId))
}
