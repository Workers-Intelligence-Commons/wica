// A small sheet that opens from the button that names it, such as the person's menu or the cost
// of each day: a click or Enter opens it and moves the focus into it, and Escape or a click
// elsewhere closes it, Escape giving the focus back to the button. The sheet is placed on the
// screen itself, from its button's place, so that a box that scrolls or clips around the button,
// such as the rail, never cuts it, and it stays inside the window.

import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { classes, WebView } from './web.ts'

/** Where the sheet opens from its button. */
export type PopoverSide = 'right' | 'above' | 'below' | 'below-end'

type Box = {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

/** The space kept between the sheet and its button, and between the sheet and the window's edge. */
const GAP = 8

/**
 * Where the sheet goes on the screen: on `side` of its button, moved back inside the window when
 * it would leave it.
 */
export function placeOf(
  side: PopoverSide,
  button: Box,
  sheet: { readonly width: number; readonly height: number },
  window: { readonly width: number; readonly height: number },
): { readonly left: number; readonly top: number } {
  const wanted =
    side === 'right'
      ? { left: button.left + button.width + GAP, top: button.top + button.height - sheet.height }
      : side === 'above'
        ? { left: button.left, top: button.top - GAP - sheet.height }
        : side === 'below'
          ? { left: button.left, top: button.top + button.height + GAP }
          : {
              left: button.left + button.width - sheet.width,
              top: button.top + button.height + GAP,
            }
  const inside = (at: number, size: number, room: number) =>
    Math.max(GAP, Math.min(at, room - size - GAP))
  return {
    left: inside(wanted.left, sheet.width, window.width),
    top: inside(wanted.top, sheet.height, window.height),
  }
}

const FOCUSABLE =
  'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"]), [role="button"], [role="link"]'

export function Popover(props: {
  /** The button, given whether the sheet is open and the way to toggle it. */
  readonly trigger: (open: boolean, toggle: () => void) => ReactNode
  readonly label: string
  readonly side?: PopoverSide
  readonly children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<unknown>(null)
  const sheet = useRef<unknown>(null)
  const side = props.side ?? 'right'
  /** Closes the sheet; `back` gives the focus back to the button, as Escape does. */
  const close = (back: boolean) => {
    setOpen(false)
    if (!back) return
    const anchor = box.current as HTMLElement | null
    anchor?.querySelector<HTMLElement>(FOCUSABLE)?.focus()
  }
  const closeRef = useRef(close)
  closeRef.current = close
  useLayoutEffect(() => {
    if (!open) return
    const anchor = box.current as HTMLElement | null
    const element = sheet.current as HTMLElement | null
    if (!anchor || !element) return
    const place = () => {
      const button =
        anchor.firstElementChild?.getBoundingClientRect() ?? anchor.getBoundingClientRect()
      const at = placeOf(
        side,
        button,
        { width: element.offsetWidth, height: element.offsetHeight },
        { width: innerWidth, height: innerHeight },
      )
      element.style.left = `${at.left}px`
      element.style.top = `${at.top}px`
    }
    place()
    // Opening moves the focus to the first thing the sheet holds.
    element.querySelector<HTMLElement>(FOCUSABLE)?.focus()
    addEventListener('resize', place)
    return () => removeEventListener('resize', place)
  }, [open, side])
  useEffect(() => {
    if (!open) return
    const element = box.current as HTMLElement | null
    const outside = (event: PointerEvent) => {
      if (element && !element.contains(event.target as Node)) closeRef.current(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') closeRef.current(true)
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', escape)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', escape)
    }
  }, [open])
  return (
    <View ref={box as never} style={classes('wica-pop-anchor')}>
      {props.trigger(open, () => setOpen(!open))}
      {open ? (
        <WebView
          ref={sheet as never}
          role="dialog"
          aria-label={props.label}
          style={classes(`wica-pop wica-pop-${side}`)}
        >
          {props.children(() => close(false))}
        </WebView>
      ) : null}
    </View>
  )
}
