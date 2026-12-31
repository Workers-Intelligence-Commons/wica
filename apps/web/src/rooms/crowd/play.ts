// The crowd on the page: it measures the hall, turns the pointer into a hand, runs the crowd while
// someone can see it, and writes where each crab is. The only part of the play that touches the
// page.

import { createCrowd } from './crowd.ts'
import { type Floor, type Point, sizeFor } from './floor.ts'
import { type Hand, press, reach, release } from './hand.ts'

/** What an element of the page carries to be a crab of the crowd: the id of its Wicamarade. */
const CRAB = 'data-crab'
const crabOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLElement>(`[${CRAB}]`) : null

/** The crabs are drawn this tall where they have the room, and smaller in a narrow hall. */
const TALL = 112
const TALL_IN_A_NARROW_HALL = 72
const NARROW = 720

export type Play = {
  /** The crabs on the page now. */
  readonly have: (ids: readonly string[]) => void
  /** Whether the hall shows: something over it, such as the stories, hides it. */
  readonly show: (shown: boolean) => void
  readonly stop: () => void
}

/** Plays in `zone`, around `pile`, both elements of the page. */
export function startPlay(zone: HTMLElement, pile: HTMLElement): Play {
  const still = matchMedia('(prefers-reduced-motion: reduce)')
  let ids: readonly string[] = []
  let shown = true
  let inSight = true
  let frame = 0
  let last = 0
  /** Each pointer that presses a crab: a finger each, on a touch screen. */
  const hands = new Map<
    number,
    { hand: Hand; readonly id: string; readonly grab: Point; readonly element: HTMLElement }
  >()
  /** Where a pointer that hovers is on the screen, and the crab under it. */
  let hovers: { readonly x: number; readonly y: number } | null = null
  let pointed: string | null = null
  /** The last press carried its crab, so the click that ends it opens nothing. */
  let carried = false

  const measure = (): Floor => {
    const place = {
      width: zone.clientWidth,
      height: zone.clientHeight,
      pile: {
        left: pile.offsetLeft,
        top: pile.offsetTop,
        right: pile.offsetLeft + pile.offsetWidth,
        bottom: pile.offsetTop + pile.offsetHeight,
      },
    }
    const full = place.width < NARROW ? TALL_IN_A_NARROW_HALL : TALL
    return { ...place, size: sizeFor(ids.length, place, full) }
  }
  let floor = measure()
  const crowd = createCrowd(floor, { calm: () => still.matches })

  const elements = new Map<string, HTMLElement>()
  const draw = () => {
    for (const { body, mind } of crowd.crabs()) {
      const element = elements.get(body.id)
      const drawing = element?.firstElementChild as HTMLElement | null | undefined
      if (element === undefined || !drawing) continue
      const half = floor.size / 2
      element.style.transform = `translate3d(${(body.x - half).toFixed(1)}px, ${(body.y - half).toFixed(1)}px, 0)`
      const middle = (floor.pile.left + floor.pile.right) / 2
      const sway = Math.sin(body.walked / 9) * 0.09
      // The claw it waves is on the side of the pile; the initial of a person never reads backwards.
      const side = body.x > middle && element.dataset['person'] === undefined ? -1 : 1
      drawing.style.transform = `translateY(${(-body.z).toFixed(1)}px) rotate(${(body.angle + sway).toFixed(3)}rad) scaleX(${side})`
      const mood = still.matches ? 'planted' : mind.mood
      if (element.dataset['mood'] !== mood) element.dataset['mood'] = mood
    }
  }

  const measureAgain = () => {
    floor = measure()
    zone.style.setProperty('--crab', `${floor.size}px`)
    crowd.setFloor(floor)
    draw()
  }

  /** Whether the next frame is worth drawing: someone sees it, and something may move. */
  const plays = () =>
    shown &&
    inSight &&
    !document.hidden &&
    ids.length > 0 &&
    (!still.matches || [...hands.values()].some(({ hand }) => hand.caught))

  const turn = (now: number) => {
    frame = 0
    crowd.live((now - last) / 1000)
    last = now
    draw()
    // One that stands under a pointer at rest stays: as it straightens up, its edge may leave the
    // point, and it would walk off.
    if (pointed === null || crowd.moodOf(pointed) !== 'planted') point()
    go()
  }
  function go() {
    if (frame !== 0 || !plays()) return
    frame = requestAnimationFrame(turn)
  }
  /** Starts again after a while without a frame, or stops. */
  const look = () => {
    if (!plays()) {
      cancelAnimationFrame(frame)
      frame = 0
    } else if (frame === 0) {
      last = performance.now()
      go()
    }
  }

  const plant = () => {
    const ones = new Set([...hands.values()].map(({ id }) => id))
    if (pointed !== null) ones.add(pointed)
    const focused = zone.querySelector<HTMLElement>(`[${CRAB}]:focus-visible`)
    if (focused) ones.add(focused.getAttribute(CRAB)!)
    crowd.plant(ones)
  }

  /**
   * Finds the crab under the pointer. A crab that walks under a pointer at rest tells the page
   * nothing, so this looks again at each frame until one stands there.
   */
  function point() {
    const under = hovers && crabOf(document.elementFromPoint(hovers.x, hovers.y))
    const id = under?.getAttribute(CRAB) ?? null
    if (id === pointed) return
    pointed = id
    plant()
  }

  const inZone = (event: PointerEvent): Point => {
    const box = zone.getBoundingClientRect()
    return { x: event.clientX - box.left, y: event.clientY - box.top }
  }
  const down = (event: PointerEvent) => {
    carried = false
    const element = crabOf(event.target)
    const id = element?.getAttribute(CRAB)
    const body = crowd.crabs().find((crab) => crab.body.id === id)?.body
    if (event.button !== 0 || element === null || body === undefined) return
    const at = inZone(event)
    // The crab keeps the pointer, so that a click whose hand slips off it still ends on it.
    element.setPointerCapture(event.pointerId)
    hands.set(event.pointerId, {
      hand: press(at),
      id: body.id,
      grab: { x: body.x - at.x, y: body.y - at.y },
      element,
    })
    plant()
  }
  const move = (event: PointerEvent) => {
    const held = hands.get(event.pointerId)
    if (held === undefined) return
    const at = inZone(event)
    held.hand = reach(held.hand, at, event.timeStamp)
    if (!held.hand.caught) return
    carried = true
    crowd.carry(held.id, { x: at.x + held.grab.x, y: at.y + held.grab.y })
    look()
  }
  /** Opens a hand: `at` is when, or `null` for a hand taken away, which throws nothing. */
  const open = (pointer: number, at: number | null) => {
    const held = hands.get(pointer)
    if (held === undefined) return
    hands.delete(pointer)
    if (held.hand.caught) {
      const speed = at === null ? null : release(held.hand, at)
      crowd.letGo(held.id, speed)
      if (held.element.hasPointerCapture(pointer)) held.element.releasePointerCapture(pointer)
      draw()
    }
    plant()
    look()
  }
  const up = (event: PointerEvent) => open(event.pointerId, event.timeStamp)
  const taken = (event: PointerEvent) => open(event.pointerId, null)
  const over = (event: PointerEvent) => {
    // A finger points at nothing: once it leaves the screen, no event would say so.
    if (event.pointerType === 'touch') return
    hovers = { x: event.clientX, y: event.clientY }
    point()
  }
  const left = () => {
    hovers = null
    point()
  }
  const click = (event: MouseEvent) => {
    if (!carried || event.detail === 0) return
    carried = false
    event.preventDefault()
    event.stopPropagation()
  }
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') for (const pointer of hands.keys()) open(pointer, null)
  }
  const calmed = () => {
    if (still.matches) crowd.setFloor(floor)
    draw()
    look()
  }

  const sized = new ResizeObserver(measureAgain)
  sized.observe(zone)
  sized.observe(pile)
  const sight = new IntersectionObserver((entries) => {
    inSight = entries.at(-1)?.isIntersecting ?? true
    look()
  })
  sight.observe(zone)
  const stop = new AbortController()
  const { signal } = stop
  zone.addEventListener('pointerdown', down, { signal })
  zone.addEventListener('pointermove', move, { signal })
  zone.addEventListener('pointerup', up, { signal })
  zone.addEventListener('pointercancel', taken, { signal })
  zone.addEventListener('lostpointercapture', taken, { signal })
  zone.addEventListener('pointerover', over, { signal })
  zone.addEventListener('pointermove', over, { signal })
  zone.addEventListener('pointerleave', left, { signal })
  zone.addEventListener('focusin', plant, { signal })
  zone.addEventListener('focusout', plant, { signal })
  // Before the button of the crab hears it.
  zone.addEventListener('click', click, { signal, capture: true })
  addEventListener('keydown', key, { signal })
  document.addEventListener('visibilitychange', look, { signal })
  still.addEventListener('change', calmed, { signal })

  return {
    have(now) {
      ids = now
      elements.clear()
      for (const element of zone.querySelectorAll<HTMLElement>(`[${CRAB}]`))
        elements.set(element.getAttribute(CRAB)!, element)
      for (const [pointer, { id }] of hands) if (!now.includes(id)) hands.delete(pointer)
      if (pointed !== null && !now.includes(pointed)) pointed = null
      floor = measure()
      zone.style.setProperty('--crab', `${floor.size}px`)
      crowd.setFloor(floor)
      crowd.have(now)
      plant()
      draw()
      look()
    },
    show(now) {
      shown = now
      look()
    },
    stop() {
      stop.abort()
      cancelAnimationFrame(frame)
      sized.disconnect()
      sight.disconnect()
    },
  }
}
