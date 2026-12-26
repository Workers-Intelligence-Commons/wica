// The words a person looks for in what was said in a room, whatever their case and accents. Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { plainMessage } from '@workers-intelligence-commons/wica-client/passage'
import { plainText } from '../markdown/plain.ts'
import { findAll } from '../rooms/find.ts'

/** The newest message that holds the words, cut around the first of them. */
export type Said = { readonly before: string; readonly word: string; readonly after: string }

/** How much of the message shows on each side of the word. */
const BEFORE = 32
const AFTER = 80

const wordsOf = (item: Item): string =>
  item.kind === 'text'
    ? item.text
    : item.kind === 'message' || item.kind === 'agent_message'
      ? item.parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join(' ')
      : ''

/** Where every word of `search` was said in one message of the person, of the Wicamarade, or of another who wrote to it. */
export function saidIn(items: readonly Item[], search: string): Said | null {
  const words = search.split(/\s+/u).filter(Boolean)
  if (words.length === 0) return null
  for (const item of items.toReversed()) {
    const text = plainText(plainMessage(wordsOf(item)))
    const matches = words.map((word) => findAll(text, word)[0])
    const [first] = matches
    if (first === undefined || matches.includes(undefined)) continue
    // The cut falls between two words, so that the line never starts in the middle of one.
    const cut = Math.max(0, first.start - BEFORE)
    const space = cut === 0 ? -1 : text.indexOf(' ', cut)
    const from = cut === 0 ? 0 : space !== -1 && space < first.start ? space + 1 : cut
    const to = Math.min(text.length, first.end + AFTER)
    return {
      before: `${from > 0 ? '…' : ''}${text.slice(from, first.start)}`,
      word: text.slice(first.start, first.end),
      after: `${text.slice(first.end, to)}${to < text.length ? '…' : ''}`,
    }
  }
  return null
}
