// What a hand does to a crab: a press that stays about where it began is a click, whatever the hand's
// small slip, and one that goes further catches the crab, which leaves with the speed the hand had
// when it let go. Pure: play.ts gives it the pointer.

import type { Point } from './floor.ts'

/**
 * How far, in CSS pixels, the pointer goes before a press catches the crab. A hand that shakes slips
 * by several pixels as it clicks, and that click must open the story.
 */
export const CATCH_FROM = 16
/** How long before the release the hand's speed is read, in milliseconds. */
const LATELY = 80
/** Slower than this, in pixels per second, the crab is put down rather than thrown. */
const THROW_FROM = 250

type Moment = Point & { readonly at: number }

export type Hand = {
  readonly start: Point
  readonly caught: boolean
  /** Where the hand was lately, the oldest first. */
  readonly lately: readonly Moment[]
}

export const press = (at: Point): Hand => ({ start: at, caught: false, lately: [] })

/** The hand moved to `to` at `at` milliseconds. */
export function reach(hand: Hand, to: Point, at: number): Hand {
  return {
    ...hand,
    caught: hand.caught || Math.hypot(to.x - hand.start.x, to.y - hand.start.y) >= CATCH_FROM,
    lately: [...hand.lately.filter((m) => at - m.at <= LATELY), { x: to.x, y: to.y, at }],
  }
}

/** The speed a crab leaves the hand with, or `null` when the hand puts it down. */
export function release(hand: Hand, at: number): Point | null {
  const moments = hand.lately.filter((m) => at - m.at <= LATELY)
  const [first] = moments
  const last = moments.at(-1)
  if (!hand.caught || first === undefined || last === undefined || last.at === first.at) return null
  const seconds = (at - first.at) / 1000
  const speed = { x: (last.x - first.x) / seconds, y: (last.y - first.y) / seconds }
  return Math.hypot(speed.x, speed.y) < THROW_FROM ? null : speed
}
