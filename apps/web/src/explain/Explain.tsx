// "What is this?" (the wica-interface skill, "The house crab"): the person asks, with the question
// button of the rail or the `?` key, and then clicks, taps or presses Enter on any part of the
// screen. Instead of acting, that part is explained: the house crab stands beside it holding the
// explanation up on its card. Escape, the Done button or the question button again stops asking.

import { Button } from '@workers-intelligence-commons/components'
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'
import { say, useWords } from '../language/i18n.ts'
import { HouseCrab } from '../rooms/HouseCrab.tsx'
import { TABLET } from '../ui/layout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { explanationOf, isRegion, wordsOf } from './explanations.ts'

type Asking = { readonly on: boolean; readonly toggle: (from?: Element | null) => void }

const AskingContext = createContext<Asking>({ on: false, toggle: () => {} })

/** Whether the person is asking what things are, and the way to start or stop. */
export const useAsking = () => useContext(AskingContext)

/** The width of the card the crab holds beside a part. */
const CARD = 264
/** The height it takes until it is drawn and measured. */
const ABOUT = 250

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
 * left otherwise, else under or over it, as on a phone; always inside the window, with a margin. A
 * part that leaves no room around it, such as a whole page, has the crab at its bottom, or at its
 * top when that would hide most of it.
 */
export function placeBeside(
  target: Box,
  size: { readonly width: number; readonly height: number },
  view: { readonly width: number; readonly height: number },
  gap = 12,
): { readonly left: number; readonly top: number } {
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
  const above = target.top - gap - size.height
  if (above >= gap) return { left, top: above }
  const low = Math.max(gap, view.height - size.height - gap)
  const covered = (from: number) =>
    Math.min(from + size.height, target.top + target.height) - Math.max(from, target.top)
  const hides = covered(low) > target.height / 2 && covered(gap) < covered(low)
  return { left, top: hides ? gap : low }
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

const isDisabled = (target: EventTarget | null) =>
  (target as Element | null)?.closest?.(':disabled') != null

const BUTTON = 'button, a, [role="button"], [role="link"], [role="tab"], [role="radio"]'

/**
 * The part a click or a key names, and what it is: the nearest element around it that has an
 * explanation, or the button itself with its own words when only a whole region explains it.
 */
export function partOf(target: EventTarget | null): Shown | null {
  const at = target as Element | null
  const part = at?.closest?.<HTMLElement>('[data-explain]') ?? null
  const key = part?.dataset['explain']
  const button = at?.closest?.<HTMLElement>(BUTTON) ?? null
  if (button !== null && (part === null || (part !== button && isRegion(key)))) {
    const text = wordsOf(button.getAttribute('aria-label') ?? button.textContent ?? '')
    if (text !== null) return { text, element: button }
  }
  const text = explanationOf(key)
  return part === null || text === null ? null : { text, element: part }
}

/** The box of a part on the screen; one that only groups others has the box of the first. */
function boxOf(element: Element | null): DOMRect | undefined {
  const rect = element?.getBoundingClientRect()
  return rect && rect.width === 0 && element?.firstElementChild
    ? boxOf(element.firstElementChild)
    : rect
}

/** What the crab explains, and beside which element. */
type Shown = { readonly text: string; readonly element: Element | null }

export function ExplainProvider(props: { readonly children: ReactNode }) {
  const [shown, setShown] = useState<Shown | null>(null)
  const on = shown !== null
  const asking: Asking = {
    on,
    toggle: (from) =>
      setShown((current) =>
        current === null ? { text: say('explain:asking'), element: from ?? null } : null,
      ),
  }
  // The `?` key starts or stops asking, unless the person is typing.
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key !== '?' || editable(event.target) || event.ctrlKey || event.metaKey) return
      event.preventDefault()
      const button = document.querySelector('[data-explain-toggle]')
      setShown((current) =>
        current === null ? { text: say('explain:asking'), element: button } : null,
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
      if (part !== null) setShown(part)
    }
    // A disabled control gets no click, but it does get the pointer, and what it is for is worth
    // asking too: the part is explained when the pointer is lifted from where it was pressed.
    let pressed: EventTarget | null = null
    const block = (event: Event) => {
      if (own(event.target)) return
      event.preventDefault()
      event.stopPropagation()
      if (event.type === 'pointerdown') pressed = event.target
      if (event.type === 'pointerup' && pressed === event.target && isDisabled(event.target))
        explain(event.target)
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
  const t = useWords()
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
  // The card is as tall as its text, so the crab is placed at the height it is drawn with.
  const drawn = useRef<unknown>(null)
  const [height, setHeight] = useState(ABOUT)
  useLayoutEffect(() => {
    const now = (drawn.current as HTMLElement | null)?.offsetHeight
    if (now) setHeight(now)
  }, [shown.text, view.width])
  // On a phone the card is as wide as the screen, so it is short and hides less of what it explains.
  const box = { width: view.width < TABLET ? view.width - 24 : CARD, height }
  const rect = boxOf(shown.element)
  const target = rect
    ? { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
    : { left: view.width - box.width - 24, top: view.height - box.height - 24, width: 0, height: 0 }
  const place = placeBeside(target, box, view)
  return (
    <WebView
      ref={drawn as never}
      dataSet={{ explainer: '' }}
      style={[classes('wica-explainer'), { left: place.left, top: place.top, width: box.width }]}
    >
      <HouseCrab look="wica-explainer-crab">
        <WebText role="status" style={classes('wica-house-text')}>
          {shown.text}
        </WebText>
        <WebView style={classes('wica-explainer-done')}>
          <Button variant="ink" onClick={props.onDone} label={t('common:done')} />
        </WebView>
      </HouseCrab>
    </WebView>
  )
}
