// What the paper calendar of a room says (the wica-interface skill, "Wica is rooms you move
// through"): when a Wicamarade wakes next, how often, what a later moment could be, and which lines
// its window shows while it is open. Pure.

import type { CheckRow, TimerRow } from '@workers-intelligence-commons/wica-client'
import { type CheckView, regularAfter } from '@workers-intelligence-commons/wica-client/api'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR
/** What came due wakes the Wicamarade within moments; after that, something holds it back. */
const MOMENTS = 2 * MINUTE

const midnight = (at: Date) => new Date(at.getFullYear(), at.getMonth(), at.getDate())

/** The days from `now` to `at` on a wall calendar, whatever the hours or a change of clocks. */
const daysBetween = (now: Date, at: Date) =>
  Math.round((midnight(at).getTime() - midnight(now).getTime()) / DAY)

function dayWords(at: Date, now: Date): string {
  const days = daysBetween(now, at)
  if (days === 0) return 'today'
  if (days === 1) return 'tomorrow'
  if (days === -1) return 'yesterday'
  if (days > 1 && days < 7) return at.toLocaleDateString('en-GB', { weekday: 'long' })
  return at.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    // The year is said once the same day could be meant in another one.
    ...(Math.abs(days) < 300 ? {} : { year: 'numeric' }),
  })
}

/** A moment as a person says it, such as "tomorrow, 8:00". */
export const momentWords = (at: Date, now: Date) =>
  `${dayWords(at, now)}, ${at.getHours()}:${String(at.getMinutes()).padStart(2, '0')}`

/** When something planned wakes: its moment, unless that has come. */
export function whenWords(at: Date, now: Date): string {
  const late = now.getTime() - at.getTime()
  if (late >= 0 && late < MOMENTS) return 'now'
  const said = momentWords(at, now)
  return late > 0 ? `waiting since ${said}` : said
}

/** When a stopped line would have woken it; once that has passed, putting it back wakes it now. */
export const wasWords = (at: Date, now: Date) =>
  at > now ? `it was ${whenWords(at, now)}` : 'its time has passed, so putting it back wakes it now'

/** The page of a paper calendar for the day of `at`. */
export const calendarPage = (at: Date) => ({
  month: at.toLocaleDateString('en-GB', { month: 'short' }),
  day: String(at.getDate()),
})

const every = (count: number, unit: string) =>
  count === 1 ? `every ${unit}` : `every ${count} ${unit}s`

/** Whether it repeats, such as "every day". */
export function repeatWords(everyMs: number | null): string {
  if (everyMs === null) return 'once'
  for (const [length, unit] of [
    [7 * DAY, 'week'],
    [DAY, 'day'],
    [HOUR, 'hour'],
  ] as const)
    if (everyMs % length === 0) return every(everyMs / length, unit)
  return every(Math.max(1, Math.round(everyMs / MINUTE)), 'minute')
}

export type Choice = { readonly label: string; readonly at: Date }

/** The time after the next one of what repeats, the latest the next one can move to; else `null`. */
export const followingOf = (
  row: Pick<TimerRow, 'nextAt' | 'everyMs' | 'movedFrom'>,
  now: Date,
): Date | null =>
  row.everyMs === null
    ? null
    : new Date(regularAfter(Date.parse(row.movedFrom ?? row.nextAt), row.everyMs, now.getTime()))

/**
 * The later moments offered: from when it was planned, or from now once that has passed. What
 * repeats is offered those before its `following` time, then that time itself.
 */
export function laterChoices(
  at: Date,
  now: Date,
  following: Date | null = null,
): readonly Choice[] {
  const from = at > now ? at : now
  // A day later is the same time the next day, also when the clocks change in between.
  const days = (count: number) => {
    const later = new Date(from)
    later.setDate(later.getDate() + count)
    return later
  }
  const choices = [
    { label: 'One hour later', at: new Date(from.getTime() + HOUR) },
    { label: 'One day later', at: days(1) },
    { label: 'One week later', at: days(7) },
  ]
  if (following === null) return choices
  return [
    ...choices.filter((choice) => choice.at < following),
    ...(at < following ? [{ label: 'With the next one', at: following }] : []),
  ]
}

const two = (n: number) => String(n).padStart(2, '0')

/** `at` as the browser's field for a date and a time writes it, in the person's own time. */
export function fieldValue(at: Date): string {
  return `${String(at.getFullYear()).padStart(4, '0')}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}`
}

/** A line of the window: something planned, or something watched for with a script (ADR 0072). */
export type PlannedRow = TimerRow | CheckRow
export const isCheck = (row: PlannedRow): row is CheckRow => 'state' in row

/** What a check is doing; `paused` while its Wicamarade is, whose checks wait with it. */
export function watchWords(state: CheckRow['state'], paused: boolean): string {
  if (state === 'stopped') return 'no longer watching'
  if (state === 'waiting') return 'waiting for your agreement'
  return paused ? 'not watching during the break' : 'watching'
}

/** The beginning of a text, for a line that only has room for a sentence. */
export const short = (text: string, most = 60) =>
  text.length > most ? `${text.slice(0, most - 3).trimEnd()}…` : text

/**
 * When a check last looked and what it answered; `undefined` until Wica said so. A failure is said
 * without its text, which is about the script and is one press further.
 */
