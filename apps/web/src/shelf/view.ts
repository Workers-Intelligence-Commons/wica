// Where a passage of an open text is on the screen: brings it into view, whether its piece is drawn or
// being written, marks its words, and reads the ones the person chose.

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
  const spot = spotsIn(piece, text)(place)
  if (spot === null) return piece.getBoundingClientRect()
  const range = document.createRange()
  range.setStart(spot.node, spot.offset)
  range.setEnd(spot.node, Math.min(spot.offset + 1, spot.node.data.length))
  return range.getBoundingClientRect()
}

type Spot = { readonly node: Text; readonly offset: number }

/** Finds in a drawn piece the letter that a place of the text comes to, or the last one. */
function spotsIn(piece: HTMLElement, text: string): (place: number) => Spot | null {
  const from = at(piece)
  const source = text.slice(from)
  const nodes: { readonly node: Text; readonly start: number }[] = []
  let drawn = ''
  const words = document.createTreeWalker(piece, NodeFilter.SHOW_TEXT)
  for (let node = words.nextNode(); node !== null; node = words.nextNode()) {
    nodes.push({ node: node as Text, start: drawn.length })
    drawn += node.textContent
  }
  return (place) => {
    // The longest start of the piece that the source holds before the place.
    let [low, high] = [0, drawn.length]
    while (low < high) {
      const middle = Math.ceil((low + high) / 2)
      if (sourcePlace(source, drawn.slice(0, middle)) <= place - from) low = middle
      else high = middle - 1
    }
    const held = nodes.findLast(({ start }) => start <= low)
    return held === undefined ? null : { node: held.node, offset: low - held.start }
  }
}

const HIGHLIGHT = 'wica-passage'

/** Marks the words of a passage where they are drawn, or no words with `null`. */
export function highlight(view: HTMLElement | null, text: string, passage: Passage | null) {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return
  CSS.highlights.delete(HIGHLIGHT)
  if (view === null || passage === null) return
  const ranges = [...view.querySelectorAll<HTMLElement>('[data-at]')].flatMap((piece, i, all) => {
    const next = all[i + 1]
    if (at(piece) >= passage.end || (next !== undefined && at(next) <= passage.start)) return []
    const spot = spotsIn(piece, text)
    const [from, to] = [spot(Math.max(at(piece), passage.start)), spot(passage.end)]
    if (from === null || to === null) return []
    const range = document.createRange()
    range.setStart(from.node, from.offset)
    range.setEnd(to.node, to.offset)
    return [range]
  })
  CSS.highlights.set(HIGHLIGHT, new Highlight(...ranges))
}

/** The words the person chose in the drawn text, by their places; `null` for none. */
export function chosenIn(view: HTMLElement, text: string): Passage | null {
  const selection = getSelection()
  if (selection === null || selection.isCollapsed) return null
  const range = selection.getRangeAt(0)
  const placeOf = (node: Node, offset: number) => {
    const piece = (node instanceof Element ? node : node.parentElement)?.closest<HTMLElement>(
      '[data-at]',
    )
    if (piece == null || !view.contains(piece)) return null
    const before = document.createRange()
    before.selectNodeContents(piece)
    before.setEnd(node, offset)
    return at(piece) + sourcePlace(text.slice(at(piece)), before.toString())
  }
  const start = placeOf(range.startContainer, range.startOffset)
  const end = placeOf(range.endContainer, range.endOffset)
  if (start === null || end === null || end <= start) return null
  // The marks of Markdown before the first word are no words the person saw.
  const marks = /^\s*(?:(?:#{1,6}|>|[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?|[*_`~]+)*/u.exec(
    text.slice(start, end),
  )![0].length
  return start + marks < end ? { start: start + marks, end } : null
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
