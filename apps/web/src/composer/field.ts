// What a press elsewhere in the room writes in the field of its message: a quote to reply to, or the
// name of someone. The person goes on after it, by hand or by dictating.

/** The fields on screen, by the place of their draft. */
const fields = new Map<string, (change: (words: string) => string) => void>()

/** Lets presses write in the field of `place` while it is on screen. */
export function takesWords(
  place: string,
  rewrite: (change: (words: string) => string) => void,
): () => void {
  fields.set(place, rewrite)
  return () => {
    if (fields.get(place) === rewrite) fields.delete(place)
  }
}

/** What the field holds once `words` came after it; `apart`: in a paragraph of their own. */
export function withWordsAfter(before: string, words: string, apart: boolean): string {
  const kept = before.trimEnd()
  return kept === '' ? words : `${kept}${apart ? '\n\n' : ' '}${words}`
}

/** Writes `words` at the end of the field of `place`; `false` when none is on screen. */
export function addWords(place: string, words: string, apart = false): boolean {
  const rewrite = fields.get(place)
  rewrite?.((before) => withWordsAfter(before, words, apart))
  return rewrite !== undefined
}
