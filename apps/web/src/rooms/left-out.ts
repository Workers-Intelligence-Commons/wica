// Which places of a room its wall leaves out here: on a narrow screen the wall draws the objects that
// have the room and leaves the others out whole (Decor.tsx). It is read from the wall itself, which
// stands behind the window that decorates it, so that what the window says is what the wall does.

import type { RoomDecor } from '@workers-intelligence-commons/wica-client/api'
import { useLayoutEffect, useState } from 'react'

const NONE: ReadonlySet<number> = new Set()

/** The places, from 1, whose object the wall behind does not show. */
export function useLeftOut(decor: RoomDecor): ReadonlySet<number> {
  const [out, setOut] = useState(NONE)
  useLayoutEffect(() => {
    const wall = document.querySelector<HTMLElement>('.wica-wall > .wica-decor')
    if (wall === null) return setOut(NONE)
    const look = () => {
      const { top, height } = wall.getBoundingClientRect()
      // What does not fit wraps onto a line under the wall's, which the wall cuts.
      const cut = [...wall.querySelectorAll('.wica-decor-place')].flatMap((place, i) =>
        place.matches('.wica-decor-empty') ||
        height === 0 ||
        place.getBoundingClientRect().top < top + height / 2
          ? []
          : [i + 1],
      )
      setOut((now) =>
        cut.length === now.size && cut.every((at) => now.has(at)) ? now : new Set(cut),
      )
    }
    const sizes = new ResizeObserver(look)
    sizes.observe(wall)
    look()
    return () => sizes.disconnect()
  }, [decor])
  return out
}
