// What a rewrite by the person (ADR 0033) writes into the conversation's new journal besides the
// journal it keeps: the note that opens it, and the note that lists the tool calls that ran in the
// part it cut, whose effects a rewrite cannot undo. Pure.

import type { Item, Part } from '@workers-intelligence-commons/harness'
import type { Without } from './asked.ts'
import { type Sight, shownInput } from './shown.ts'

/** The key of the item metadata that marks the notes of a rewrite, for the interface. */
import { isCall } from '@workers-intelligence-commons/wica-client/api'
export { REWRITE_META } from '@workers-intelligence-commons/wica-client/api'

/** Which note of a rewrite an item is: the opening of the new journal, or the calls that ran. */
export type RewriteNote = 'opening' | 'ran'

/** The context that opens the new journal, before the journal it keeps. */
export const OPENING_NOTE =
  'The person changed this conversation at an earlier point. What follows is the conversation up to that point; what came after it is gone.'

/** What begins a new conversation of a thread, after a silence (ADR 0057). */
export const THREAD_NOTE =
  'This is a new conversation with the person, in the same thread as earlier ones. Nothing was said or done here for a while, so what came before is not in front of you.'

/** What heads the agent's general note, which holds its instructions, where a conversation begins (ADR 0058). */
export const GENERAL_NOTE_HEAD = 'Your instructions, which you keep at own/general.md:'

/**
 * What follows the note of a new conversation that takes up an earlier one of the thread at a
 * message the person changed (ADR 0061).
 */
export const TAKEN_UP_NOTE =
  'The person took up an earlier conversation of this thread at one of its messages, which they changed. What follows is that conversation up to that message.'

/** Characters of a call's arguments, and of its outcome, that the note keeps. */
const SHORT = 200

function short(text: string): string {
  const line = text.replace(/\s+/g, ' ')
  return line.length > SHORT ? `${line.slice(0, SHORT - 1)}…` : line
}

const partsText = (parts: readonly Part[]) =>
  parts
    .map((p) => (p.type === 'text' ? p.text : `[file ${p.mediaType}]`))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim()

/**
 * The tool calls of `items` that ran: allowed, then given to their tool, whatever their outcome.
 * Each is a line with the tool's name, a short form of its arguments, and its outcome, without
 * their secrets, hidden before the cut, which could leave only a part of one. `without` says what goes
 * unsaid, since someone else wrote it.
 */
export function ranCalls(
  items: readonly Item[],
  sight: Sight,
  without: Without = { results: new Set(), calls: new Set() },
): string[] {
  const allowed = new Map<string, boolean>()
  const outcomes = new Map<string, { text: string; isError: boolean } | 'running'>()
  for (const item of items) {
    if (item.kind === 'permission') allowed.set(item.callId, item.answer === 'allow')
    else if (item.kind === 'tool_running') {
      if (!outcomes.has(item.callId)) outcomes.set(item.callId, 'running')
    } else if (item.kind === 'tool_outcome' || (item.kind === 'tool_result' && !item.receipt))
      outcomes.set(item.callId, { text: partsText(item.output), isError: item.isError === true })
    else if (item.kind === 'tool_result' && !outcomes.has(item.callId))
      outcomes.set(item.callId, 'running')
  }
  const lines: string[] = []
  for (const item of items) {
    if (!isCall(item) || allowed.get(item.callId) !== true) continue
    const outcome = outcomes.get(item.callId)
    if (outcome === undefined) continue
    if (without.calls.has(item.callId)) {
      lines.push(`- ${item.tool} failed`)
      continue
    }
    const input = short(JSON.stringify(shownInput(item.tool, item.input ?? null, sight)))
    const result =
      outcome === 'running'
        ? 'still running in the background'
        : `${outcome.isError ? 'failed' : 'returned'}: ${without.results.has(item.callId) ? '(words of someone else, left out here)' : short(sight.known.text(outcome.text)) || '(nothing)'}`
    lines.push(`- ${item.tool} ${input} ${result}`)
  }
  return lines
}

/**
 * The note that tells the model which tool calls ran in the part a rewrite cut, or `null` when
 * none ran.
 */
export function ranNote(cut: readonly Item[], sight: Sight, without?: Without): string | null {
  const lines = ranCalls(cut, sight, without)
  if (lines.length === 0) return null
  return [
    'Before the person changed this conversation, it went on past this point, and these tool calls ran there. What they did stays done:',
    ...lines,
  ].join('\n')
}
