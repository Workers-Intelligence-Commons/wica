// What stays in sight in a conversation. One rule: what just opened is brought into view, and the
// end of the conversation stays in view for a person who was there, whatever changes size around
// it, such as the dock, the tray of tools, a toast or the composer.

import { useEffect, useLayoutEffect, useRef } from 'react'

/** How close to its end a conversation counts as being at its end, as the design system's list. */
const NEAR = 40
/** The space kept around what is brought into view. */
const MARGIN = 12
/** Said by an element brought into view away from the end, which the person now reads. */
const READING = 'wica-reading'

/** The list of messages inside `box`, the conversation's element. */
const listIn = (box: unknown): HTMLElement | null =>
  box instanceof Element ? box.querySelector<HTMLElement>('.wic-messages') : null

const left = (list: Element) => list.scrollHeight - list.scrollTop - list.clientHeight

/** Whether a list is scrolled away from its end, which is where a person reads. */
export const awayFromEnd = (list: Element) => left(list) >= NEAR

/**
 * How far a list showing from `view.top` to `view.bottom` scrolls to show `box`: not at all when
 * it is in view, as little as it takes otherwise, and to its top when it is taller than the view.
 */
export function scrollToShow(
  box: { readonly top: number; readonly bottom: number },
  view: { readonly top: number; readonly bottom: number },
): number {
  const top = box.top - view.top - MARGIN
  const bottom = box.bottom - view.bottom + MARGIN
  if (top >= 0 && bottom <= 0) return 0
  return top < 0 || bottom > top ? top : bottom
}

/**
 * Brings what just opened into view, in the list of messages around it, below the line of its work
 * when that line stays over it. `read`: the person now reads it, so the end is left.
 */
export function reveal(element: unknown, read = true) {
  if (!(element instanceof HTMLElement)) return
  const list = element.closest<HTMLElement>('.wic-messages')
  if (list === null) return element.scrollIntoView({ block: 'nearest' })
  const { top, bottom } = list.getBoundingClientRect()
  const over = element.parentElement?.closest('.wic-work')?.querySelector('.wic-work-head')
  const by = scrollToShow(element.getBoundingClientRect(), {
    top: top + (over?.clientHeight ?? 0),
    bottom,
  })
  if (by !== 0) list.scrollTop += by
  if (read && left(list) >= NEAR) element.dispatchEvent(new CustomEvent(READING, { bubbles: true }))
}

/**
 * Keeps the end of the conversation in view while the person is there. They leave it by scrolling
 * up, with a wheel, a finger, a key or the scroll bar, and come back by scrolling down to it or
 * with `toEnd`, such as when they send a message. `paused` holds still, such as during an edit.
 */
export function useEndInSight(
  box: { readonly current: unknown },
  drawn: boolean,
  paused: boolean,
): { readonly toEnd: () => void } {
  const atEnd = useRef(true)
  const still = useRef(paused)
  still.current = paused
  const keep = useRef(() => {
    const list = listIn(box.current)
    if (list && atEnd.current && !still.current) list.scrollTop = list.scrollHeight
  })
  useLayoutEffect(() => keep.current())
  useEffect(() => {
    const list = listIn(box.current)
    if (list === null) return
    let last = { top: list.scrollTop, height: list.scrollHeight, room: list.clientHeight }
    const scrolled = () => {
      const now = { top: list.scrollTop, height: list.scrollHeight, room: list.clientHeight }
      const up = now.top < last.top - 2
      // A list that changed size moves by itself: only one that kept it was scrolled by hand.
      if (up && now.height === last.height && now.room === last.room) atEnd.current = false
      else if (!up && left(list) < NEAR) atEnd.current = true
      last = now
    }
    const leave = () => {
      if (list.scrollHeight > list.clientHeight) atEnd.current = false
    }
    const wheel = (event: WheelEvent) => {
      if (event.deltaY < 0) leave()
    }
    let finger = 0
    const touch = (event: TouchEvent) => {
      const at = event.touches[0]?.clientY ?? 0
      if (event.type === 'touchmove' && at > finger + 2) leave()
      finger = at
    }
    const key = (event: KeyboardEvent) => {
      if (event.target === list && ['ArrowUp', 'PageUp', 'Home'].includes(event.key)) leave()
    }
    const passive = { passive: true }
    list.addEventListener('scroll', scrolled, passive)
    list.addEventListener('wheel', wheel, passive)
    list.addEventListener('touchstart', touch, passive)
    list.addEventListener('touchmove', touch, passive)
    list.addEventListener('keydown', key)
    list.addEventListener(READING, leave)
    const watch = new ResizeObserver(() => keep.current())
    watch.observe(list)
    return () => {
      watch.disconnect()
      list.removeEventListener('scroll', scrolled)
      list.removeEventListener('wheel', wheel)
      list.removeEventListener('touchstart', touch)
      list.removeEventListener('touchmove', touch)
      list.removeEventListener('keydown', key)
      list.removeEventListener(READING, leave)
    }
  }, [box, drawn])
  return {
    toEnd: () => {
      atEnd.current = true
      keep.current()
    },
  }
}
