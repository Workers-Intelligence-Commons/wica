// What a person aims at stays where it is. Someone who takes a while between aiming and pressing
// would otherwise press what slid under the pointer, or nothing.

import { useEffect, useState } from 'react'

/** How long something keeps its place before it counts as settled. */
const STILL_MS = 300

/**
 * Whether `box` has found its place on the screen, once `waits` is over: a button shown only then
 * never leaves from under a press. Once settled, it stays so.
 */
export function useStill(box: { readonly current: unknown }, waits: boolean): boolean {
  const [still, setStill] = useState(false)
  useEffect(() => {
    if (still || waits) return
    let last = ''
    let since = performance.now()
    let frame = requestAnimationFrame(function look(now) {
      const {
        x = 0,
        y = 0,
        width = 0,
      } = (box.current as Element | null)?.getBoundingClientRect() ?? {}
      const place = `${Math.round(x)} ${Math.round(y)} ${Math.round(width)}`
      if (place !== last) since = now
      last = place
      if (now - since >= STILL_MS) setStill(true)
      else frame = requestAnimationFrame(look)
    })
    return () => cancelAnimationFrame(frame)
  }, [box, still, waits])
  return still
}
