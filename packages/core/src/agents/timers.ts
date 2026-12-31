// When timers fire. Pure: the time comes in with each call.

import { type PostponeTimerBody, regularAfter } from '@workers-intelligence-commons/wica-client/api'
import { calledTool, isCall } from '@workers-intelligence-commons/wica-client/api'
import type { Item } from '@workers-intelligence-commons/harness'
import { UNKNOWN_ASKER } from '../authz/port.ts'
import { turnStart } from './silence.ts'
import type { AgentFailure, Timer } from './port.ts'

/** The tool by which an agent ends one of its timers or checks. */
export const CANCEL_TIMER = 'cancel_timer'

/** The shortest period of a repeating timer, so an agent cannot wake itself in a tight loop. */
export const MIN_PERIOD_MS = 60_000

/** How long a cancelled timer can be put back. */
export const CANCELLED_KEPT_MS = 86_400_000
/** The moment since which what was cancelled can still be put back at `now`. */
export const keptSince = (now: Date) => new Date(now.getTime() - CANCELLED_KEPT_MS)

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

/**
 * The one person, besides the agent's owner, for whom a timer or a check that these people ask for
 * goes on later, and with whose access it ends (ADR 0082); `null` for the owner's own. `read` are
 * those whose words were only read before: they ask for nothing, and the rights of nobody else go
 * into something that lasts while those words count.
 */
export function askerOfLater(
  askers: readonly string[] = [],
  read: readonly string[] = [],
  /** How the refusal names those of `read`. */
  who = 'someone else',
  /** What the turn cancelled already, as `cancelledIn` says it. */
  cancelled = '',
  /** Whether a timer that repeats began the turn, which is then refused again each time it fires. */
  repeats = false,
): { readonly askedBy: string | null } | { readonly error: string } {
  if (askers.some((id) => read.includes(id)))
    return {
      error: repeats
        ? `words of ${who}, which you read in this turn, count for it, and what goes on later is asked by one person alone. It is refused each time this timer fires and you go in this order: at its next time, make this call before the one that reads those words. Answer now: say that nothing was set and why, and that you make this call first from the next time on.${cancelled}`
        : `words of ${who}, which you read since your last answer, count for this turn, and what goes on later is asked by one person alone. Answer now: say that nothing was set and why, and that it works once whoever wants it asks you again in a new message. When they do, act on what you read already: reading those words again first would have it refused again.${cancelled}`,
    }
  const [askedBy = null, another] = askers
  if (another !== undefined)
    return {
      error: `several people asked for this turn, and what goes on later is asked by one of them. Whoever wants it asks you for it in a message of their own.${cancelled}`,
    }
  if (askedBy === UNKNOWN_ASKER)
    return {
      error: `nothing says who asked for it. Whoever wants it asks you for it in a message of their own.${cancelled}`,
    }
  return { askedBy }
}

/**
 * What the turn that ends `items` cancelled of the agent's timers and checks, for the refusal of the
 * one that was to take their place: the person would otherwise take the old one to be there still.
 */
export function cancelledIn(items: readonly Item[]): string {
  const turn = items.slice(turnStart(items) + 1)
  const ended = new Set(
    turn.flatMap((item) =>
      item.kind === 'tool_result' && item.isError !== true ? [item.callId] : [],
    ),
  )
  const ids = turn.flatMap((item) => {
    if (!isCall(item) || !ended.has(item.callId)) return []
    const { tool, input } = calledTool(item.tool, item.input)
    const { id, timer } = (input ?? {}) as { readonly id?: unknown; readonly timer?: unknown }
    const named = tool === CANCEL_TIMER ? id : tool === 'cancel_agent_timer' ? timer : undefined
    return typeof named === 'string' ? [named] : []
  })
  return ids.length === 0
    ? ''
    : ` You cancelled ${ids.join(', ')} already in this turn, and this call put nothing in its place. Unless another call of this turn did, say so too, with what it was for and when it was due.`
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

/** Where a timer asked at `now` to wait until `at` instead of `from` moves, or why it cannot. */
export function postponed(
  timer: Timer | undefined,
  { from, at }: PostponeTimerBody,
  now: Date,
):
  | Pick<Timer, 'nextAt' | 'movedFrom'>
  | Extract<AgentFailure, { readonly _tag: 'InvalidTimer' | 'TimerMoved' }> {
  if (timer === undefined) return invalid('this timer already fired or was cancelled')
  const to = new Date(at)
  for (const [date, said] of [
    [new Date(from), from],
    [to, at],
  ] as const)
    if (Number.isNaN(date.getTime())) return invalid(`"${said}" is not an ISO 8601 date`)
  if (Date.parse(from) !== timer.nextAt.getTime())
    return {
      _tag: 'TimerMoved',
      reason: `this timer no longer waits for ${from}: it fires next at ${timer.nextAt.toISOString()}`,
    }
  const past = 'this moment is already past'
  if (timer.everyMs === null) return to > now ? { nextAt: to, movedFrom: null } : invalid(past)
  const first = timer.movedFrom ?? timer.nextAt
  const following = new Date(regularAfter(first.getTime(), timer.everyMs, now.getTime()))
  // People choose to the minute, and two firings within one would be the same time twice.
  if (minuteOf(to) === minuteOf(following)) return { nextAt: following, movedFrom: first }
  if (to <= now) return invalid(past)
  if (to > following)
    return invalid(
      `only this time moves, and the one after it comes at ${following.toISOString()}: give a moment no later than that`,
    )
  return { nextAt: to, movedFrom: to.getTime() === first.getTime() ? null : first }
}

const invalid = (reason: string) => ({ _tag: 'InvalidTimer', reason }) as const

const minuteOf = (at: Date) => Math.floor(at.getTime() / 60_000)
