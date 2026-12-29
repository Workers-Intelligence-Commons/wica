// What was spent, in the words and the numbers of the page (the wica-interface skill, "Costs"): the
// amounts, the days a period holds and the bars they make. Pure.

import type {
  KeySpendingView,
  OwnSpendingView,
  PricesView,
  SpendingLimitView,
  SpentDayView,
  SpentUse,
  SpentView,
} from '@workers-intelligence-commons/wica-client/api'
import { count, dates, dollars, numbers } from '../language/format.ts'
import { say, shownLanguage } from '../language/i18n.ts'

const cents = dollars()
const whole = dollars({ maximumFractionDigits: 0 })
/** A small amount to two digits that say something, such as "$0.0004". */
const small = dollars({ minimumFractionDigits: 0, maximumSignificantDigits: 2 })

/** An amount, such as "$18.40". What is less than a cent is never written as nothing. */
export const amount = (value: number) =>
  value > 0 && value < 0.005 ? say('spending:underCent') : cents(value)

/** The same where few letters fit, such as on the rail: "$0.40", then "$18". */
export const shortAmount = (value: number) =>
  value > 0 && value < 0.005
    ? say('spending:underCentShort')
    : value < 10
      ? cents(value)
      : value < 10_000
        ? whole(Math.round(value))
        : say('spending:thousands', { amount: count(Math.round(value / 1000)) })

/**
 * What a text with a plural takes: the number that chooses its form, and the same as it is written.
 * French has a form of its own for whole millions, which no text here needs.
 */
export const counted = (value: number, number = count(value)) => ({
  count: Math.min(value, 2),
  number,
})

export const replies = (value: number) => say('spending:replies', counted(value))

const compacted = numbers({ notation: 'compact', maximumFractionDigits: 1 })
/** A long number in a few letters, such as "12.3K", whose letters are capitals in English. */
const compact = (value: number) =>
  shownLanguage() === 'en' ? compacted(value).toUpperCase() : compacted(value)
export const tokens = (value: number) =>
  say('spending:tokens', counted(value, value < 10_000 ? count(value) : compact(value)))

/** What some calls used, in the word of what they were for, those of the voice in its own units. */
export const units = (
  { calls, tokens: used, seconds = 0, characters = 0 }: SpentView,
  searches = false,
) =>
  [
    ...(seconds + characters > 0 && used === 0
      ? []
      : [searches ? say('spending:searches', counted(calls)) : replies(calls), tokens(used)]),
    ...(seconds === 0 ? [] : [say('spending:dictated', counted(Math.ceil(seconds / 60)))]),
    ...(characters === 0 ? [] : [say('spending:readAloud', counted(characters))]),
  ].join(', ')

/** An amount, beside the replies it does not hold. */
const withUnknown = (paid: number, unknown: number) =>
  say('spending:andUnknown', { amount: amount(paid), replies: replies(unknown) })

/** What some calls cost, where a subscription and an unknown price are never an amount. */
export function costWords(spent: SpentView, subscription: boolean): string {
  if (subscription) return say('spending:included')
  if (spent.unknown === 0) return amount(spent.spent)
  if (spent.unknown === spent.calls) return say('spending:priceUnknown')
  return withUnknown(spent.spent, spent.unknown)
}

const long = dates({ day: 'numeric', month: 'long', timeZone: 'UTC' })
const short = dates({ day: 'numeric', month: 'short', timeZone: 'UTC' })
const at = (day: string) => new Date(`${day}T00:00:00Z`)
export const dayLong = (day: string) => long(at(day))
export const dayShort = (day: string) => short(at(day))

const DAY_MS = 86_400_000
const plus = (day: string, by: number) =>
  new Date(at(day).getTime() + by * DAY_MS).toISOString().slice(0, 10)

export type PeriodName = 'month' | 'last' | 'days30' | 'days90' | 'year'
export const periods = (): readonly { readonly value: PeriodName; readonly label: string }[] => [
  { value: 'month', label: say('spending:thisMonth') },
  { value: 'last', label: say('spending:lastMonth') },
  { value: 'days30', label: say('spending:days30') },
  { value: 'days90', label: say('spending:days90') },
  { value: 'year', label: say('spending:months12') },
]

