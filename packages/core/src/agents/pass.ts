// The one-time pass a person's sentence gives (ADR 0056: the answer holds for that one call and for
// what the call would do). A person who writes to an agent while one of its calls waits for them
// answers that call with their sentence, and the agent reads the sentence. If the person agrees,
// the agent may make the same call, the same tool with the same input, once more without being
// asked again. Wica decides nothing from the words: the pass is there whatever the sentence says,
// and only the agent's reading of it makes the call again. Pure: the journal is the only record,
// and the pass is spent when the journal holds the call that used it.

import type { Item } from '@workers-intelligence-commons/harness'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import { calledTool } from '@workers-intelligence-commons/wica-client/api'
import { type Agreement, canonical } from '../services/port.ts'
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
    if (asked === undefined || !sameCall(asked, asking)) return false
    // The first call like it after the answer is the one the pass is for.
    const next = calls.find((call) => call.at > at && sameCall(call, asking))
    return next === undefined || next.callId === request.callId
  })
}

/** The tool of the conversation that makes a new agent, and the field that says the person agreed. */
const MAKES = 'create_agent'

/** The person said something at `item`: a message, an answer to a question, or a decision. */
const isTheirs = (item: Item) =>
  item.kind === 'message' ||
  item.kind === 'tool_answer' ||
  (item.kind === 'permission' && item.decidedBy === 'person')

/**
 * In the conversation that makes a new agent, a sentence is an agreement in one case only (ADR
 * 0074): `request` says that the person agreed, it is the first such call after the one sentence
 * they wrote about the sheet, with nothing more from them since, and it asks for what that sheet
 * showed, their changes included. Answers who the agent works for as they agreed, `null` otherwise.
 */
export function agreedInWords(
  items: readonly Item[],
  request: { readonly callId: string; readonly tool: string; readonly input: unknown },
): Agreement | null {
  const asking = calledTool(request.tool, request.input)
  const { agreed, ...wanted } = (asking.input ?? {}) as Readonly<Record<string, unknown>>
  if (asking.tool !== MAKES || agreed !== true) return null
  const at = items.findLastIndex(answeredInWords)
  const answer = items[at]
  if (answer?.kind !== 'permission') return null
  const source = wakeSourceOf(answer)
  const saw = source?.kind === 'person' ? source.saw : undefined
  const from = items.findIndex((it) => it.kind === 'tool_call' && it.callId === answer.callId)
  const sheet = items[from]
  if (saw === undefined || sheet?.kind !== 'tool_call') return null
  const since = items.slice(from + 1)
  // The sentence and the answer it gives to the call, and nothing else from the person.
  if (since.filter(isTheirs).length !== 2) return null
  if (since.filter((it) => it.kind === 'message').length !== 1) return null
  // Its immediate reply: a question of its own that the person answers since is another matter.
  const next = since.find(
    (it) =>
      it.kind === 'tool_call' &&
      (it.tool === ASK_USER_TOOL || calledTool(it.tool, it.input).tool === MAKES),
  )
  if (next?.kind === 'tool_call' && next.callId !== request.callId) return null
  const { agreed: _, ...showed } = calledTool(sheet.tool, sheet.input).input as Readonly<
    Record<string, unknown>
  >
  return canonical({ ...showed, ...saw.changes }) === canonical(wanted)
    ? { organizationId: saw.organizationId }
    : null
}
