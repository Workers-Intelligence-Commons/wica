// The floor of the hall, where the crabs crowd around the pile: how big it is, where the pile
// stands, and the way to the places nearest to it. Pure: it knows no crab and draws nothing.

export type Point = { readonly x: number; readonly y: number }

export type Box = {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

export type Floor = {
  readonly width: number
  readonly height: number
  /** The pile with its buttons, which nothing goes over. */
  readonly pile: Box
  /** The size a crab is drawn at. */
  readonly size: number
}

/** How far a crab reaches, as parts of the size it is drawn at. */
const BODY = 0.36
/** Its shell slides a little under the edge of the paper, as if it held it. */
const AT_PILE = 0.3
const AT_EDGE = 0.5

/** The least size a crab is drawn at: what a finger can hit, and a little more. */
const SMALLEST = 52
/** How much of the free floor the crabs may take together. */
const CROWDED = 0.42

export const bodyRadius = (floor: Floor) => floor.size * BODY
export const pileReach = (floor: Floor) => floor.size * AT_PILE
export const edgeReach = (floor: Floor) => floor.size * AT_EDGE

/** Whether a crab fits between the pile and the sides of the hall. */
export const goesAround = (floor: Floor) =>
  Math.min(floor.pile.left, floor.width - floor.pile.right) >= pileReach(floor) + edgeReach(floor)

/** The size of each of `count` crabs on this floor: `full`, or less where they would not fit. */
export function sizeFor(count: number, floor: Omit<Floor, 'size'>, full: number): number {
  const { pile } = floor
  const free = floor.width * floor.height - (pile.right - pile.left) * (pile.bottom - pile.top)
  const each = Math.sqrt((Math.max(0, free) * CROWDED) / (Math.max(1, count) * Math.PI)) / BODY
  return Math.round(Math.min(full, Math.max(SMALLEST, each)))
}

/** The line the crabs stand on, right against the pile. */
function ring(floor: Floor): Box {
  const reach = pileReach(floor)
  const { left, top, right, bottom } = floor.pile
  return { left: left - reach, top: top - reach, right: right + reach, bottom: bottom + reach }
}

const around = (box: Box) => 2 * (box.right - box.left + box.bottom - box.top)

/** The point `distance` along the edge of `box`, from the middle of its top, clockwise. */
function pointAlong(box: Box, distance: number): Point {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const whole = around(box)
  let left = ((distance % whole) + whole) % whole
  if (left < width / 2) return { x: box.left + width / 2 + left, y: box.top }
  left -= width / 2
  if (left < height) return { x: box.right, y: box.top + left }
  left -= height
  if (left < width) return { x: box.right - left, y: box.bottom }
  left -= width
  if (left < height) return { x: box.left, y: box.bottom - left }
  return { x: box.left + left - height, y: box.top }
}

/** How far along the edge of `box`, from the middle of its top, the point of it nearest to `at` is. */
function distanceAlong(box: Box, at: Point): number {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const x = Math.min(box.right, Math.max(box.left, at.x))
  const y = Math.min(box.bottom, Math.max(box.top, at.y))
  const sides = [
    { off: Math.abs(at.y - box.top), along: x - box.left - width / 2 },
    { off: Math.abs(at.x - box.right), along: width / 2 + y - box.top },
    { off: Math.abs(at.y - box.bottom), along: width / 2 + height + box.right - x },
    { off: Math.abs(at.x - box.left), along: 1.5 * width + height + box.bottom - y },
  ]
  return sides.reduce((best, side) => (side.off < best.off ? side : best)).along
}

/** The place `part` of the way around the pile, from 0 to 1, against its edge. */
export function placeAround(floor: Floor, part: number): Point {
  const line = ring(floor)
  return pointAlong(line, part * around(line))
}

/**
 * The best place at the pile at `time`, in seconds, which two bands want on opposite sides of it. It
 * moves slowly around the pile, so that no crab keeps it; where the sides of the hall leave no
 * room, it stays above and below.
 */
export function bestPlace(floor: Floor, time: number, band: 0 | 1): Point {
  const roomy = floor.pile.left >= 2 * floor.size
  const front = roomy ? 0.2 + time / 45 : Math.sin(time / 4) * 0.04
  return placeAround(floor, front + band / 2)
}

/**
 * The direction from `from` to `to`, going around the pile rather than through it, with how far it
 * is. Its length is 1, or 0 once there.
 */
export function wayTo(floor: Floor, from: Point, to: Point): Point & { readonly far: number } {
  const line = ring(floor)
  const whole = around(line)
  const at = distanceAlong(line, from)
  const turn = ((((distanceAlong(line, to) - at) % whole) + 1.5 * whole) % whole) - whole / 2
  const straight = toward(from, to)
  const near = pointAlong(line, at)
  const back = toward(from, near)
  if (!goesAround(floor)) return straight
  if (Math.abs(turn) < 1.5 * floor.size) return straight
  // Along the edge, a step ahead of where it is, and closer to the paper all the while.
  const ahead = pointAlong(line, at + Math.sign(turn) * floor.size)
  const along = toward(near, ahead)
  const pull = Math.min(1, back.far / floor.size)
  const x = along.x + back.x * pull
  const y = along.y + back.y * pull
  const length = Math.hypot(x, y) || 1
  return { x: x / length, y: y / length, far: Math.abs(turn) + back.far }
}

/** Whether the straight line from one point to another goes over the pile. */
export function crossesPile(floor: Floor, from: Point, to: Point): boolean {
  const line = ring(floor)
  // The part of the line, from 0 to 1, that lies between both pairs of sides.
  let starts = 0
  let ends = 1
  for (const [at, by, low, high] of [
    [from.x, to.x - from.x, line.left + 1, line.right - 1],
    [from.y, to.y - from.y, line.top + 1, line.bottom - 1],
  ] as const) {
    if (by === 0) {
      if (at <= low || at >= high) return false
      continue
    }
    const one = (low - at) / by
    const other = (high - at) / by
    starts = Math.max(starts, Math.min(one, other))
    ends = Math.min(ends, Math.max(one, other))
  }
  return starts < ends
}

/** The direction from one point to another, of length 1, or 0 when they are the same point. */
export function toward(from: Point, to: Point): Point & { readonly far: number } {
  const x = to.x - from.x
  const y = to.y - from.y
  const far = Math.hypot(x, y)
  return far < 0.001 ? { x: 0, y: 0, far: 0 } : { x: x / far, y: y / far, far }
}
