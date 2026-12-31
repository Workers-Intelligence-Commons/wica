// When an agent falls asleep in a place where it talks (ADR 0057): after a set silence, the next
// message or timer there begins a new conversation of the same thread. Shared by Wica, which
// begins the new conversation, and by its interface, which shows the crab asleep. Pure.

import type { Item } from '@workers-intelligence-commons/harness'
import { isCall } from './calls.ts'

/** How long nothing is said or done in a place before its agent falls asleep there. */
export const SLEEP_AFTER_MS = 6 * 60 * 60 * 1000

/**
 * Whether a call of `items` still waits for something: a decision of the person, the answer to a
 * question, or the outcome of its tool. An agent does not fall asleep while one waits, or it would
 * forget what it just asked.
 */
export function waitsForSomething(items: readonly Item[]): boolean {
  const open = new Set<string>()
  for (const item of items) {
    if (isCall(item)) open.add(item.callId)
    else if ((item.kind === 'tool_result' && item.receipt !== true) || item.kind === 'tool_outcome')
      open.delete(item.callId)
  }
  return open.size > 0
}

/**
 * When the agent of a conversation whose journal holds `items` falls asleep: `after` the last
 * thing said or done there. `null` when it does not, because nothing was ever sent there, or
 * because a call still waits.
 */
export function sleepsAt(items: readonly Item[], after = SLEEP_AFTER_MS): Date | null {
  if (!items.some((item) => item.kind === 'message' || item.kind === 'agent_message')) return null
  if (waitsForSomething(items)) return null
  const last = items.at(-1)
  return last === undefined ? null : new Date(Date.parse(last.at) + after)
}

/** Whether the agent is asleep at `now`, as `sleepsAt` says. */
export function asleepAt(items: readonly Item[], now: Date, after = SLEEP_AFTER_MS): boolean {
  const at = sleepsAt(items, after)
  return at !== null && at.getTime() <= now.getTime()
}