/** The first day and the last one of a period, for someone whose day is `today`. */
export function periodDays(
  name: PeriodName,
  today: string,
): { readonly from: string; readonly to: string } {
  const month = `${today.slice(0, 8)}01`
  switch (name) {
    case 'month':
      return { from: month, to: today }
    case 'last': {
      const to = plus(month, -1)
      return { from: `${to.slice(0, 8)}01`, to }
    }
    case 'days30':
      return { from: plus(today, -29), to: today }
    case 'days90':
      return { from: plus(today, -89), to: today }
    case 'year':
      return { from: plus(today, -364), to: today }
  }
}

/** The zone of this device, and the day it is there. */
export const zoneHere = () => new Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
export const dayIn = (zone: string, now = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now)

export type Unit = 'dollars' | 'tokens'
/** One bar: a day, or a week where days would be too thin to see. */
export type Bar = {
  readonly from: string
  readonly to: string
  readonly paid: number
  /** What a subscription covered, in tokens; it is no money. */
  readonly included: number
  readonly spent: SpentView
}

const NOTHING: SpentView = { spent: 0, tokens: 0, calls: 0, unknown: 0, estimates: 0 }
const add = (a: SpentView, b: SpentView): SpentView => ({
  spent: a.spent + b.spent,
  tokens: a.tokens + b.tokens,
  calls: a.calls + b.calls,
  unknown: a.unknown + b.unknown,
  estimates: a.estimates + b.estimates,
})

/** The bars of a chart from its first day to its last one, `most` of them at most. */
export function barsOf(
  keys: readonly Pick<KeySpendingView, 'subscription' | 'days'>[],
  { from, to }: { readonly from: string; readonly to: string },
  unit: Unit,
  most: number,
): readonly Bar[] {
  const length = Math.round((at(to).getTime() - at(from).getTime()) / DAY_MS) + 1
  const width = length <= most ? 1 : Math.max(7, Math.ceil(length / most))
  const bars = Array.from({ length: Math.ceil(length / width) }, (_, i) => ({
    from: plus(from, i * width),
    to: plus(from, Math.min(length, (i + 1) * width) - 1),
    paid: 0,
    included: 0,
    spent: NOTHING,
  }))
  const each = (days: readonly SpentDayView[], subscription: boolean) => {
    for (const day of days) {
      const bar = bars[Math.floor((at(day.day).getTime() - at(from).getTime()) / DAY_MS / width)]
      if (bar === undefined) continue
      bar.spent = add(bar.spent, day)
      if (unit === 'dollars') bar.paid += day.spent
      else if (subscription) bar.included += day.tokens
      else bar.paid += day.tokens
    }
  }
  for (const { days, subscription } of keys) each(days, subscription)
  return bars
}

/** The lines a chart is read against: 0, and up to four round steps that hold the highest bar. */
export function stepsOf(highest: number): readonly number[] {
  if (highest <= 0) return [0]
  const rough = highest / 3
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = size * ([1, 2, 5, 10].find((it) => it * size >= rough) ?? 10)
  return Array.from({ length: Math.ceil(highest / step - 1e-9) + 1 }, (_, i) => i * step)
}

/** A step of the chart as its line is marked. */
export const stepWords = (value: number, unit: Unit) =>
  unit === 'tokens'
    ? compact(value)
    : value > 0 && value < 0.1
      ? small(value)
      : value < 100 && !Number.isInteger(value)
        ? cents(value)
        : say('spending:dollarsShort', { amount: compact(value) })

export const barDays = ({ from, to }: Pick<Bar, 'from' | 'to'>) =>
  from === to ? dayLong(from) : say('spending:fromTo', { from: dayLong(from), to: dayLong(to) })

/** What a bar holds, said whole. */
export function barWords(bar: Bar, unit: Unit): string {
  const { spent } = bar
  const days = barDays(bar)
  if (spent.calls === 0) return say('spending:barNothing', { days })
  if (unit === 'dollars') {
    const what = spent.unknown > 0 ? withUnknown(bar.paid, spent.unknown) : amount(bar.paid)
    return say('spending:barHolds', { days, what })
  }
  const used = tokens(bar.paid + bar.included)
  if (bar.included <= 0) return say('spending:barHolds', { days, what: used })
  return bar.paid > 0
    ? say('spending:barSomeIncluded', { days, tokens: used, included: tokens(bar.included) })
    : say('spending:barIncluded', { days, tokens: used })
}

