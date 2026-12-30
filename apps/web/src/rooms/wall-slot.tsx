// The place of a toast on the wall of a room: over the wall's top line, in the widest gap between
// what can be pressed there, so that it covers no button and moves nothing. The words of a toast
// that need more than the line run over the name for the time it shows. In a narrow room, whose top
// line is full of buttons, the stylesheet gives it a line of its own under the name instead.

import { useLayoutEffect, useRef } from 'react'
import { ToastSlot } from '../notices.tsx'
import { classes, WebView } from '../ui/web.ts'

/** What takes a stretch of a line, from its left to its right. */
export type Stretch = { readonly left: number; readonly right: number }

/** The widest stretch of `line` that none of `taken` is in; the last of two as wide. */
export function widestGap(line: Stretch, taken: readonly Stretch[]): Stretch {
  let widest: Stretch = { left: line.left, right: line.left }
  let from = line.left
  const wider = (right: number) => {
    if (right - from >= widest.right - widest.left) widest = { left: from, right }
  }
  for (const { left, right } of taken.toSorted((a, b) => a.left - b.left)) {
    wider(Math.min(left, line.right))
    from = Math.max(from, right)
  }
  wider(line.right)
  return widest
}

/** What a person can press in the top line of a wall. */
const PRESSED = '.wica-back, .wica-planned, .wica-errand, .wica-wall-actions, .wica-find'
/** The air kept between a toast and what is beside it. */
const AIR = 8

export function WallSlot() {
  const slot = useRef<unknown>(null)
  useLayoutEffect(() => {
    const element = slot.current as HTMLElement | null
    const wall = element?.closest<HTMLElement>('.wica-wall')
    if (element == null || wall == null) return
    const place = () => {
      const { left, right } = wall.getBoundingClientRect()
      const taken = [...wall.querySelectorAll(PRESSED)]
        .map((one) => one.getBoundingClientRect())
        .filter(({ width }) => width > 0)
      const gap = widestGap(
        { left: 0, right: right - left },
        taken.map((one) => ({ left: one.left - left - AIR, right: one.right - left + AIR })),
      )
      element.style.setProperty('--slot-left', `${gap.left}px`)
      element.style.setProperty('--slot-width', `${gap.right - gap.left}px`)
    }
    // What stands on the wall arrives after it, such as the calendar, and the toast itself.
    const sizes = new ResizeObserver(place)
    sizes.observe(wall)
    const changes = new MutationObserver(place)
    changes.observe(wall, { childList: true, subtree: true })
    place()
    return () => {
      sizes.disconnect()
      changes.disconnect()
    }
  }, [])
  return (
    <WebView ref={slot as never} style={classes('wica-wall-slot')}>
      <ToastSlot />
    </WebView>
  )
}
