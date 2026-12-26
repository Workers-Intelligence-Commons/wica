// The one-time pass a person's sentence gives (ADR 0056: the answer holds for that one call and for
// what the call would do, with what the person had changed in it, ADR 0074). A person who writes to an agent while one of its calls waits for them
// answers that call with their sentence, and the agent reads the sentence. If the person agrees,
// the agent may make the same call, the same tool with the same input, once more without being
// asked again. Wica decides nothing from the words: the pass is there whatever the sentence says,
// and only the agent's reading of it makes the call again. Pure: the journal is the only record,
// and the pass is spent when the journal holds the call that used it.

import type { Item } from '@workers-intelligence-commons/harness'
import { calledTool } from '@workers-intelligence-commons/wica-client/api'
import { canonical } from '../services/port.ts'
import { wakeSourceOf } from './wakes.ts'

const sameCall = (a: { tool: string; input: unknown }, b: { tool: string; input: unknown }) =>
  a.tool === b.tool && canonical(a.input) === canonical(b.input)

/** Whether the person answered `item`, a permission, with their sentence. */
export const answeredInWords = (item: Item): boolean => {
  const source = wakeSourceOf(item)
  return item.kind === 'permission' && item.answer === 'deny' && source?.kind === 'person'
    ? source.sentence === true
    : false
}

/**
 * Whether the call `request` goes through on a pass: it is the first call of the same tool with
 * the same input since a request the person answered with a sentence. A later call like it, or any
 * other call, asks again.
 */
export function passes(
  items: readonly Item[],
  request: { readonly callId: string; readonly tool: string; readonly input: unknown },
): boolean {
  const asking = calledTool(request.tool, request.input)
  const calls = items.flatMap((item, at) =>
    item.kind === 'tool_call'
      ? [{ at, callId: item.callId, ...calledTool(item.tool, item.input) }]
      : [],
  )
  return items.some((item, at) => {
    if (!answeredInWords(item) || item.kind !== 'permission') return false
    const asked = calls.find((call) => call.callId === item.callId)
    if (asked === undefined) return false
    const source = wakeSourceOf(item)
    const changes = source?.kind === 'person' ? source.changes : undefined
    const seen = {
      ...asked,
      input: changes ? { ...(asked.input as object), ...changes } : asked.input,
    }
    if (!sameCall(seen, asking)) return false
    // The first call like it after the answer is the one the pass is for.
    const next = calls.find((call) => call.at > at && sameCall(call, asking))
    return next === undefined || next.callId === request.callId
  })
}
