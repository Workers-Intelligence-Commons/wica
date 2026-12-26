// What the person has seen (seen.ts), for the rooms and the stories: one for the page, which follows
// the person's index and saves with the client.

import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { useSeenRows, useWicaClient } from '@workers-intelligence-commons/wica-react'
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { isHere, onSign } from '../ui/person-here.ts'
import { READY_MS } from '../ui/replaced.ts'
import { createSeen, type Seen } from './seen.ts'

/** `null` until Wica said what the person has seen, before which nothing is new and nothing is. */
export const SeenContext = createContext<Seen | null>(null)
export const useSeen = () => useContext(SeenContext)

const save =
  (client: WicaClient): Parameters<typeof createSeen>[0]['save'] =>
  async (marks) => {
    const saved = await client.markSeen(marks)
    // Only what Wica cannot read is not worth sending again.
    return saved.ok ? saved : { ok: false, retry: saved.failure._tag !== 'InvalidRequest' }
  }

/** Makes what the person has seen for this page. Call it once. */
export function useAccountSeen(): Seen | null {
  const client = useWicaClient()
  const { person, rows, isLoading } = useSeenRows()
  const [made, setMade] = useState<Seen | null>(null)
  const [ready, setReady] = useState<Seen | null>(null)
  useEffect(() => {
    if (person === null) return
    const storage = typeof localStorage === 'undefined' ? undefined : localStorage
    const seen = createSeen({ person, save: save(client), storage })
    setMade(seen)
    window.addEventListener('online', seen.flush)
    // A page put away may not come back: what it holds goes now.
    document.addEventListener('visibilitychange', seen.flush)
    return () => {
      window.removeEventListener('online', seen.flush)
      document.removeEventListener('visibilitychange', seen.flush)
      seen.stop()
      setMade(null)
      setReady(null)
    }
  }, [client, person])
  useEffect(() => {
    if (made === null || isLoading) return
    made.follow(rows)
    setReady(made)
  }, [made, rows, isLoading])
  return ready
}

const never = () => () => {}

/** What was seen of `journal`, followed as it is seen here or on another device. */
export function useSeenOf(journal: string) {
  const seen = useSeen()
  const read = useCallback(() => seen?.of(journal) ?? null, [seen, journal])
  return useSyncExternalStore(seen?.subscribe ?? never, read, read)
}

/**
 * How long something stays in front of the person before it counts as seen: a little less than what
 * has just come takes no press, so that the one who goes on with a press has seen it.
 */
const SEEN_MS = READY_MS - 100

/**
 * Calls `see` once `what` stayed in sight for that long, `active` meanwhile, with the person in
 * front of the page. What came while they gave no sign counts at their next one: someone who read
 * without moving has seen it, and a page nobody looks at counts nothing.
 */
export function useInSight(active: boolean, what: string | number, see: () => void) {
  const latest = useRef(see)
  latest.current = see
  useEffect(() => {
    if (!active) return
    let timer: ReturnType<typeof setTimeout> | undefined
    /** It stayed long enough, and waits for a sign of the person. */
    let stayed = false
    const count = () => {
      if (!stayed || !isHere()) return
      stayed = false
      latest.current()
    }
    const look = () => {
      clearTimeout(timer)
      stayed = false
      if (document.hidden) return
      timer = setTimeout(() => {
        stayed = true
        count()
      }, SEEN_MS)
    }
    look()
    const forget = onSign(count)
    document.addEventListener('visibilitychange', look)
    return () => {
      clearTimeout(timer)
      forget()
      document.removeEventListener('visibilitychange', look)
    }
  }, [active, what])
}
