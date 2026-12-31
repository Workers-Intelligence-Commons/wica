// A press meant for what was on the screen never acts on what has just replaced it: the second press
// of a double click, one that comes after an answer, a key held down. The screen that puts something
// in the place of something else says so with `replaced`, and for a moment what is there takes no
// press. The page shows that moment (`data-fresh`, shell.css), so that no button seems dead. One
// guard holds this for the mouse, the finger and the keyboard, so that no button has to.

import { useLayoutEffect, useRef } from 'react'

/** How long what has just come takes no press: more than the slowest second press. */
export const READY_MS = 800
/** How long after a press that was refused the next one still belongs with it. */
const AGAIN_MS = 500
/** How long it takes no press at most, whatever is pressed meanwhile: nothing stays dead. */
const LONGEST_MS = 2000

type Fresh = {
  /** Which replacement this is, among all those of the page. */
  turn: number
  since: number
  until: number
  timer: ReturnType<typeof setTimeout> | undefined
}
const fresh = new WeakMap<Element, Fresh>()
let turns = 0

function hold(scope: Element, one: Fresh, until: number) {
  one.until = Math.min(Math.max(one.until, until), one.since + LONGEST_MS)
  clearTimeout(one.timer)
  scope.setAttribute('data-fresh', '')
  one.timer = setTimeout(
    () => scope.removeAttribute('data-fresh'),
    Math.max(0, one.until - performance.now()),
  )
}

/** Says that what `scope` holds has just replaced something else. */
export function replaced(scope: Element) {
  const one = fresh.get(scope) ?? { turn: 0, since: 0, until: 0, timer: undefined }
  one.turn = ++turns
  one.since = performance.now()
  one.until = 0
  fresh.set(scope, one)
  hold(scope, one, one.since + READY_MS)
}

/** Says it each time `view` changes, for the element `scope` finds. */
export function useReplaced(view: string, scope: () => Element | null) {
  const shown = useRef(view)
  const find = useRef(scope)
  find.current = scope
  // Before the page shows, so that no press falls between the two.
  useLayoutEffect(() => {
    if (shown.current === view) return
    shown.current = view
    const element = find.current()
    if (element !== null) replaced(element)
  }, [view])
}

/** Every scope around `target`, itself included, that something was replaced in. */
function* around(target: EventTarget | null): Generator<readonly [Element, Fresh]> {
  for (let at = target instanceof Element ? target : null; at !== null; at = at.parentElement) {
    const one = fresh.get(at)
    if (one !== undefined) yield [at, one]
  }
}

/** Where the person writes: a press there only places the cursor. */
const writes = (target: EventTarget | null) =>
  target instanceof Element &&
  target.matches('textarea, input:not([type="checkbox"], [type="radio"], [type="submit"])')

/** Whether a press on `target` comes too soon; the ones that follow it then wait for longer. */
function tooSoon(target: EventTarget | null, began = Infinity): boolean {
  const now = performance.now()
  let soon = false
  for (const [scope, one] of around(target)) {
    if (one.until <= now && one.turn <= began) continue
    soon = true
    if (one.until > now) hold(scope, one, now + AGAIN_MS)
  }
  return soon
}

function refuse(event: Event) {
  event.preventDefault()
  event.stopImmediatePropagation()
}

/** Refuses the presses that come too soon. Call it once; it answers what stops it. */
export function guardPresses(window: Window): () => void {
  /** The press under way: after which replacement it began, and whether it was refused. */
  let press = { turn: Infinity, refused: false }

  /** After which replacement the key held now went down. */
  let held = Infinity

  const down = (event: Event) => {
    if (writes(event.target)) {
      press = { turn: Infinity, refused: false }
      return
    }
    press = { turn: turns, refused: tooSoon(event.target) }
    if (press.refused) event.stopImmediatePropagation()
  }
  const key = (event: KeyboardEvent) => {
    const acts = writes(event.target)
      ? event.key === 'Enter' && !event.shiftKey
      : // no translation: the name of a key.
        ['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(event.key)
    if (!acts) return
    if (!event.repeat) held = turns
    // A key held since before the replacement stays refused until it is let go.
    press = { turn: held, refused: tooSoon(event.target, held) }
    if (press.refused) refuse(event)
  }
  const click = (event: Event) => {
    const { turn, refused } = press
    press = { turn: Infinity, refused: false }
    if (writes(event.target)) return
    // One that began before the replacement, or on what was too new, does not end on it either.
    if (tooSoon(event.target, turn) || refused) refuse(event)
  }
  const capture = { capture: true }
  window.addEventListener('pointerdown', down, capture)
  window.addEventListener('keydown', key, capture)
  window.addEventListener('click', click, capture)
  return () => {
    window.removeEventListener('pointerdown', down, capture)
    window.removeEventListener('keydown', key, capture)
    window.removeEventListener('click', click, capture)
  }
}
