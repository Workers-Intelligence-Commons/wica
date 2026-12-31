// The weight of the crabs: bodies that fall, slide, push each other and stop at the pile and at the
// edges of the hall. Pure, and it decides nothing: what a crab wants comes from minds.ts, and what a
// hand does from hand.ts. Lengths are in CSS pixels and times in seconds.

import {
  type Box,
  bodyRadius,
  crossesPile,
  edgeReach,
  type Floor,
  goesAround,
  pileReach,
  toward,
  wayTo,
} from './floor.ts'

/**
 * How a body is held: `free`, `planted` where it stands, so that nothing moves it, or `carried` by a
 * hand toward `pull`.
 */
export type Grip = 'free' | 'planted' | 'carried'

/** A body, changed in place at each step: thirty of them move sixty times a second. */
export type Body = {
  readonly id: string
  x: number
  y: number
  vx: number
  vy: number
  /** Its height above the floor, and how fast it rises. */
  z: number
  vz: number
  /** How far it leans, in radians, and how fast it turns. */
  angle: number
  spin: number
  /** How far it has walked, for the sway of its steps. */
  walked: number
  grip: Grip
  pull: { x: number; y: number }
}

/** What a crab tries to do during a step. */
export type Effort = {
  /** Where its legs push, in pixels per second squared. */
  readonly push: { readonly x: number; readonly y: number }
  /** The lean it holds itself at while it touches the floor. */
  readonly lean: number
}

/** A knock during a step: who took it, from whom (`null` for the pile or an edge), and how hard. */
export type Knock = { readonly id: string; readonly by: string | null; readonly speed: number }

/** One step of the simulation. */
export const STEP = 1 / 120

/** No crab goes faster, so that none crosses another or the pile between two steps. */
export const TOP_SPEED = 2400
/** Slower than this, a knock is only a touch. */
const TOUCH = 30
const GRAVITY = 1500
const FLOOR_DRAG = 4
const AIR_DRAG = 0.5
const BOUNCE = 0.35
const STAND = 120
const STEADY = 14

export const bodyAt = (id: string, at: { readonly x: number; readonly y: number }): Body => ({
  id,
  x: at.x,
  y: at.y,
  vx: 0,
  vy: 0,
  z: 0,
  vz: 0,
  angle: 0,
  spin: 0,
  walked: 0,
  grip: 'free',
  pull: { x: at.x, y: at.y },
})

export const isFlying = (body: Body) => body.z > 0 || body.vz > 0

/** Throws a body with the speed of a hand: it leaves the floor and turns as it goes. */
export function throwBody(body: Body, speed: { readonly x: number; readonly y: number }) {
  const fast = Math.hypot(speed.x, speed.y)
  const kept = fast > TOP_SPEED ? TOP_SPEED / fast : 1
  body.grip = 'free'
  body.vx = speed.x * kept
  body.vy = speed.y * kept
  body.vz = 160 + 0.15 * fast * kept
  body.spin = body.vx * 0.008
}

/** The angle, turned by whole turns until it lies between half a turn each way. */
const wrapped = (angle: number) => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI))

const straightTo: typeof wayTo = (_, from, to) => toward(from, to)

function move(body: Body, floor: Floor, effort: Effort, dt: number) {
  if (body.grip === 'planted') {
    body.vx = 0
    body.vy = 0
  } else if (body.grip === 'carried') {
    // A hand that went over the pile leads the body around it.
    const way = (crossesPile(floor, body, body.pull) ? wayTo : straightTo)(floor, body, body.pull)
    const speed = Math.min(TOP_SPEED, way.far * 30)
    body.vx = way.x * speed
    body.vy = way.y * speed
  } else {
    const flying = isFlying(body)
    if (!flying) {
      body.vx += effort.push.x * dt
      body.vy += effort.push.y * dt
    }
    const drag = Math.exp(-(flying ? AIR_DRAG : FLOOR_DRAG) * dt)
    body.vx *= drag
    body.vy *= drag
    if (!flying) body.walked += Math.hypot(body.vx, body.vy) * dt
  }
  body.x += body.vx * dt
  body.y += body.vy * dt

  if (isFlying(body)) {
    body.vz -= GRAVITY * dt
    body.z += body.vz * dt
    if (body.z <= 0) {
      body.z = 0
      body.vz = body.vz < -260 ? -body.vz * BOUNCE : 0
    }
    body.angle += body.spin * dt
  } else {
    body.angle = wrapped(body.angle)
    body.spin += (STAND * (effort.lean - body.angle) - STEADY * body.spin) * dt
    body.angle += body.spin * dt
  }
}

