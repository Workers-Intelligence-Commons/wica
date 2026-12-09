// A small sheet that opens from the button that names it, such as the person's menu or the cost
// of each day: a click or Enter opens it, and Escape or a click elsewhere closes it.

import { type ReactNode, useEffect, useRef, useState } from 'react'
import { View } from 'react-native'
import { classes, WebView } from './web.ts'

/** Where the sheet opens from its button. */
export type PopoverSide = 'right' | 'above' | 'below' | 'below-end'

export function Popover(props: {
  /** The button, given whether the sheet is open and the way to toggle it. */
  readonly trigger: (open: boolean, toggle: () => void) => ReactNode
  readonly label: string
  readonly side?: PopoverSide
  readonly children: (close: () => void) => ReactNode
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<unknown>(null)
  useEffect(() => {
    if (!open) return
    const element = box.current as unknown as HTMLElement | null
    const outside = (event: PointerEvent) => {
      if (element && !element.contains(event.target as Node)) setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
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
          role="dialog"
          aria-label={props.label}
          style={classes(`wica-pop wica-pop-${props.side ?? 'right'}`)}
        >
          {props.children(() => setOpen(false))}
        </WebView>
      ) : null}
    </View>
  )
}
