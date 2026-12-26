// What a room holds of its shelf (ADR 0073): what is on it, what is open, and how anything in the
// room opens a thing. Wica is told what is open, so that "shorten the second paragraph" means the
// text the person has in front of them.

import { useShelf, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { PassageRef } from '@workers-intelligence-commons/wica-client/passage'
import type { Pointed, ShelfPlace } from './place.ts'

/** The view of the dock that shows the shelf. */
export const SHELF_VIEW = 'shelf'

export function useShelfOf(
  room: string | undefined,
  dock: { readonly changes: boolean; readonly shown: boolean; readonly onShow: () => void },
): ShelfPlace | null {
  const client = useWicaClient()
  const shelf = useShelf(room ?? null)
  const [thing, setThing] = useState<string | null>(null)
  const [pointed, setPointed] = useState<Pointed | null>(null)
  const [unfolded, unfold] = useState<ReadonlySet<string>>(new Set())
  const { changes, shown } = dock
  const open = shown ? thing : null
  const onShow = useRef(dock.onShow)
  onShow.current = dock.onShow
  const show = useCallback((next: string | null) => {
    setThing(next)
    setPointed(null)
    if (next !== null) onShow.current()
  }, [])
  const point = useCallback(
    (passage: PassageRef) => {
      show(passage.thing)
      setPointed({ passage })
    },
    [show],
  )
  const unpoint = useCallback(() => setPointed(null), [])
  // Closing the view closes what was open in it.
  useEffect(() => {
    if (!shown) setThing(null)
  }, [shown])
  useEffect(() => {
    if (room === undefined || open === null) return
    const tell = () => void client.openOnShelf(room, open)
    tell()
    // Of two windows, the one the person comes back to says what is open.
    addEventListener('focus', tell)
    return () => {
      removeEventListener('focus', tell)
      void client.openOnShelf(room, null)
    }
  }, [client, room, open])
  return useMemo(
    () =>
      room === undefined
        ? null
        : { ...shelf, room, changes, open, show, point, pointed, unpoint, unfolded, unfold },
    [shelf, room, changes, open, show, point, pointed, unpoint, unfolded],
  )
}
