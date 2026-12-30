// An agent that receives a message from another agent may choose not to answer it, and the
// exchange then ends without a word from the person (ADR 0057). The choice is a tool the agent
// calls, so Wica reads it from the journal and never guesses it from what the agent wrote. Pure.

import type { Item } from '@workers-intelligence-commons/harness'
import { calledTool, isCall, STAY_SILENT } from '@workers-intelligence-commons/wica-client/api'

/**
 * Where the turn that ends the journal began: the last message, the last message of another
 * agent, or the last context that asks for an answer. `-1` when the journal has none.
 */
export const turnStart = (items: readonly Item[]): number =>
  items.findLastIndex(
    (item) =>
      item.kind === 'message' ||
      item.kind === 'agent_message' ||
      (item.kind === 'context' && item.defer !== true),
  )

/**
 * Whether the agent, in the turn that ends `items`, chose not to answer a message of another
 * agent. A call in a turn that began with anything else is not that choice: the person who wrote
 * waits for an answer.
 */
export function choseSilence(items: readonly Item[]): boolean {
  const start = turnStart(items)
  if (items[start]?.kind !== 'agent_message') return false
  return items
    .slice(start + 1)
    .some((item) => isCall(item) && calledTool(item.tool, item.input).tool === STAY_SILENT)
}
