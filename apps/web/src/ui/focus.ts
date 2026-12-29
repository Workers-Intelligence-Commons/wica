// A field that takes the focus when its dialog opens. The browser's modal dialog gives the focus to
// its first button as it opens, the Close of the design system's Dialog, so the field takes it
// back: the person types at once what the dialog asks.

import { useEffect, useRef } from 'react'

/** The ref of the field, or of another element, to focus each time `open` turns true. */
export function useFocusWhenOpen<E extends HTMLElement = HTMLInputElement>(open: boolean) {
  const field = useRef<E>(null)
  useEffect(() => {
    if (!open) return
    // At once, or what is typed before the next frame goes nowhere.
    field.current?.focus()
    const frame = requestAnimationFrame(() => field.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [open])
  return field
}

const FIELD = 'input:not([type="hidden"]), textarea'

/**
 * The ref of the box of a dialog that asks for words: its first field takes the focus each time
 * `open` turns true, as `useFocusWhenOpen` does for a field the dialog names itself. Someone
 * already in one of its fields stays there, or their words would go into the first one.
 */
export function useFocusFirstField(open = true) {
  const box = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!open) return
    const frame = requestAnimationFrame(() => {
      if (document.activeElement?.matches(FIELD) && box.current?.contains(document.activeElement))
        return
      box.current?.querySelector<HTMLElement>(FIELD)?.focus()
    })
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
