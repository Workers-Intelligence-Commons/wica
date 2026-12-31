// Where the focus goes when what held it leaves the page: an answered request, a removed row, a
// closed window. The browser drops it on the page itself, so the next Tab starts from the top and a
// screen reader loses its place. One guard for the whole page puts it on what comes next, so that
// no screen has to remember to; a screen that moves the focus itself goes first.

import { pathOf } from '../navigation.ts'

const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])'

const usable = (element: Element | null): element is HTMLElement =>
  element instanceof HTMLElement &&
  element.isConnected &&
  !element.matches(':disabled, [aria-disabled="true"]') &&
  // A window that closes stays drawn while it leaves.
  element.closest('[inert], dialog:not([open])') === null &&
  element.checkVisibility({ visibilityProperty: true })

let byItself = false
/** Whether the focus that arrives now was put there by the page, and not by the person. */
export const movesByItself = () => byItself

/** Something left the page from this place: after `previous` in `parent`. */
type Place = { readonly parent: Element; readonly previous: Element | null }

/** The things that can take the focus in `box`, in reading order. */
const inside = (box: ParentNode) => [...box.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(usable)

const follows = (a: Node, b: Node) =>
  (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

/** A field opens the keyboard of a touch screen, which nobody asked for. */
const touch = () => matchMedia('(pointer: coarse)').matches
const opensKeyboard = (element: Element) =>
  element.matches('textarea, input:not([type="checkbox"]):not([type="radio"])')

/** The title of the page, which can take the focus without being a stop of the keyboard. */
function title(): HTMLElement | null {
  const found =
    // no translation: the selector of a title.
    document.querySelector<HTMLElement>('main h1') ??
    document.querySelector<HTMLElement>('h1') ??
    document.querySelector<HTMLElement>('main')
  if (found && !found.hasAttribute('tabindex')) found.tabIndex = -1
  return found
}

/**
 * What takes the focus after something left `place`: in a conversation, the field the person goes on
 * in; in the hall, what waits next; elsewhere, what took its place or comes after it.
 */
function nextOf(place: Place | null): HTMLElement | null {
  if (place === null || !place.parent.isConnected) return title()
  // A menu that closed gives way to the button that opened it.
  if (place.parent.matches('.wic-pop-anchor')) {
    const button = place.parent.querySelector(FOCUSABLE)
    if (usable(button)) return button
  }
  const conversation = place.parent.closest('.wica-room-body')?.querySelector('.wic-messages')
  const field = document.querySelector('.wica-room-body .wic-composer-field')
  if (conversation?.contains(place.parent) && usable(field)) return touch() ? title() : field
  const hall = place.parent.closest('.wica-hall')
  const waits = hall?.querySelector('.wica-focal')
  const candidates = waits
    ? inside(waits)
    : (() => {
        const { parent, previous } = place
        const region = parent.closest('main, dialog') ?? document.body
        const after = (box: ParentNode) =>
          inside(box).filter((e) =>
            previous?.isConnected
              ? follows(previous, e) && !previous.contains(e)
              : parent.contains(e) || follows(parent, e),
          )
        const near = after(parent)
        return near.length > 0 ? near : after(region)
      })()
  const next = candidates.find((e) => !(touch() && opensKeyboard(e)))
  return next ?? title()
}

/** Whether the last thing the person did was to press a button or a link with the keyboard. */
let byKey = false

/**
 * Whether what comes next was asked for with a key, on a button or a link: the focus may then go to
 * it. Someone who types, dictates or points is left where they are.
 */
export const pressedByKey = () => byKey

const PRESSED = 'a[href], button, [role="button"], input[type="radio"], input[type="checkbox"]'

const pressed = (event: KeyboardEvent) => {
  byKey =
    (event.key === 'Enter' || event.key === ' ') &&
    event.target instanceof Element &&
    event.target.closest(PRESSED) !== null
}
const otherwise = () => {
  byKey = false
}

type Held = { readonly element: HTMLElement; place: Place | null }

/** The page of a Wicamarade being born, whose field goes on as the one of its own room. */
const BIRTH = pathOf({ page: 'new-wicamarade', conversationId: null })
/**
 * The field of the message, when the one that had the focus gave way to it, such as at the first
 * message of a room: the person was writing there, and goes on.
 */
function nextField(held: HTMLElement, from: string): HTMLElement | null {
  if (!held.matches('.wic-composer-field')) return null
  if (from !== location.pathname && !from.endsWith(BIRTH)) return null
  const field = document.querySelector('.wica-room-body .wic-composer-field')
  return usable(field) ? field : null
}

/** Keeps the focus on the page for as long as it is open: call it once. */
export function keepFocus(document: Document): void {
  /** What holds the focus, and what held it outside a window, with where each one was. */
  let last: Held | null = null
  let under: Held | null = null
  let address = location.pathname
  let waiting = false

  const took = (event: FocusEvent) => {
    const element = event.target as HTMLElement
    last = { element, place: null }
    address = location.pathname
    if (element.closest('dialog') === null) under = last
  }
  const settle = () => {
    waiting = false
    const active = document.activeElement
    if (active !== null && active !== document.body) return
    if (last === null || usable(last.element)) {
      // The person left it themselves, such as with a click on the page.
      last = null
      return
    }
    const held: Held = last
    const from = held.element.closest('dialog') === null ? held : (under ?? held)
    last = null
    const next =
      nextField(from.element, address) ??
      (address !== location.pathname
        ? title()
        : usable(from.element)
          ? from.element
          : nextOf(from.place))
    byItself = true
    next?.focus({ preventScroll: !next.closest('.wica-focal') })
    byItself = false
    // A page that still loads has nothing that takes it: it goes to what comes.
    if (next === null || document.activeElement !== next) last = held
  }
  // Two frames: what a screen focuses itself, as it opens a field or closes a window, goes first.
  const look = () => {
    if (waiting) return
    waiting = true
    requestAnimationFrame(() => requestAnimationFrame(settle))
  }
  const changed = new MutationObserver((records) => {
    for (const held of new Set([last, under])) {
      // Once its place leaves too, such as a row after its button, what counts is where that was.
      const gone = held === null ? null : (held.place?.parent ?? held.element)
      if (held !== null && gone !== null && !gone.isConnected)
        for (const record of records)
          if ([...record.removedNodes].some((node) => node.contains(gone))) {
            const previous = record.previousSibling
            held.place = {
              parent: record.target as Element,
              previous: previous instanceof Element ? previous : null,
            }
            break
          }
    }
    if (last !== null && (document.activeElement ?? document.body) === document.body) look()
  })
  document.addEventListener('keydown', pressed, true)
  document.addEventListener('pointerdown', otherwise, true)
  document.addEventListener('beforeinput', otherwise, true)
  document.addEventListener('focusin', took)
  document.addEventListener('focusout', look)
  changed.observe(document.body, {
    subtree: true,
    childList: true,
    attributes: true,
    attributeFilter: ['disabled', 'open', 'hidden'],
  })
}
