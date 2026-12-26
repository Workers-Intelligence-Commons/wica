// The field of a message begun, kept in the browser as it is typed. The same field may be open in
// several tabs: each takes in what another one changed, and none erases it.

import { draftOf, fieldOn, keepDraft, onDraftElsewhere } from '../conversation/kept.ts'
import { mergeWords } from '../conversation/merge-words.ts'
import { writeInto, writesByItself } from '../ui/write-into.ts'

export type SharedDraft = {
  /** Takes in what is kept, and keeps what the field holds. */
  readonly meet: () => void
  readonly stop: () => void
}

/** Keeps the words of `element` in `place`. `begun`: what was kept there as the field began. */
export function shareDraft(
  element: HTMLTextAreaElement,
  place: string,
  begun: string,
): SharedDraft {
  /** What was kept the last time the field and the browser held the same. */
  let base = begun
  let composing = false
  const meet = () => {
    const mine = element.value
    const kept = draftOf(place)
    // A word being composed, such as one dictated on a phone, breaks when the field changes.
    if (composing && kept !== base) return
    const { text, placeOf } = mergeWords(base, mine, kept)
    if (text !== kept) keepDraft(place, text)
    base = draftOf(place)
    if (text === mine) return
    const { selectionStart, selectionEnd } = element
    // Where nobody writes, a cursor at the end stays there, to go on after the words that came.
    const follows = mine === '' || (selectionStart === mine.length && !document.hasFocus())
    if (follows) writeInto(element, text, text.length, text.length)
    else writeInto(element, text, placeOf(selectionStart), placeOf(selectionEnd))
  }
  const typed = () => {
    if (!writesByItself()) meet()
  }
  const composes = () => {
    composing = true
  }
  const composed = () => {
    composing = false
    // Once the browser has put the word in the field.
    setTimeout(meet)
  }
  element.addEventListener('input', typed)
  element.addEventListener('compositionstart', composes)
  element.addEventListener('compositionend', composed)
  const left = fieldOn(place, meet)
  const deaf = onDraftElsewhere(place, meet)
  meet()
  return {
    meet,
    stop() {
      element.removeEventListener('input', typed)
      element.removeEventListener('compositionstart', composes)
      element.removeEventListener('compositionend', composed)
      deaf()
      left()
    },
  }
}
