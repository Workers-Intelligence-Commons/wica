// The crabs around the pile, all together: each one feels, thinks and moves in turn. It joins what
// they want (minds.ts), what they weigh (bodies.ts) and where they stand (floor.ts), and knows
// neither the page nor the pointer, so that a test runs a whole hall in a moment.

import {
  type Body,
  bodyAt,
  type Effort,
  isFlying,
  type Knock,
  settle,
  STEP,
  step,
  throwBody,
} from './bodies.ts'
import {
  bestPlace,
  bodyRadius,
  edgeReach,
  type Floor,
  placeAround,
  type Point,
  toward,
  wayTo,
} from './floor.ts'
import { type Mind, type Mood, newMind, type Other, think } from './minds.ts'

/** How hard a crab walks, in pixels per second squared. */
const WALK = 600
/** The longest moment lived at once: a page that was away does not catch up what it missed. */
const LONGEST = 0.1

export type Crab = { readonly body: Body; mind: Mind }

export type Crowd = {
  readonly crabs: () => readonly Crab[]
  readonly moodOf: (id: string) => Mood | undefined
  /** Changes the floor; the crabs it leaves outside come back in. */
  readonly setFloor: (floor: Floor) => void
  /**
   * Who is there now. The first ones stand around the pile already; those who come later walk in
   * from a side of the hall, unless the crowd is `calm`.
   */
  readonly have: (ids: readonly string[]) => void
  /** A crab under a pointer or the focus stands still where it is, once it touches the floor. */
  readonly plant: (ids: ReadonlySet<string>) => void
  /** Carries a crab toward a point. */
  readonly carry: (id: string, to: Point) => void
  /** Lets a crab go, with the speed of the hand, or `null` to put it down. */
  readonly letGo: (id: string, speed: Point | null) => void
  /** Lives `seconds` more. */
  readonly live: (seconds: number) => void
}

/**
 * A crowd on `floor`. `calm`: no crab moves by itself, for a person who asked for less motion; one
 * they carry goes where they carry it and stays where they put it, and those in its way step aside.
 */
export function createCrowd(
  start: Floor,
  options: { readonly calm: () => boolean; readonly random?: () => number },
): Crowd {
  const random = options.random ?? Math.random
  let floor = start
  let crabs: Crab[] = []
  let planted: ReadonlySet<string> = new Set()
  let time = 0
  /** What is left of a moment shorter than a step. */
  let rest = 0

  const find = (id: string) => crabs.find((crab) => crab.body.id === id)
  const settleAll = () =>
    settle(
      crabs.map((crab) => crab.body),
      floor,
    )

  const seen = (from: Body, to: Body): Other => {
    const { x, y, far } = toward(from, to)
    return { id: to.id, way: { x, y }, far: far / (2 * bodyRadius(floor)) }
  }

  const senses = (crab: Crab, i: number, knocks: readonly Knock[]) => {
    const { body, mind } = crab
    const place = wayTo(floor, body, bestPlace(floor, time, i % 2 === 0 ? 0 : 1))
    let nearest: Other | null = null
    let rival: Other | null = null
    for (const { body: other } of crabs) {
      if (other === body) continue
      const it = seen(body, other)
      if (nearest === null || it.far < nearest.far) nearest = it
      if (other.id === mind.rival) rival = it
    }
    let knock: Knock | null = null
    for (const one of knocks)
      if (one.id === body.id && (knock === null || one.speed > knock.speed)) knock = one
    return {
      grip: body.grip,
      flying: isFlying(body),
      knock,
      place: { way: { x: place.x, y: place.y }, far: place.far / (2 * bodyRadius(floor)) },
      nearest,
      rival,
      // Each sways in its own time.
      time: time + i * 0.7,
    }
  }

  /** What each crab tries during the next steps, from the knocks of the last ones. */
  const efforts = (knocks: readonly Knock[], dt: number): Effort[] =>
    crabs.map((crab, i) => {
      const { body } = crab
      const { mind, tries } = think(crab.mind, senses(crab, i, knocks), dt, random)
      crab.mind = mind
      if (tries.leap !== null && body.grip === 'free') {
        body.vx += tries.leap.x
        body.vy += tries.leap.y
        body.vz = tries.leap.up
      }
      return { push: { x: tries.walk.x * WALK, y: tries.walk.y * WALK }, lean: tries.lean }
    })

  const holdStill = () => {
    for (const { body } of crabs)
      if (body.grip !== 'carried' && !(body.grip === 'free' && isFlying(body)))
        body.grip = planted.has(body.id) ? 'planted' : 'free'
  }

  let knocked: Knock[] = []
  return {
    crabs: () => crabs,
    moodOf: (id) => find(id)?.mind.mood,
    setFloor(next) {
      floor = next
      const bodies = crabs.map((crab) => crab.body)
      if (options.calm()) settleAll()
      else step(bodies, floor, [], 0)
    },
    have(ids) {
      const first = crabs.length === 0
      const come = ids.filter((id) => find(id) === undefined)
      crabs = crabs.filter((crab) => ids.includes(crab.body.id))
      const edge = edgeReach(floor)
      come.forEach((id, i) => {
        const at =
          first || options.calm()
            ? placeAround(floor, (i + 0.5) / come.length)
            : {
                x: random() < 0.5 ? edge : floor.width - edge,
                y: edge + random() * (floor.height - 2 * edge),
              }
        crabs.push({ body: bodyAt(id, at), mind: newMind(random) })
      })
      if (first || options.calm()) settleAll()
    },
    plant(ids) {
      planted = ids
      holdStill()
    },
    carry(id, to) {
      const body = find(id)?.body
      if (body === undefined) return
      body.grip = 'carried'
      body.pull = { x: to.x, y: to.y }
      body.z = 0
      body.vz = 0
    },
    letGo(id, speed) {
      const body = find(id)?.body
      if (body === undefined || body.grip !== 'carried') return
      body.grip = 'free'
      if (speed === null || options.calm()) {
        body.vx = 0
        body.vy = 0
        // Nothing would stand it up again afterwards.
        if (options.calm()) Object.assign(body, { angle: 0, spin: 0 })
      } else throwBody(body, speed)
      holdStill()
    },
    live(seconds) {
      const moment = Math.min(LONGEST, seconds)
      const bodies = crabs.map((crab) => crab.body)
      holdStill()
      const calm = options.calm()
      time += moment
      const tries = calm ? [] : efforts(knocked, moment)
      knocked = []
      for (rest += moment; rest >= STEP; rest -= STEP) {
        knocked.push(...step(bodies, floor, tries))
        if (calm)
          for (const body of bodies)
            if (body.grip === 'free') {
              body.vx = 0
              body.vy = 0
            }
      }
    },
  }
}
