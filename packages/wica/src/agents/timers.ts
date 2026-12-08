// When timers fire. Pure: the time comes in with each call.

import type { Timer } from './port.ts'

/** The shortest period of a repeating timer, so an agent cannot wake itself in a tight loop. */
export const MIN_PERIOD_MS = 60_000

/**
 * What a due timer does at `now`: it fires once, whatever the number of times it missed, and its
 * next firing is the first one after `now`, or none for a timer that fires once.
 */
export function firing(
  timer: Timer,
  now: Date,
): { readonly missed: number; readonly next: Date | null } | null {
  const due = timer.nextAt.getTime()
  const at = now.getTime()
  if (due > at) return null
  if (timer.everyMs === null) return { missed: 0, next: null }
  const missed = Math.floor((at - due) / timer.everyMs)
  return { missed, next: new Date(due + (missed + 1) * timer.everyMs) }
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
