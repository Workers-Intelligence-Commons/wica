// While others change a text, whatever the person has under the pointer, or writes in, stays where
// it is on their screen: what changes above it scrolls away, and where nothing can scroll, a space
// takes its place until the pointer leaves.

import { placeAfter } from '@workers-intelligence-commons/wica-client/merge'
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react'

/** Finds again, in the sheet drawn anew, what must not move. */
type Held = { readonly find: (sheet: HTMLElement) => Element | null; readonly top: number }

const pieceAt = (sheet: HTMLElement, at: number) =>
  sheet.querySelector<HTMLElement>(`[data-at="${at}"]`)
const said = (it: Element) => (it.closest('li') ?? it).textContent

export function useHeld(
  view: RefObject<HTMLDivElement | null>,
  /** Changes with what is drawn. */
  drawn: unknown,
): (from: string, to: string) => void {
  const pointer = useRef<readonly [number, number] | null>(null)
  const held = useRef<Held | null>(null)
  const spaced = useRef<HTMLElement | null>(null)

  const release = () => {
    spaced.current?.style.removeProperty('margin-top')
    spaced.current = null
    view.current?.style.removeProperty('padding-bottom')
  }
  useEffect(() => {
    const element = view.current
    if (element === null) return
    const at = (event: PointerEvent) => void (pointer.current = [event.clientX, event.clientY])
    const left = () => {
      pointer.current = null
      release()
    }
    element.addEventListener('pointermove', at)
    element.addEventListener('pointerdown', at)
    element.addEventListener('pointerleave', left)
    return () => {
      element.removeEventListener('pointermove', at)
      element.removeEventListener('pointerdown', at)
      element.removeEventListener('pointerleave', left)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [view])

  useLayoutEffect(() => {
    const { current: element } = view
    const { current: hold } = held
    held.current = null
    if (element === null || hold === null) return
    release()
    const piece = hold.find(element)
    if (!(piece instanceof HTMLElement)) return
    const off = () => piece.getBoundingClientRect().top - hold.top
    element.scrollTop += off()
    const short = Math.round(off())
    if (short < 0) {
      // The space goes above what holds it in the sheet, not inside a line of it.
      const row = piece.closest<HTMLElement>('[data-at], .wica-writing') ?? piece
      row.style.marginTop = `${-short}px`
      spaced.current = row
    } else if (short > 0) {
      const padding = Number.parseFloat(getComputedStyle(element).paddingBottom)
      const end = element.lastElementChild?.getBoundingClientRect().bottom ?? 0
      // Under a short text, the empty part of the view fills before anything scrolls.
      const empty = Math.max(0, element.getBoundingClientRect().bottom - padding - end)
      element.style.paddingBottom = `${padding + empty + short}px`
      element.scrollTop += short
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [drawn])

  /** Before the text goes from `from` to `to` by another's hand: notes what must not move. */
  return useCallback(
    (from, to) => {
      const element = view.current
      if (element === null || held.current !== null) return
      const under = pointer.current === null ? null : document.elementFromPoint(...pointer.current)
      const top = element.getBoundingClientRect().top
      const aimed =
        (under !== null && under !== element && element.contains(under) ? under : null) ??
        element.querySelector('.wica-writing') ??
        [...element.querySelectorAll('[data-at]')].find(
          (it) => it.getBoundingClientRect().bottom > top,
        )
      if (aimed === undefined) return
      const piece = aimed.closest<HTMLElement>('[data-at]')
      // What is no piece of the text, such as a button under it, is the same one afterwards.
      if (piece === null) {
        held.current = { find: () => aimed, top: aimed.getBoundingClientRect().top }
        return
      }
      const at = placeAfter(from, to, Number(piece.dataset['at']), 'after')
      // Inside a piece, a box or a link is found again by its words.
      const part = aimed.closest('.wica-tick, a, button')
      const words = part === null || !piece.contains(part) ? null : said(part)
      const find = (sheet: HTMLElement) => {
        const now = pieceAt(sheet, at)
        if (part === null || words === null || now === null) return now
        const same = [...now.querySelectorAll('.wica-tick, a, button')]
        return same.find((it) => said(it) === words) ?? now
      }
      held.current = { find, top: (words === null ? piece : part!).getBoundingClientRect().top }
    },
    [view],
  )
}
