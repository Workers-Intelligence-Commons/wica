// What was said in a conversation, as a person reads it: the words of a message without what only
// the model needs. Pure.

import type { Item, Part } from '@workers-intelligence-commons/harness'
import { findAll, fold } from './find.ts'
import { plainMessage } from './passage.ts'
import { plainText } from './plain.ts'

export { findAll, fold, type Match } from './find.ts'
export { plainText } from './plain.ts'

/** What a Wicamarade received from another one. */
export type FromAnother = {
  readonly kind: 'task' | 'question' | 'message'
  readonly text: string
}

const TASK =
  /^Task from conversation "[^"]*", which created you:\n\n([\s\S]*)\n\nWhen you are done, report your result\. Reply with the answer tool, giving conversation "[^"]*" and question "[^"]*"\.$/u
const QUESTION =
  /^Question from conversation "[^"]*":\n\n([\s\S]*)\n\nReply with the answer tool, giving conversation "[^"]*" and question "[^"]*"\.$/u

/**
 * The SDK wraps a task or a question in lines for the model: which conversation sent it, and how to
 * answer. This is the task or the question inside the text a Wicamarade received; any other text is
 * as it came.
 */
export function fromAnother(text: string): FromAnother {
  const task = TASK.exec(text)?.[1]
  if (task !== undefined) return { kind: 'task', text: task }
  const question = QUESTION.exec(text)?.[1]
  if (question !== undefined) return { kind: 'question', text: question }
  return { kind: 'message', text }
}

const textOf = (parts: readonly Part[]): string =>
  parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n')

/**
 * The words of a message that someone wrote, on one line and without the marks of Markdown; `null`
 * for an item that is no message, such as a thought or a call, or that says nothing.
 */
export function saidBy(item: Item): string | null {
  const written =
    item.kind === 'text'
      ? item.text
      : item.kind === 'message'
        ? plainMessage(textOf(item.parts))
        : item.kind === 'agent_message'
          ? plainMessage(fromAnother(textOf(item.parts).trim()).text)
          : ''
  // One database keeps no text that holds this character.
  const words = plainText(written.replaceAll('\0', ''))
  return words === '' ? null : words
}

/** How much of a message shows on each side of a word found in it. */
const BEFORE = 40
const AFTER = 140

/** The words that a search looks for, each of which a message must hold. */
export const wordsOf = (search: string): string[] => [
  ...new Set(search.split(/\s+/u).filter((word) => fold(word).folded !== '')),
]

/** `text` cut around the first place that holds one of `words`, between two words. */
export function around(text: string, words: readonly string[]): string {
  const starts = words.flatMap((word) => findAll(text, word)[0]?.start ?? [])
  const first = starts.length === 0 ? 0 : Math.min(...starts)
  const near = Math.max(0, first - BEFORE)
  const space = near === 0 ? -1 : text.indexOf(' ', near)
  const from = near === 0 ? 0 : space !== -1 && space < first ? space + 1 : near
  const far = Math.min(text.length, first + AFTER)
  const end = far === text.length ? far : text.lastIndexOf(' ', far)
  const to = end > first ? end : far
  return `${from > 0 ? '…' : ''}${text.slice(from, to)}${to < text.length ? '…' : ''}`
}
