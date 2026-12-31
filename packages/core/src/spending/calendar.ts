// The days and the months of a person (ADR 0088), which follow the time zone of their page.

import { Refusal } from '../refusal.ts'

const no = (reason: string) => new Refusal('InvalidRequest', reason)

/** The most days one page asks for: a year, and the days around it. */
const DAYS_MAX = 400
const DAY_MS = 86_400_000

const isZone = (zone: string): boolean => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: zone }).format() !== ''
  } catch {
    return false
  }
}

const formats = new Map<string, Intl.DateTimeFormat>()
const formatOf = (zone: string) => {
  const known = formats.get(zone)
  if (known) return known
  const made = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  })
  formats.set(zone, made)
  return made
}

/** The clock of the zone at a moment, as if it were the one of UTC. */
function clockAt(at: number, zone: string): number {
  const part = new Map(
    formatOf(zone)
      .formatToParts(at)
      .map(({ type, value }) => [type, value]),
  )
  const read = (type: Intl.DateTimeFormatPartTypes) => Number(part.get(type))
  return Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  )
}

/** A day as `2026-12-29`, by its number of days since 1970. */
export const dayText = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10)

/** When a day begins in the zone, the first moment its clock shows when it skips midnight. */
export function startOf(day: number, zone: string): Date {
  const wanted = day * DAY_MS
  let at = wanted
  for (let tries = 0; tries < 3; tries++) at += wanted - clockAt(at, zone)
  // The clocks went forward over midnight: the day begins when they did.
  while (clockAt(at, zone) < wanted) at += 15 * 60_000
  return new Date(at)
}

export const dayAt = (at: Date, zone: string): number =>
  Math.floor(clockAt(at.getTime(), zone) / DAY_MS)

const readDay = (value: unknown): number | null => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return null
  const at = Date.parse(`${value}T00:00:00Z`)
  return Number.isNaN(at) || dayText(at / DAY_MS) !== value ? null : at / DAY_MS
}

export type Period = {
  readonly zone: string
  /** The first day and the last one, by their number. */
  readonly first: number
  readonly last: number
  /** When each day begins, then when the last one ends. */
  readonly days: readonly Date[]
  /** When the month under way began. */
  readonly month: Date
}

const daysFrom = (first: number, last: number, zone: string): readonly Date[] =>
  Array.from({ length: last - first + 2 }, (_, i) => startOf(first + i, zone))

/** The days a call asks for in its zone: the month under way when it says none. */
export function periodOf(
  {
    from,
    to,
    zone = 'UTC',
  }: { readonly from?: unknown; readonly to?: unknown; readonly zone?: unknown },
  now: Date,
): Period | Refusal {
  if (typeof zone !== 'string' || !isZone(zone))
    return no('`zone` is the name of a time zone, such as Europe/Paris.')
  const today = dayAt(now, zone)
  const monthDay = today - (new Date(today * DAY_MS).getUTCDate() - 1)
  const first = from === undefined ? monthDay : readDay(from)
  const last = to === undefined ? today : readDay(to)
  if (first === null || last === null) return no('A day is written as 2026-12-29.')
  if (last < first) return no('`from` comes after `to`.')
  if (last - first >= DAYS_MAX) return no(`Ask for ${DAYS_MAX} days at most.`)
  return { zone, first, last, days: daysFrom(first, last, zone), month: startOf(monthDay, zone) }
}
