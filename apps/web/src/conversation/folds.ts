// What the person opened, closed or is reading in a conversation, by key: it stays as they left it,
// whatever the work does next. What nobody opened or read folds as the work's own rules say
// (`opensByItself`). What they open comes into view, and so does the line of what they close.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { awayFromEnd, reveal } from './in-sight.ts'

/** A turn whose work goes on, and the steps of it that are open only because they are written. */
export type Pinnable = { readonly turn: string; readonly writing: readonly string[] }

export type Folds = {
  /** Whether `key` is open: as the person left it, else as `byItself` says. */
  readonly isOpen: (key: string, byItself: boolean) => boolean
  /** The person opened or closed `key`; opening a step of `turn` keeps `turn` open around it. */
  readonly toggle: (key: string, open: boolean, line: HTMLElement, turn?: string) => void
  /** Opens `key` for the person, who came for something in it. */
  readonly show: (key: string) => void
}

/** The keys of `byHand` that `keys` add as open, or `byHand` itself when it holds them all. */
export function withOpen(
  byHand: ReadonlyMap<string, boolean>,
  keys: readonly string[],
): ReadonlyMap<string, boolean> {
  const fresh = keys.filter((key) => !byHand.has(key))
  return fresh.length === 0 ? byHand : new Map([...byHand, ...fresh.map((k) => [k, true] as const)])
}

/** The list of messages inside `box`. */
const listIn = (box: unknown): HTMLElement | null =>
  box instanceof Element ? box.querySelector<HTMLElement>('.wic-messages') : null

/**
 * The folds of the conversation in `box`. A person who scrolled away from its end while work goes
 * on is reading: the work in view, and the thought being written in it, stay open once it ends.
 */
export function useFolds(box: { readonly current: unknown }, running: readonly Pinnable[]): Folds {
  const [byHand, setByHand] = useState<ReadonlyMap<string, boolean>>(new Map())
  const touched = useRef<{ readonly box: HTMLElement | null; readonly open: boolean } | null>(null)
  useLayoutEffect(() => {
    if (touched.current !== null) reveal(touched.current.box, touched.current.open)
    touched.current = null
  }, [byHand])
  const going = useRef(running)
  going.current = running
  const wanted = running.length > 0
  useEffect(() => {
    const list = listIn(box.current)
    if (!wanted || list === null) return
    const reading = () => {
      if (!awayFromEnd(list)) return
      const view = list.getBoundingClientRect()
      const keys = [...list.querySelectorAll<HTMLElement>('[data-turn]')].flatMap((turn) => {
        const found = going.current.find((p) => p.turn === turn.dataset['turn'])
        const work = turn.querySelector('.wic-work')?.getBoundingClientRect()
        const seen = work !== undefined && work.bottom > view.top && work.top < view.bottom
        return found !== undefined && seen ? [found.turn, ...found.writing] : []
      })
      if (keys.length > 0) setByHand((before) => withOpen(before, keys))
    }
    list.addEventListener('scroll', reading, { passive: true })
    return () => list.removeEventListener('scroll', reading)
  }, [box, wanted])
  const show = useCallback(
    (key: string) => setByHand((before) => new Map(before).set(key, true)),
    [],
  )
  return {
    show,
    isOpen: (key, byItself) => byHand.get(key) ?? byItself,
    toggle: (key, open, line, turn) => {
      touched.current = { box: line.closest('.wic-step, .wic-work'), open }
      setByHand((before) => withOpen(new Map(before).set(key, open), open && turn ? [turn] : []))
    },
  }
}
