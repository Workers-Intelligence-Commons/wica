// While others change a text, the piece the person has under the pointer, or writes in, stays where
// it is on their screen: what changes above it scrolls away, and where nothing can scroll, a space
// takes its place until the pointer leaves.

import { placeAfter } from '@workers-intelligence-commons/wica-client/merge'
import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef } from 'react'

const PIECES = '[data-at], .wica-writing'
/** The piece the person writes in, which has no place of its own to be found by. */
const WRITING = 'writing'

type Held = { readonly at: number | typeof WRITING; readonly top: number }

const isWriting = (piece: Element) => piece.classList.contains('wica-writing')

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
    const piece = element.querySelector<HTMLElement>(
      hold.at === WRITING ? '.wica-writing' : `[data-at="${hold.at}"]`,
    )
    if (piece === null) return
    const off = () => piece.getBoundingClientRect().top - hold.top
    element.scrollTop += off()
    const short = Math.round(off())
    if (short < 0) {
      piece.style.marginTop = `${-short}px`
      spaced.current = piece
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
      if (element === null) return
      const known = held.current
      if (known !== null) {
        if (known.at !== WRITING) held.current = { ...known, at: moved(from, to, known.at) }
        return
      }
      const under =
        pointer.current === null
          ? null
          : (document.elementFromPoint(...pointer.current)?.closest(PIECES) ?? null)
      const top = element.getBoundingClientRect().top
      const piece =
        (under !== null && element.contains(under) ? under : null) ??
        element.querySelector('.wica-writing') ??
        [...element.querySelectorAll(PIECES)].find((it) => it.getBoundingClientRect().bottom > top)
      if (piece === undefined) return
      held.current = {
        at: isWriting(piece)
          ? WRITING
          : moved(from, to, Number((piece as HTMLElement).dataset['at'])),
        top: piece.getBoundingClientRect().top,
      }
    },
    [view],
  )
}

const moved = (from: string, to: string, at: number) => placeAfter(from, to, at, 'after')
