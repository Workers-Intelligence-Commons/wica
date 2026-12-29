// The one sentence that is an agreement: the one by which a person accepts a new agent, in the
// conversation that makes it (ADR 0074). Everywhere else only a button allows a call (ADR 0090).
// Pure: the journal is the only record.

import type { Item } from '@workers-intelligence-commons/harness'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import { calledTool } from '@workers-intelligence-commons/wica-client/api'
import { type Agreement, canonical } from '../services/port.ts'
import { wakeSourceOf } from './wakes.ts'

/** Whether the person answered `item`, a permission, with their sentence. */
const answeredInWords = (item: Item): boolean => {
  const source = wakeSourceOf(item)
  return item.kind === 'permission' && item.answer === 'deny' && source?.kind === 'person'
    ? source.sentence === true
    : false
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
