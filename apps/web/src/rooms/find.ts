// Finding words in the conversation of a room (the wica-interface skill, "Wica is rooms you move
// through": the room's search is on its wall). Pure: the room's find bar gives it what it found on
// the page.

import { say } from '../language/i18n.ts'

/** The match after `current` of `count`, or before it with `back`, going round at either end. */
export function stepMatch(current: number, count: number, back: boolean): number {
  if (count === 0) return -1
  if (current < 0) return back ? count - 1 : 0
  return (current + (back ? count - 1 : 1)) % count
}

/**
 * The match the search starts on: the first one at or below `viewTop`, the top of what the person
 * sees, as a browser's own search does; the last one when every match is above it.
 */
export function startMatch(tops: readonly number[], viewTop: number): number {
  if (tops.length === 0) return -1
  const below = tops.findIndex((top) => top >= viewTop)
  return below === -1 ? tops.length - 1 : below
}

/** What the find bar says of its matches. */
export function countWords(current: number, count: number, query: string): string {
  if (query.trim() === '') return ''
  if (count === 0) return say('rooms:noMatch')
  return say('rooms:matchOf', { at: current + 1, all: count })
}

/** The keys that act on the find bar, from anywhere in the room or from its field. */
export type FindKey = 'open' | 'next' | 'previous' | 'close' | null

/**
 * What a key does to the room's search: Ctrl+F, or ⌘F on a Mac, opens it; in its field, Enter and
 * Ctrl+G (⌘G) go to the next match, with Shift to the previous one, and Escape closes it.
 */
export function findKey(
  event: {
    readonly key: string
    readonly ctrlKey: boolean
    readonly metaKey: boolean
    readonly shiftKey: boolean
    readonly altKey: boolean
  },
  inField: boolean,
): FindKey {
  const command = (event.ctrlKey || event.metaKey) && !event.altKey
  const key = event.key.toLocaleLowerCase()
  if (command && key === 'f') return 'open'
  if (!inField) return null
  if (event.key === 'Escape') return 'close'
  if (event.key === 'Enter' || (command && key === 'g')) return event.shiftKey ? 'previous' : 'next'
  return null
}
