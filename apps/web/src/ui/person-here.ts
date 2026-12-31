// Whether the person is in front of this page, from what their hand last did on it. A page left
// open says nothing: only a pointer that moved, a press, a key, a wheel, words that came, or the
// page being opened or brought back count. A scroll does not, since the page scrolls by itself.

import { writesByItself } from './write-into.ts'

/**
 * How long after a sign the person is still taken to be here. Short, because waiting costs nothing:
 * what comes later while they read without moving counts at their next sign, as long as it stayed
 * in sight.
 */
export const HERE_MS = 60_000

let last = typeof performance === 'undefined' ? 0 : performance.now()
const listeners = new Set<() => void>()

export const isHere = () => performance.now() - last < HERE_MS

/** Calls `listener` at each sign of the person; it answers what stops it. */
export function onSign(listener: () => void): () => void {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

const sign = () => {
  if (writesByItself()) return
  last = performance.now()
  for (const listener of listeners) listener()
}

/** Watches the signs of the person on the page. Call it once; it answers what stops it. */
export function watchPerson(window: Window): () => void {
  let at = { x: Number.NaN, y: Number.NaN }
  const moved = (event: PointerEvent) => {
    // What moves under a pointer at rest is no sign.
    if (event.screenX === at.x && event.screenY === at.y) return
    at = { x: event.screenX, y: event.screenY }
    sign()
  }
  const back = () => {
    if (!window.document.hidden) sign()
  }
  const stop = new AbortController()
  const options = { capture: true, passive: true, signal: stop.signal }
  for (const kind of ['pointerdown', 'click', 'keydown', 'wheel', 'touchstart', 'input'])
    window.addEventListener(kind, sign, options)
  window.addEventListener('pointermove', moved, options)
  window.document.addEventListener('visibilitychange', back, options)
  sign()
  return () => stop.abort()
}
