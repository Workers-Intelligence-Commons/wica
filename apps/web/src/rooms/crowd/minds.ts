// What each crab of the hall wants, from moment to moment: a place at the pile, attention, its own
// back on whoever shoved it, or its feet under it again. Pure: it reads what the crab feels and
// answers with what the crab tries; the weight is in bodies.ts, and the drawing knows the mood.

import type { Point } from './floor.ts'

/**
 * `eager`: it wants the best place. `shoved`: it staggers. `cross`: it goes after the one who shoved
 * it. `planted`: a pointer or the focus is on it, so it stands. `carried`: a hand has it.
 * `flying`: it was thrown. `down`: it lies on its back. `dizzy`: it is up again, and turns round.
 */
export type Mood =
  | 'eager'
  | 'shoved'
  | 'cross'
  | 'planted'
  | 'carried'
  | 'flying'
  | 'down'
  | 'dizzy'

export type Mind = {
  readonly mood: Mood
  /** How long the mood lasts still, in seconds; what ends the others is what the crab feels. */
  readonly left: number
  /** Who shoved it last. */
  readonly rival: string | null
  /** How long until it has the breath for another leap. */
  readonly breath: number
}

/** Another crab, as this one sees it: which way, and how far in bodies. */
export type Other = { readonly id: string; readonly way: Point; readonly far: number }

/** What a crab feels. */
export type Senses = {
  readonly grip: 'free' | 'planted' | 'carried'
  readonly flying: boolean
  /** The hardest knock since it last thought. */
  readonly knock: { readonly by: string | null; readonly speed: number } | null
  /** The way to the place it wants, and how far that is, in bodies. */
  readonly place: { readonly way: Point; readonly far: number }
  readonly nearest: Other | null
  readonly rival: Other | null
  /** Seconds since the crabs began, for what sways. */
  readonly time: number
}

/** What a crab tries. */
export type Try = {
  /** Where it walks: 1 is its full strength. */
  readonly walk: Point
  readonly lean: number
  /** A leap, as a speed to add, and how high. */
  readonly leap: (Point & { readonly up: number }) | null
}

/** A knock that makes a crab stagger, and one that puts it on its back, in pixels per second. */
export const SHOVE = 150
export const KNOCK_DOWN = 430
/** A leap at another crab shoves it, and never puts it on its back. */
const LEAP = 300

const ON_ITS_BACK = 2.6
const STILL: Point = { x: 0, y: 0 }

/** A crab that has just come: `random` gives numbers from 0 to 1. */
export const newMind = (random: () => number): Mind => ({
  mood: 'eager',
  left: 0,
  rival: null,
  breath: 0.5 + 3 * random(),
})

const between = (random: () => number, least: number, most: number) =>
  least + (most - least) * random()

/** The mood that follows, from what the crab feels and how long it has been in this one. */
function next(mind: Mind, senses: Senses, random: () => number): Mind {
  const { grip, flying, knock } = senses
  if (grip !== 'free') return mind.mood === grip ? mind : { ...mind, mood: grip, left: 0 }
  // Let go: thrown, or put down where it was carried.
  if (mind.mood === 'carried' || mind.mood === 'planted')
    return { ...mind, mood: mind.mood === 'carried' && flying ? 'flying' : 'eager', left: 0 }
  if (mind.mood === 'flying')
    return flying ? mind : { ...mind, mood: 'down', left: between(random, 0.7, 1.4) }
  if (mind.mood !== 'down' && knock !== null) {
    const rival = knock.by ?? mind.rival
    if (knock.speed >= KNOCK_DOWN)
      return { ...mind, mood: 'down', rival, left: between(random, 0.7, 1.4) }
    if (knock.by !== null && knock.speed >= SHOVE && mind.mood !== 'dizzy')
      return { ...mind, mood: 'shoved', rival, left: between(random, 0.3, 0.7) }
  }
  if (mind.left > 0 || mind.mood === 'eager') return mind
  switch (mind.mood) {
    case 'down':
      return { ...mind, mood: 'dizzy', left: between(random, 1.4, 2.6) }
    case 'shoved':
    case 'dizzy':
      // Half of them let it go: otherwise one shove would never end.
      return senses.rival !== null && random() < 0.5
        ? { ...mind, mood: 'cross', left: between(random, 1.2, 2.4) }
        : { ...mind, mood: 'eager', left: 0 }
    default:
      return { ...mind, mood: 'eager', left: 0 }
  }
}

/** What the crab feels and tries after `dt` seconds more. */
export function think(
  before: Mind,
  senses: Senses,
  dt: number,
  random: () => number,
): { readonly mind: Mind; readonly tries: Try } {
  const mind = next(
    { ...before, left: Math.max(0, before.left - dt), breath: Math.max(0, before.breath - dt) },
    senses,
    random,
  )
  const { time } = senses
  const calm = (tries: Partial<Try>) => ({
    mind,
    tries: { walk: STILL, lean: 0, leap: null, ...tries },
  })
  const tired = (tries: Partial<Try>) => ({
    ...calm(tries),
    mind: { ...mind, breath: between(random, 1.5, 4.5) },
  })
  switch (mind.mood) {
    case 'planted':
    case 'flying':
      return calm({})
    case 'carried':
      return calm({ lean: Math.sin(time * 16) * 0.22 })
    case 'down':
      // Its last moments on its back are the turn that puts it on its feet.
      return calm({ lean: mind.left > 0.15 ? ON_ITS_BACK : 0 })
    case 'shoved':
      return calm({ lean: Math.sin(time * 22) * 0.3 })
    case 'dizzy':
      return calm({
        walk: { x: 0.5 * Math.cos(time * 5), y: 0.5 * Math.sin(time * 5) },
        lean: Math.sin(time * 7) * 0.35,
      })
    case 'cross': {
      const { rival } = senses
      if (rival === null) return calm({ walk: senses.place.way })
      if (rival.far > 1.6 || mind.breath > 0) return calm({ walk: rival.way })
      return {
        ...tired({ leap: { x: rival.way.x * LEAP, y: rival.way.y * LEAP, up: 170 } }),
        // It had its own back.
        mind: { ...mind, mood: 'eager', left: 0, rival: null, breath: between(random, 1.5, 4.5) },
      }
    }
    case 'eager': {
      const { place, nearest } = senses
      const walk = {
        x: place.way.x * Math.min(1, place.far),
        y: place.way.y * Math.min(1, place.far),
      }
      if (mind.breath > 0) return calm({ walk })
      // Someone is in its way: it shoves them. Nobody is: it hops to be seen.
      const inTheWay =
        nearest !== null &&
        nearest.far < 1.5 &&
        place.far > 0.5 &&
        nearest.way.x * place.way.x + nearest.way.y * place.way.y > 0.3
      return tired({
        walk,
        leap: inTheWay
          ? { x: nearest.way.x * LEAP, y: nearest.way.y * LEAP, up: 120 }
          : { x: 0, y: 0, up: 230 },
      })
    }
  }
}
