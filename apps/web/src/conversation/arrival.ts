// The message a person comes to a room for, from a notification or from the search: the room brings
// it into view once, marks it, and then forgets it, so that a reload shows its end again.

import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import { rangesOf } from '../rooms/ranges.ts'
import type { Folds } from './folds.ts'
import { reveal } from './in-sight.ts'
import type { Turn } from './turns.ts'

type Arrival = {
  /** The item of the journal that holds the message. */
  readonly item: string
  /** The journal, when it is an earlier conversation of the room. */
  readonly journal: string | null
  /** The words the person looked for, which the message shows. */
  readonly words: readonly string[]
}

let arrival: Arrival | null = null
const listeners = new Set<() => void>()
const tell = () => {
  for (const listener of listeners) listener()
}

/** The address of a message of the room at `path`. */
export const messageAt = (path: string, { item, journal }: Omit<Arrival, 'words'>) =>
  `${path}${path.includes('?') ? '&' : '?'}${new URLSearchParams({ at: item, ...(journal === null ? {} : { in: journal }) })}`

/** Takes the message out of `path`, keeps it for the room, and answers the path without it. */
export function arriveAt(path: string, words: readonly string[] = []): string {
  const [bare = '/', search = ''] = path.split('?')
  const query = new URLSearchParams(search)
  const item = query.get('at')
  arrival = item === null ? null : { item, journal: query.get('in'), words }
  tell()
  query.delete('at')
  query.delete('in')
  return query.size === 0 ? bare : `${bare}?${query}`
}

const arrived = () => {
  arrival = null
  tell()
}

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}
const read = () => arrival

/** What the person came to see; `null` when they came for nothing in particular. */
export const useArrival = () => useSyncExternalStore(subscribe, read, read)

/** The name of the browser's highlight over the words the person came for. */
const CAME = 'wica-came'
type Highlights = { set(name: string, value: unknown): void; delete(name: string): void }
const highlights = () => (CSS as unknown as { readonly highlights?: Highlights }).highlights

/** Marks the message the person came for, until the returned function is called. */
function mark(element: HTMLElement, words: readonly string[]): () => void {
  element.dataset['came'] = ''
  const ranges = words.flatMap((word) => rangesOf(element, word))
  if (ranges.length > 0) highlights()?.set(CAME, new Highlight(...ranges))
  return () => {
    delete element.dataset['came']
    highlights()?.delete(CAME)
  }
}

/**
 * Brings the message the person came for into view, in the conversation drawn in `box`. `journals`
 * says whether that conversation is the one named, `null` when none is. `keysOf` gives the keys it may
 * be drawn under. While `settled` is false the message may still come, so it is waited for.
 */
export function useCame(
  box: { readonly current: unknown },
  options: {
    readonly here: (journal: string | null) => boolean
    readonly settled: boolean
    readonly turns: readonly Turn[]
    readonly folds: Folds
    readonly keysOf?: (item: string) => readonly string[]
  },
) {
  const { here, settled, turns, folds, keysOf = (item) => [item] } = options
  const came = useArrival()
  const wanted = came !== null && here(came.journal) ? came : null
  const keys = wanted === null ? [] : keysOf(wanted.item)
  const named = keys.join('\n')
  /** The turn whose work hides it. */
  const hidden = turns.find((turn) => turn.steps.some((step) => keys.includes(step.key)))?.key
  const { show } = folds
  useEffect(() => {
    if (hidden !== undefined) show(hidden)
  }, [hidden, show])
  const [shown, setShown] = useState<{ readonly key: string; readonly words: readonly string[] }>()
  const find = useRef((of: string) =>
    box.current instanceof Element
      ? box.current.querySelector<HTMLElement>(`[data-entry="${CSS.escape(of)}"]`)
      : null,
  )
  useEffect(() => {
    if (wanted === null) return
    const key = named.split('\n').find((it) => find.current(it) !== null)
    if (key === undefined) {
      // What is not drawn by itself, such as a call that ended, leaves the person at the end.
      if (settled && hidden === undefined) arrived()
      return
    }
    setShown({ key, words: wanted.words })
    arrived()
    // `folds` is another one once the work that hid it is open.
  }, [wanted, named, hidden, settled, turns, folds])
  useLayoutEffect(() => {
    const element = shown && find.current(shown.key)
    if (!element) return
    reveal(element)
    const unmark = mark(element, shown.words)
    // After what the search does as it closes, which gives the focus back to its button.
    const frame = requestAnimationFrame(() => {
      element.tabIndex = -1
      element.focus({ preventScroll: true })
      reveal(element)
    })
    return () => {
      cancelAnimationFrame(frame)
      unmark()
    }
  }, [shown])
}