/** Two bodies that meet share the push, except that one held in place gives none of its own. */
function meet(a: Body, b: Body, reach: number, knocks: Knock[] | null) {
  let x = b.x - a.x
  let y = b.y - a.y
  let far = Math.hypot(x, y)
  if (far >= reach) return
  const weighsA = a.grip === 'free' ? 1 : 0
  const weighsB = b.grip === 'free' ? 1 : 0
  const both = weighsA + weighsB
  if (both === 0) return
  if (far < 0.001) {
    // On the same point, any side is as good as another.
    x = 1
    y = 0
    far = 1
  } else {
    x /= far
    y /= far
  }
  const apart = (reach - Math.min(far, reach)) / both
  a.x -= x * apart * weighsA
  a.y -= y * apart * weighsA
  b.x += x * apart * weighsB
  b.y += y * apart * weighsB
  const closing = (a.vx - b.vx) * x + (a.vy - b.vy) * y
  if (closing <= 0) return
  const push = ((1 + BOUNCE) * closing) / both
  a.vx -= x * push * weighsA
  a.vy -= y * push * weighsA
  b.vx += x * push * weighsB
  b.vy += y * push * weighsB
  if (closing < TOUCH || knocks === null) return
  knocks.push({ id: a.id, by: b.id, speed: closing }, { id: b.id, by: a.id, speed: closing })
}

/** Turns back the speed that goes into a wall whose outside is toward `x`, `y`. */
function bounceOff(body: Body, x: number, y: number, knocks: Knock[] | null) {
  const into = -(body.vx * x + body.vy * y)
  if (into <= 0) return
  body.vx += x * into * (1 + BOUNCE)
  body.vy += y * into * (1 + BOUNCE)
  if (into >= TOUCH) knocks?.push({ id: body.id, by: null, speed: into })
}

/** The pile, or the whole band it stands in where a crab cannot pass beside it. */
const wallOf = (floor: Floor): Box =>
  goesAround(floor) ? floor.pile : { ...floor.pile, left: -Infinity, right: Infinity }

/** Keeps a body on the floor and off the pile, whatever pushed it. */
function keepIn(body: Body, floor: Floor, knocks: Knock[] | null) {
  const reach = pileReach(floor)
  const wall = wallOf(floor)
  const out = [
    { by: body.x - (wall.left - reach), x: -1, y: 0 },
    { by: wall.right + reach - body.x, x: 1, y: 0 },
    { by: body.y - (wall.top - reach), x: 0, y: -1 },
    { by: wall.bottom + reach - body.y, x: 0, y: 1 },
  ]
  if (out.every((side) => side.by > 0)) {
    const side = out.reduce((least, one) => (one.by < least.by ? one : least))
    body.x += side.x * side.by
    body.y += side.y * side.by
    bounceOff(body, side.x, side.y, knocks)
  }
  const edge = edgeReach(floor)
  const x = Math.max(edge, Math.min(floor.width - edge, body.x))
  const y = Math.max(edge, Math.min(floor.height - edge, body.y))
  if (x !== body.x) bounceOff(body, Math.sign(x - body.x), 0, knocks)
  if (y !== body.y) bounceOff(body, 0, Math.sign(y - body.y), knocks)
  body.x = x
  body.y = y
}

const NO_EFFORT: Effort = { push: { x: 0, y: 0 }, lean: 0 }

/** Moves every body by one step, and says who was knocked. `efforts` follow the order of `bodies`. */
export function step(
  bodies: readonly Body[],
  floor: Floor,
  efforts: readonly Effort[],
  dt: number = STEP,
): Knock[] {
  const knocks: Knock[] = []
  bodies.forEach((body, i) => move(body, floor, efforts[i] ?? NO_EFFORT, dt))
  spread(bodies, floor, knocks)
  spread(bodies, floor, null)
  return knocks
}

/** Takes apart the bodies that overlap, then puts each back on the floor and off the pile. */
function spread(bodies: readonly Body[], floor: Floor, knocks: Knock[] | null) {
  const reach = 2 * bodyRadius(floor)
  for (let i = 0; i < bodies.length; i++)
    for (let j = i + 1; j < bodies.length; j++) meet(bodies[i]!, bodies[j]!, reach, knocks)
  for (const body of bodies) keepIn(body, floor, knocks)
}

/** Finds each body a place of its own at once, and leaves it standing there. */
export function settle(bodies: readonly Body[], floor: Floor) {
  for (let i = 0; i < 200; i++) spread(bodies, floor, null)
  for (const body of bodies)
    Object.assign(body, { vx: 0, vy: 0, z: 0, vz: 0, angle: 0, spin: 0 } satisfies Partial<Body>)
}