export function lookWords(
  last: CheckView['last'] | undefined,
  now: Date,
  /** Whether it stopped, after which its Wicamarade is woken. */
  stopped: boolean,
  name: string,
): string {
  if (last === undefined) return ''
  if (last === null) return 'It has not finished looking yet.'
  const when = `Last looked ${momentWords(new Date(last.at), now)}`
  const said = short((last.text ?? '').replaceAll(/\s+/gu, ' ').trim(), 200)
  if (last.answer === 'no') return `${when}: nothing new.`
  if (last.answer === 'yes') return `${when}, and found: “${said}”`
  return `${when}, and that failed. ${stopped ? `It has stopped, and ${name} was woken to repair it.` : 'It will look again.'}`
}

/** The wake-up the paper shows: none while a check waits for the person, which matters more. */
export const onPaper = (rows: readonly PlannedRow[]): TimerRow | undefined =>
  rows.some((row) => isCheck(row) && row.state === 'waiting')
    ? undefined
    : rows.find((row): row is TimerRow => !isCheck(row))

/** Where a line belongs. Pausing a channel does not hold what is planned in it. */
export const placeWords = (title: string, paused: boolean): string =>
  paused ? `${title}, which is paused, though this goes on` : title

/** What the calendar says when nothing has a date, because its Wicamarade only watches. */
export function watchingWords(checks: readonly CheckRow[], paused: boolean): string {
  if (checks.some(({ state }) => state === 'waiting')) return 'waits for you'
  if (checks.every(({ state }) => state === 'stopped')) return 'watch stopped'
  return paused ? 'on a break' : 'watching'
}

/** What tells a timer from the others, in a window that also shows those of its channels. */
export const lineKey = (row: Pick<TimerRow, 'conversationId' | 'id'>) =>
  `${row.conversationId}/${row.id}`

/**
 * What the person stopped in the open window, or put back: its line stays until the server's list
 * has caught up, and a stopped one as long as the window is open. While `stopping` or `returning`,
 * the server has not answered yet.
 */
export type Taken = {
  readonly row: PlannedRow
  readonly state: 'stopping' | 'stopped' | 'returning' | 'back'
  /** Whether the server's list was seen without it, so that finding it there again means it is back. */
  readonly left: boolean
}

/** What is still held of `taken` once the server's list is `rows`; the same map when nothing moved. */
export function caughtUp(
  taken: ReadonlyMap<string, Taken>,
  rows: readonly PlannedRow[],
): ReadonlyMap<string, Taken> {
  const planned = new Set(rows.map(lineKey))
  let changed = false
  const kept = new Map<string, Taken>()
  for (const [key, one] of taken) {
    const back = planned.has(key) && (one.state === 'back' || one.left)
    const left = one.left || !planned.has(key)
    changed ||= back || left !== one.left
    if (!back) kept.set(key, left === one.left ? one : { ...one, left })
  }
  return changed ? kept : taken
}

/**
 * A line the person moved in the open window, as the server answered: the list follows a little
 * later, and until then still shows one of the times `left` behind.
 */
export type Moved = { readonly row: TimerRow; readonly left: readonly string[] }

/** What `row` is once its next time is `nextAt`; `before` is what was already held of it. */
export function movedTo(row: TimerRow, nextAt: string, before: Moved | undefined): Moved {
  const { movedFrom, ...rest } = row
  const first = movedFrom ?? row.nextAt
  return {
    row: {
      ...rest,
      nextAt,
      ...(row.everyMs === null || first === nextAt ? {} : { movedFrom: first }),
    },
    left: [...(before?.left ?? []), row.nextAt].filter((time) => time !== nextAt),
  }
}

/** What is still held of `moved` once the server's list is `rows`; the same map when nothing is over. */
export function followed(
  moved: ReadonlyMap<string, Moved>,
  rows: readonly TimerRow[],
): ReadonlyMap<string, Moved> {
  const listed = new Map(rows.map((row) => [lineKey(row), row.nextAt]))
  const kept = [...moved].filter(([key, { left }]) => left.includes(listed.get(key) ?? ''))
  return kept.length === moved.size ? moved : new Map(kept)
}

export type Line = { readonly key: string; readonly row: PlannedRow; readonly stopped: boolean }

/** What orders the lines: the text of a date comes before `~`. */
const momentOf = (row: PlannedRow) => (isCheck(row) ? '~' : row.nextAt)

/**
 * The lines of the open window. A line keeps its place while its moment changes, so that nothing
 * moves under the hand of the person; a new one goes before the first that wakes later. What is
 * watched for has no moment to wait for, so it comes after what has one.
 */
export function linesOf(
  order: readonly string[],
  rows: readonly PlannedRow[],
  taken: ReadonlyMap<string, Taken>,
): readonly Line[] {
  const found = new Map<string, Line>()
  for (const [key, { row, state }] of taken) found.set(key, { key, row, stopped: state !== 'back' })
  for (const row of rows) {
    const key = lineKey(row)
    if (found.get(key)?.stopped !== true) found.set(key, { key, row, stopped: false })
  }
  const lines = order.flatMap((key) => found.get(key) ?? [])
  const fresh = [...found.values()]
    .filter(({ key }) => !order.includes(key))
    .toSorted((a, b) => momentOf(a.row).localeCompare(momentOf(b.row)))
  for (const line of fresh) {
    const at = lines.findIndex(({ row }) => momentOf(row) > momentOf(line.row))
    lines.splice(at === -1 ? lines.length : at, 0, line)
  }
  return lines
}
