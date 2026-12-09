// "What is this?" (the wica-interface skill, "The house crab"): the person asks, with the question
// button of the rail or the `?` key, and then clicks, taps or presses Enter on any part of the
// screen. Instead of acting, that part is explained: the house crab stands beside it holding the
// explanation up on its card. Escape, the Done button or the question button again stops asking.

import { Button } from '@workers-intelligence-commons/components'
import { createContext, type ReactNode, useContext, useEffect, useState } from 'react'
import { HouseCrab } from '../rooms/HouseCrab.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { EXPLANATIONS, explanationOf } from './explanations.ts'

type Asking = { readonly on: boolean; readonly toggle: (from?: Element | null) => void }

const AskingContext = createContext<Asking>({ on: false, toggle: () => {} })

/** Whether the person is asking what things are, and the way to start or stop. */
export const useAsking = () => useContext(AskingContext)

/** The crab's height beside a part, from a tablet up, and on a phone. */
const SIZE = 340
const PHONE_SIZE = 280
/** The crab's width for its height, from its drawing's frame. */
const WIDTH_PER_HEIGHT = 132 / 216
/** Under this width, the screen is a phone's. */
const PHONE = 768
/** Room under the crab for the Done button. */
const BUTTON = 56

type Box = {
  readonly left: number
  readonly top: number
  readonly width: number
  readonly height: number
}

const clamp = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(value, Math.max(low, high)))

/**
 * Where the crab stands beside `target`, its box being `size`: to its right when it fits, to its
 * left otherwise, else under or over it; always inside the window, with a margin.
 */
export function placeBeside(
  target: Box,
  size: { readonly width: number; readonly height: number },
  view: { readonly width: number; readonly height: number },
  gap = 12,
): { readonly left: number; readonly top: number } {
  // On a phone the crab stands at the bottom, or at the top for a part in the bottom half, so
  // that it never hides the middle of the screen.
  if (view.width < PHONE) {
    const left = clamp((view.width - size.width) / 2, gap, view.width - size.width - gap)
    const low = target.top + target.height / 2 > view.height / 2
    return { left, top: low ? gap : Math.max(gap, view.height - size.height - gap) }
  }
  const middle = target.top + target.height / 2 - size.height / 2
  const top = clamp(middle, gap, view.height - size.height - gap)
  if (target.left + target.width + gap + size.width + gap <= view.width)
    return { left: target.left + target.width + gap, top }
  if (target.left - gap - size.width >= gap) return { left: target.left - gap - size.width, top }
  const left = clamp(
    target.left + target.width / 2 - size.width / 2,
    gap,
    view.width - size.width - gap,
  )
  const below = target.top + target.height + gap
  if (below + size.height + gap <= view.height) return { left, top: below }
  return { left, top: clamp(target.top - gap - size.height, gap, view.height - size.height - gap) }
}

const editable = (target: EventTarget | null) => {
  const element = target as HTMLElement | null
  return (
    element !== null &&
    (element.isContentEditable ||
      element.tagName === 'INPUT' ||
      element.tagName === 'TEXTAREA' ||
      element.tagName === 'SELECT')
  )
}

/** The part a click or a key names: the nearest element around it that has an explanation. */
const partOf = (target: EventTarget | null): HTMLElement | null =>
  (target as Element | null)?.closest?.<HTMLElement>('[data-explain]') ?? null

/** What the crab explains, and beside which element. */
type Shown = { readonly text: string; readonly element: Element | null }

export function ExplainProvider(props: { readonly children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null)
  const on = shown !== null
  const asking: Asking = {
    on,
    toggle: (from) =>
      setShown((current) =>
        current === null ? { text: EXPLANATIONS.asking, element: from ?? null } : null,
      ),
  }
  // The `?` key starts or stops asking, unless the person is typing.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== '?' || editable(event.target) || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const button = document.querySelector('[data-explain-toggle]')
      setShown((current) =>
        current === null ? { text: EXPLANATIONS.asking, element: button } : null,
      )
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  // While the person asks, a click, a tap or Enter on a part explains it instead of acting.
  useEffect(() => {
    if (!on) return
    const root = document.documentElement
    root.classList.add('wica-asking')
    const own = (target: EventTarget | null) =>
      (target as Element | null)?.closest?.('[data-explainer], [data-explain-toggle]') != null
    const explain = (target: EventTarget | null) => {
      const part = partOf(target)
      const text = explanationOf(part?.dataset['explain'])
      if (part && text) setShown({ text, element: part })
    }
    const block = (event: Event) => {
      if (own(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type === 'click') explain(event.target)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setShown(null)
        return
      }
      if ((event.key !== 'Enter' && event.key !== ' ') || own(event.target)) return
      if (partOf(event.target) === null) return
      event.preventDefault()
      event.stopPropagation()
      explain(event.target)
    }
    const kinds = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'touchstart', 'click']
    for (const kind of kinds) document.addEventListener(kind, block, true)
    document.addEventListener('keydown', key, true)
    return () => {
      root.classList.remove('wica-asking')
      for (const kind of kinds) document.removeEventListener(kind, block, true)
      document.removeEventListener('keydown', key, true)
    }
  }, [on])
  return (
    <AskingContext.Provider value={asking}>
      {props.children}
      {shown === null ? null : <Explainer shown={shown} onDone={() => setShown(null)} />}
    </AskingContext.Provider>
  )
}

/** The house crab beside the part explained, holding its explanation, and the way to stop. */
function Explainer(props: { readonly shown: Shown; readonly onDone: () => void }) {
  const { shown } = props
  const [view, setView] = useState(() => ({ width: innerWidth, height: innerHeight }))
  const [, setMoved] = useState(0)
  // The crab follows its part when the window changes size or the page scrolls.
  useEffect(() => {
    const resize = () => setView({ width: innerWidth, height: innerHeight })
    const scroll = () => setMoved((n) => n + 1)
    addEventListener('resize', resize)
    addEventListener('scroll', scroll, true)
    return () => {
      removeEventListener('resize', resize)
      removeEventListener('scroll', scroll, true)
    }
  }, [])
  const size = view.width < PHONE ? PHONE_SIZE : SIZE
  const box = { width: Math.round(size * WIDTH_PER_HEIGHT), height: size + BUTTON }
  const rect = shown.element?.getBoundingClientRect()
  const target = rect
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : { left: view.width - box.width - 24, top: view.height - box.height - 24, width: 0, height: 0 }
  const place = placeBeside(target, box, view)
  return (
    <WebView
      dataSet={{ explainer: '' }}
      style={[classes('wica-explainer'), { left: place.left, top: place.top, width: box.width }]}
    >
      <HouseCrab size={size} look="wica-explainer-crab">
        <WebView role="status" style={classes('wica-explainer-card')}>
          <WebText style={classes('wica-house-text')}>{shown.text}</WebText>
        </WebView>
      </HouseCrab>
      <WebView style={classes('wica-explainer-done')}>
        <Button variant="quiet" onClick={props.onDone}>
          Done
        </Button>
      </WebView>
    </WebView>
  )
}
