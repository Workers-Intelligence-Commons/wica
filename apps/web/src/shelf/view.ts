// Brings a passage of an open text into view, whether its piece is drawn or being written.

import { sourcePlace } from './blocks.ts'

/** A passage of the text, by the places where it starts and ends. */
export type Passage = { readonly start: number; readonly end: number }

/** What a passage keeps between it and the edge of the view. */
const MARGIN = 24

/** Scrolls `view` so that `passage` shows, unless it does already. */
export function bringIntoView(view: HTMLElement, text: string, passage: Passage) {
  const from = lineAt(view, text, passage.start)
  const to = lineAt(view, text, Math.max(passage.start, passage.end)) ?? from
  if (from === null || to === null) return
  const { top, height } = view.getBoundingClientRect()
  if (from.top >= top && to.bottom <= top + height) return
  const tall = to.bottom - from.top
  const above = tall + 2 * MARGIN > height ? MARGIN : (height - tall) / 2
  view.scrollTop += from.top - top - above
}

const at = (piece: HTMLElement) => Number(piece.dataset['at'])

type Line = { readonly top: number; readonly bottom: number }

/** Where the line that holds a place of the text is on the screen. */
function lineAt(view: HTMLElement, text: string, place: number): Line | null {
  const field = view.querySelector<HTMLTextAreaElement>('.wica-writing-field > textarea')
  const pieces = [...view.querySelectorAll<HTMLElement>('[data-at]')]
  const piece = pieces.findLast((it) => at(it) <= place)
  const start = field === null ? -1 : Number(field.dataset['start'])
  if (field !== null && start <= place && (piece === undefined || start >= at(piece)))
    return lineIn(field, place - start)
  if (piece === undefined) return pieces[0]?.getBoundingClientRect() ?? null
  const source = text.slice(at(piece))
  const words = document.createTreeWalker(piece, NodeFilter.SHOW_TEXT)
  let drawn = ''
  for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
    const before = drawn.length
    drawn += node.textContent
    if (sourcePlace(source, drawn) < place - at(piece)) continue
    const range = document.createRange()
    let offset = 0
    while (
      offset < drawn.length - before - 1 &&
      sourcePlace(source, drawn.slice(0, before + offset + 1)) <= place - at(piece)
    )
      offset++
    range.setStart(node, offset)
    range.setEnd(node, Math.min(offset + 1, drawn.length - before))
    return range.getBoundingClientRect()
  }
  return piece.getBoundingClientRect()
}

/** The line of a field that holds a place of its words: a copy that ends there is as tall as it. */
function lineIn(field: HTMLTextAreaElement, place: number): Line {
  const copy = field.cloneNode() as HTMLTextAreaElement
  copy.removeAttribute('id')
  copy.style.height = '0'
  copy.style.minHeight = '0'
  copy.value = field.value.slice(0, place)
  field.after(copy)
  const { scrollHeight } = copy
  copy.remove()
  const style = getComputedStyle(field)
  const bottom =
    field.getBoundingClientRect().top + scrollHeight - Number.parseFloat(style.paddingBottom)
  return { top: bottom - Number.parseFloat(style.lineHeight), bottom }
}
