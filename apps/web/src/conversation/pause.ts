// What the crab of a paused Wicamarade does during its break (ADR 0057): one silly activity, drawn
// at random when the break begins, the same until it ends, through a reload of the page too.

import { PAUSES, type Pause } from '@workers-intelligence-commons/wica-crab'
import { useEffect, useState } from 'react'
import { keepPause, pauseOf as keptPause } from './kept.ts'
import { pauseOf } from './shore-words.ts'

const isPause = (value: string | null): value is Pause =>
  (PAUSES as readonly (string | null)[]).includes(value)

/** The activity of the break of conversation `id`, drawn when `paused` turns on. */
export function usePauseActivity(id: string, paused: boolean): Pause {
  const [activity, setActivity] = useState<Pause>(() => {
    const kept = keptPause(id)
    if (isPause(kept)) return kept
    const drawn = pauseOf(Math.random())
    if (paused) keepPause(id, drawn)
    return drawn
  })
  useEffect(() => {
    if (!paused) {
      keepPause(id, null)
      return
    }
    const kept = keptPause(id)
    if (isPause(kept)) setActivity(kept)
    else {
      const drawn = pauseOf(Math.random())
      keepPause(id, drawn)
      setActivity(drawn)
    }
  }, [id, paused])
  return activity
}
