// When timers fire. Pure: the time comes in with each call.

import { regularAfter } from '@workers-intelligence-commons/wica-client/api'
import type { Timer } from './port.ts'

/** The shortest period of a repeating timer, so an agent cannot wake itself in a tight loop. */
export const MIN_PERIOD_MS = 60_000

/** How long a cancelled timer can be put back. */
export const CANCELLED_KEPT_MS = 86_400_000

/**
 * What a due timer does at `now`: it fires once, for the `last` time that came, whatever the number
 * it missed before, and its next firing is the first one after `now`, or none for a timer that fires
 * once. A time that was moved leaves the others where they were.
 */
export function firing(
  timer: Timer,
  now: Date,
): { readonly missed: number; readonly last: Date; readonly next: Date | null } | null {
  const { everyMs, nextAt } = timer
  const due = nextAt.getTime()
  const at = now.getTime()
  if (due > at) return null
  if (everyMs === null) return { missed: 0, last: nextAt, next: null }
  const from = (timer.movedFrom ?? nextAt).getTime()
  /** How many times came by `moment` after the one that `from` names. */
  const came = (moment: number) => Math.max(0, Math.floor((moment - from) / everyMs))
  const missed = came(at) - came(due)
  return {
    missed,
    last: missed === 0 ? nextAt : new Date(from + came(at) * everyMs),
    next: new Date(regularAfter(from, everyMs, at)),
  }
}

export type TimerRequest = {
  /** An ISO 8601 date. */
  readonly at?: string
  readonly inMinutes?: number
  readonly everyMinutes?: number
}

/** The first firing and the period of a timer asked at `now`, or why it cannot be set. */
export function plan(
  request: TimerRequest,
  now: Date,
): { readonly nextAt: Date; readonly everyMs: number | null } | { readonly error: string } {
  const everyMs = request.everyMinutes === undefined ? null : request.everyMinutes * 60_000
  if (everyMs !== null && !(everyMs >= MIN_PERIOD_MS)) {
    return { error: `a repeating timer repeats at most once a minute` }
  }
  if (request.at !== undefined && request.inMinutes !== undefined) {
    return { error: 'give either a date or a delay, not both' }
  }
  if (request.at !== undefined) {
    const at = Date.parse(request.at)
    if (Number.isNaN(at)) return { error: `"${request.at}" is not an ISO 8601 date` }
    return { nextAt: new Date(at), everyMs }
  }
  if (request.inMinutes !== undefined) {
    if (!(request.inMinutes >= 0)) return { error: 'the delay cannot be negative' }
    return { nextAt: new Date(now.getTime() + request.inMinutes * 60_000), everyMs }
  }
  if (everyMs !== null) return { nextAt: new Date(now.getTime() + everyMs), everyMs }
  return { error: 'give a date, a delay or a period' }
}

/** Where a timer asked at `now` to wait until `at` moves, or why it cannot. */
export function postponed(
  timer: Timer | undefined,
  at: string,
  now: Date,
): Pick<Timer, 'nextAt' | 'movedFrom'> | { readonly error: string } {
  if (timer === undefined) return { error: GONE }
  const to = new Date(at)
  if (Number.isNaN(to.getTime())) return { error: `"${at}" is not an ISO 8601 date` }
  if (to <= now) return { error: 'this moment is already past' }
  if (timer.everyMs === null) return { nextAt: to, movedFrom: null }
  const from = timer.movedFrom ?? timer.nextAt
  const following = new Date(regularAfter(from.getTime(), timer.everyMs, now.getTime()))
  if (to > following)
    return {
      error: `only this time moves, and the one after it comes at ${following.toISOString()}: give a moment no later than that`,
    }
  return { nextAt: to, movedFrom: to.getTime() === from.getTime() ? null : from }
}

export const GONE = 'this timer already fired or was cancelled'
