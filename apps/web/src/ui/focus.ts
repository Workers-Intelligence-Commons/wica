// A field that takes the focus when its dialog opens. The browser's modal dialog gives the focus to
// its first button as it opens, the Close of the design system's Dialog, so the field takes it
// back: the person types at once what the dialog asks.

import { useEffect, useRef } from 'react'

/** The ref of the field, or of another element, to focus each time `open` turns true. */
export function useFocusWhenOpen<E extends HTMLElement = HTMLInputElement>(open: boolean) {
  const field = useRef<E>(null)
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => field.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])
  return field
}

/**
 * The ref of the box of a dialog that asks for words: its first field takes the focus each time
 * `open` turns true, as `useFocusWhenOpen` does for a field the dialog names itself.
 */
export function useFocusFirstField(open = true) {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() =>
      box.current?.querySelector<HTMLElement>('input:not([type="hidden"]), textarea')?.focus(),
    )
    return () => cancelAnimationFrame(frame)
  }, [open])
  return box
}

/**
 * The ref of a button that a form takes the place of while `open`: the button takes the focus back
 * once the form closes, so that the person goes on from where they were.
 */
export function useFocusBack(open: boolean) {
  const button = useRef<HTMLButtonElement>(null)
  const was = useRef(open)
  useEffect(() => {
    if (was.current && !open) button.current?.focus()
    was.current = open
  }, [open])
  return button
}
