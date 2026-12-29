// Finding words in a text whatever their case and their accents, so that "resume" finds "Résumé":
// a dictated word often loses its accents. Pure.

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
