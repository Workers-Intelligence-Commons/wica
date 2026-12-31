// On a phone, the message field of a room is one row, the field and the microphone, for as long as
// nobody touches it (the wica-interface skill): the rest comes when the person goes to the field.
// The page changes only between two presses, so that nothing moves under a finger.

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useButtons, usePresses } from '../buttons/own.ts'
import { replaced } from '../ui/replaced.ts'
import { useLayout } from '../ui/useLayout.ts'
import { useMicrophone } from '../voice/record.ts'

/** How long after a press the field folds: a second press then lands where the first one did. */
const AFTER_PRESS_MS = 500

/** Where the focus goes from the field without leaving it, such as the list of models. */
const OPENED = '.wic-pop, [role="dialog"], dialog'

/** Whether something of the row goes on in `room`, which the person must see: a talk, an undo. */
function useGoesOn(room: string | undefined): boolean {
  const talks = useMicrophone() === 'talks'
  const presses = usePresses()
  const own = useButtons().some(({ id, conversation }) => conversation === room && presses.has(id))
  return talks || own
}

/**
 * Whether the field in `zone` is folded in one row. `room`: the room it writes to, absent where the
 * field never folds. `holds`: it has words, a file or anything else of the next message.
 */
export function useFolded(
  zone: { readonly current: unknown },
  room: string | undefined,
  holds: boolean,
): boolean {
  const may = useLayout() === 'phone' && room !== undefined
  const needs = useGoesOn(room) || holds
  const [open, setOpen] = useState(needs)
  const now = useRef({ open, needs })
  now.current = { open, needs }
  const again = useRef<(() => void) | null>(null)

  useEffect(() => {
    const element = zone.current
    if (!may || !(element instanceof HTMLElement)) return
    let pressing = false
    /** Where and when the last press was. */
    let inside = false
    let last = -Infinity
    let timer: ReturnType<typeof setTimeout> | undefined
    /** Whether the person is at the field, or it holds what they must see. */
    const opens = () => {
      if (now.current.needs) return true
      const { activeElement: at } = document
      if (at !== null && element.contains(at))
        // A press on the microphone gives it the focus and leaves the row as it is; the keyboard
        // that reaches it finds the rest around it.
        return now.current.open || at.matches('textarea, input, :focus-visible')
      // Some browsers give no focus to a button that is pressed.
      const nowhere = at === null || at === document.body
      return now.current.open && (nowhere ? inside : at.closest(OPENED) !== null)
    }
    const look = () => {
      clearTimeout(timer)
      if (pressing) return
      const wait = opens() ? 0 : Math.max(0, last + AFTER_PRESS_MS - performance.now())
      timer = setTimeout(() => {
        if (!pressing) setOpen(opens())
      }, wait)
    }
    const down = (event: Event) => {
      pressing = true
      inside = event.target instanceof Node && element.contains(event.target)
    }
    const up = () => {
      pressing = false
      last = performance.now()
      look()
    }
    again.current = look
    look()
    document.addEventListener('focusin', look)
    document.addEventListener('focusout', look)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('focusin', look)
      document.removeEventListener('focusout', look)
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      again.current = null
    }
  }, [may, zone])

  useEffect(() => again.current?.(), [needs])

  const folded = may && !open
  const before = useRef(folded)
  useLayoutEffect(() => {
    const opens = before.current && !folded
    before.current = folded
    if (!opens || !(zone.current instanceof HTMLElement)) return
    // What came where the field was takes no second press of a double one.
    const row = zone.current.querySelector('.wic-composer-actions')
    if (row !== null) replaced(row)
  }, [folded, zone])
  return folded
}
