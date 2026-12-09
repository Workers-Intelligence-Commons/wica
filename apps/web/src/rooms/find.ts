// Finding words in the conversation of a room (the wica-interface skill, "Wica is rooms you move
// through": the room's search is on its wall). What the person types matches whatever its case
// and its accents, so that "resume" finds "Résumé", since a dictated word often loses its accents.
// Pure: the room's find bar gives it the text it reads on the page.

/** A match, as the offsets of its first character and of the character after its last one. */
export type Match = { readonly start: number; readonly end: number }

/** A character as the search compares it: without its accents, in lower case. */
const foldChar = (char: string) =>
  char.normalize('NFD').replaceAll(/\p{M}/gu, '').toLocaleLowerCase()

/**
 * The text as the search compares it, with, for each of its code units, the offset in `text` of
 * the character it comes from, so that a match found in the folded text points back into `text`.
 */
export function fold(text: string): { readonly folded: string; readonly from: readonly number[] } {
  let folded = ''
  const from: number[] = []
  let at = 0
  for (const char of text) {
    const f = foldChar(char)
    folded += f
    for (let i = 0; i < f.length; i++) from.push(at)
    at += char.length
  }
  return { folded, from }
}

/** Every place `query` appears in `text`, whatever their case and accents, in order. */
export function findAll(text: string, query: string): Match[] {
  const wanted = fold(query.trim()).folded
  if (wanted === '') return []
  const { folded, from } = fold(text)
  const matches: Match[] = []
  let i = folded.indexOf(wanted)
  while (i !== -1) {
    // The match ends where the character after the one its last folded unit comes from starts.
    const lastStart = from[i + wanted.length - 1] ?? text.length
    let after = i + wanted.length
    while (after < from.length && from[after] === lastStart) after++
    matches.push({ start: from[i] ?? 0, end: from[after] ?? text.length })
    i = folded.indexOf(wanted, i + wanted.length)
  }
  return matches
}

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
  if (count === 0) return 'No match'
  return `${current + 1} of ${count}`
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
