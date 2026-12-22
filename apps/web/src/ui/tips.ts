// Where the tooltips of the page are drawn. The design system shows a tooltip inside its button,
// where a box that clips or a layer above it cuts its words. Wica draws each one over the whole
// page instead, in the browser's top layer, on the side its button asks for when it has room
// there, and on the other side when it has not, always whole inside the window.

export type Side = 'up' | 'down' | 'left' | 'right'

type Box = {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}
type Size = { readonly width: number; readonly height: number }

/** The space between a tooltip and its button. */
const GAP = 6
/** The space a tooltip keeps from the window's edge. */
const EDGE = 4

const OTHER: Readonly<Record<Side, Side>> = { up: 'down', down: 'up', left: 'right', right: 'left' }

/** Where a tooltip of size `tip` goes for `button`: on `side`, or on the other side without room. */
export function tipPlace(
  button: Box,
  tip: Size,
  view: Size,
  side: Side,
): { readonly left: number; readonly top: number } {
  const room: Readonly<Record<Side, number>> = {
    up: button.top - GAP - EDGE - tip.height,
    down: view.height - button.bottom - GAP - EDGE - tip.height,
    left: button.left - GAP - EDGE - tip.width,
    right: view.width - button.right - GAP - EDGE - tip.width,
  }
  const at = room[side] >= 0 || room[OTHER[side]] < room[side] ? side : OTHER[side]
  const inside = (value: number, size: number, whole: number) =>
    Math.max(EDGE, Math.min(value, whole - size - EDGE))
  const across = (button.left + button.right - tip.width) / 2
  const down = (button.top + button.bottom - tip.height) / 2
  const left =
    at === 'left' ? button.left - GAP - tip.width : at === 'right' ? button.right + GAP : across
  const top =
    at === 'up' ? button.top - GAP - tip.height : at === 'down' ? button.bottom + GAP : down
  return { left: inside(left, tip.width, view.width), top: inside(top, tip.height, view.height) }
}

const sideOf = (element: Element): Side =>
  (['up', 'down', 'left', 'right'] as const).find((s) =>
    element.classList.contains(`wic-tip-${s}`),
  ) ?? 'up'

/**
 * Draws every tooltip of the page over the rest. Whether one shows stays the design system's
 * choice, on hover and on keyboard focus. Call it once for the page; it answers what stops it.
 */
export function drawTips(document: Document): () => void {
  let shown: HTMLElement | null = null
  const hide = () => {
    if (shown?.matches(':popover-open')) shown.hidePopover()
    shown = null
  }
  const place = () => {
    const button = shown?.parentElement
    if (!shown || !button) return
    const { offsetWidth: width, offsetHeight: height } = shown
    const at = tipPlace(
      button.getBoundingClientRect(),
      { width, height },
      { width: innerWidth, height: innerHeight },
      sideOf(button),
    )
    shown.style.left = `${at.left}px`
    shown.style.top = `${at.top}px`
  }
  const show = (event: Event) => {
    const button = (event.target as Element | null)?.closest?.('.wic-tipped') ?? null
    const tip = button?.querySelector<HTMLElement>(':scope > .wic-tip') ?? null
    if (tip === null || typeof tip.showPopover !== 'function') return
    if (tip !== shown) hide()
    shown = tip
    tip.setAttribute('popover', 'manual')
    if (!tip.matches(':popover-open')) tip.showPopover()
    place()
  }
  const leave = (event: Event) => {
    const to = (event as PointerEvent | FocusEvent).relatedTarget
    if (shown?.parentElement?.contains(to as Node | null)) return
    // A button left by the pointer keeps its tooltip while the keyboard is on it.
    if (shown?.parentElement?.matches(':focus-visible') && event.type === 'pointerout') return
    hide()
  }
  document.addEventListener('pointerover', show)
  document.addEventListener('focusin', show)
  document.addEventListener('keyup', place)
  document.addEventListener('pointerout', leave)
  document.addEventListener('focusout', leave)
  document.addEventListener('scroll', place, true)
  addEventListener('resize', place)
  return () => {
    hide()
    document.removeEventListener('pointerover', show)
    document.removeEventListener('focusin', show)
    document.removeEventListener('keyup', place)
    document.removeEventListener('pointerout', leave)
    document.removeEventListener('focusout', leave)
    document.removeEventListener('scroll', place, true)
    removeEventListener('resize', place)
  }
}