const USES: Readonly<Record<SpentUse, () => string>> = {
  wicamarade: () => say('spending:forWicamarade'),
  question: () => say('spending:forQuestion'),
  house: () => say('spending:forHouse'),
  newcomer: () => say('spending:forNewcomer'),
  trial: () => say('spending:forTrial'),
  voice: () => say('spending:forVoice'),
  erased: () => say('spending:forErased'),
  others: () => say('spending:forOthers'),
}
/** What some calls were for. */
export const purposeWords = ({ use, name }: KeySpendingView['uses'][number]) => name ?? USES[use]()

const monthLong = dates({ month: 'long' })
/** The month the amounts count from, such as "December". */
export const monthOf = (since: string) => monthLong(new Date(since))

const again = dates({ day: 'numeric', month: 'long' })
/** Whose limit it is, and when it starts again. */
export function limitWords(limit: SpendingLimitView): string {
  const { kind, name, own } = limit
  const [spent, most] = [amount(limit.spent), amount(limit.limit)]
  if (kind === 'bank')
    return say('spending:limitBank', {
      name,
      left: amount(Math.max(0, limit.limit - limit.spent)),
    })
  const said = own
    ? say('spending:limitOwn', { spent, most, name })
    : say('spending:limitEveryone', { most, name })
  if (limit.again === null) return said
  return `${said} ${say('spending:startsAgain', { date: again(new Date(limit.again)) })}`
}

/** The limit that ends first, `null` with none. */
export const tightest = (limits: readonly SpendingLimitView[]): SpendingLimitView | null =>
  limits.toSorted((a, b) => fullness(b) - fullness(a))[0] ?? null
/** How full a limit is, from 0 to 1. */
export const fullness = ({ spent, limit }: Pick<SpendingLimitView, 'spent' | 'limit'>) =>
  limit <= 0 ? 1 : Math.min(1, spent / limit)

/** What the meter says on hover and to a screen reader. */
export function meterWords(view: OwnSpendingView): string {
  const month = monthOf(view.since)
  if (view.unknown === 0) return say('spending:meterSpent', { month, amount: amount(view.spent) })
  const unknown = replies(view.unknown)
  return view.spent === 0
    ? say('spending:meterUnknown', { month, replies: unknown })
    : say('spending:meterSpentUnknown', { month, amount: amount(view.spent), replies: unknown })
}

/**
 * Whether a price may be the dollar Wica once wrote for a model whose price nobody gave: nothing
 * tells it from a dollar someone chose.
 */
export const maybeInvented = (prices: PricesView | null | undefined): boolean =>
  prices != null &&
  [prices.input, prices.output, prices.cacheRead, prices.cacheWrite].every((it) => it === 1)

export type Meter = {
  readonly title: string
  readonly amount: string
  /** The few letters of the rail. */
  readonly short: string
  /** How full its bar is, and whether that is nearly the end; `null` without a bar. */
  readonly bar: { readonly full: number; readonly high: boolean } | null
}

/**
 * What the meter shows. A bar never stands beside an amount it does not measure: a bank, or the key
 * of this Wica, pays apart from what the person's own keys spend. Someone who spent nothing of their
 * own reads what is left for them instead, on a bar that empties.
 */
export function meterOf(view: OwnSpendingView): Meter {
  const { spent, unknown } = view
  const limit = tightest(view.limits)
  if (limit !== null && limit.kind !== 'organization' && spent === 0 && unknown === 0) {
    const left = Math.max(0, limit.limit - limit.spent)
    return {
      title: say('spending:leftIn', { name: limit.name }),
      amount: amount(left),
      short: say('spending:left', { amount: shortAmount(left) }),
      bar: { full: 1 - fullness(limit), high: false },
    }
  }
  const own = tightest(view.limits.filter(({ kind }) => kind === 'organization'))
  const full = own === null ? 0 : fullness(own)
  // An unknown price is never shown as nothing.
  const nameless = spent === 0 && unknown > 0
  return {
    title: say('spending:spentIn', { month: monthOf(view.since) }),
    amount: nameless ? say('spending:priceUnknown') : amount(spent),
    short: nameless ? say('spending:priceUnknownShort') : shortAmount(spent),
    bar: own === null ? null : { full, high: full >= 0.9 },
  }
}
