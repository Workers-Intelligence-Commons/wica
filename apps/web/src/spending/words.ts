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

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** An amount, such as "$18.40". What is less than a cent is never written as nothing. */
export const amount = (value: number) =>
  value > 0 && value < 0.005 ? 'under $0.01' : dollars.format(value)

/** The same where few letters fit, such as on the rail: "$0.40", then "$18". */
export const shortAmount = (value: number) =>
  value > 0 && value < 0.005
    ? '<$0.01'
    : value < 10
      ? dollars.format(value)
      : value < 10_000
        ? `$${Math.round(value).toLocaleString('en-US')}`
        : `$${Math.round(value / 1000).toLocaleString('en-US')}k`

const some = (count: number, one: string, many = `${one}s`) =>
  `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`

const replies = (count: number) => some(count, 'reply', 'replies')

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 })
export const tokens = (count: number) =>
  `${count < 10_000 ? count.toLocaleString('en-US') : compact.format(count)} ${count === 1 ? 'token' : 'tokens'}`

/** What some calls used, in the word of what they were for, those of the voice in its own units. */
export const units = (
  { calls, tokens: used, seconds = 0, characters = 0 }: SpentView,
  searches = false,
) =>
  [
    ...(seconds + characters > 0 && used === 0
      ? []
      : [searches ? some(calls, 'search', 'searches') : replies(calls), tokens(used)]),
    ...(seconds === 0 ? [] : [`${some(Math.ceil(seconds / 60), 'minute')} dictated`]),
    ...(characters === 0 ? [] : [`${some(characters, 'letter')} read aloud`]),
  ].join(', ')

/** What some calls cost, where a subscription and an unknown price are never an amount. */
export function costWords(spent: SpentView, subscription: boolean): string {
  if (subscription) return 'Included in the subscription'
  if (spent.unknown === 0) return amount(spent.spent)
  if (spent.unknown === spent.calls) return 'Price unknown'
  return `${amount(spent.spent)}, and ${replies(spent.unknown)} at an unknown price`
}

const long = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' })
const short = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const at = (day: string) => new Date(`${day}T00:00:00Z`)
export const dayLong = (day: string) => long.format(at(day))
export const dayShort = (day: string) => short.format(at(day))

const DAY_MS = 86_400_000
const plus = (day: string, by: number) =>
  new Date(at(day).getTime() + by * DAY_MS).toISOString().slice(0, 10)

export const PERIODS = [
  { value: 'month', label: 'This month' },
  { value: 'last', label: 'Last month' },
  { value: 'days30', label: '30 days' },
  { value: 'days90', label: '90 days' },
  { value: 'year', label: '12 months' },
] as const
export type PeriodName = (typeof PERIODS)[number]['value']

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
  const count = Math.round((at(to).getTime() - at(from).getTime()) / DAY_MS) + 1
  const width = count <= most ? 1 : Math.max(7, Math.ceil(count / most))
  const bars = Array.from({ length: Math.ceil(count / width) }, (_, i) => ({
    from: plus(from, i * width),
    to: plus(from, Math.min(count, (i + 1) * width) - 1),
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
    ? compact.format(value)
    : value === 0
      ? '$0'
      : value < 0.1
        ? `$${Number(value.toPrecision(2))}`
        : value < 100 && !Number.isInteger(value)
          ? dollars.format(value)
          : `$${compact.format(value)}`

export const barDays = ({ from, to }: Pick<Bar, 'from' | 'to'>) =>
  from === to ? dayLong(from) : `${dayLong(from)} to ${dayLong(to)}`

/** What a bar holds, said whole. */
export function barWords(bar: Bar, unit: Unit): string {
  const { spent } = bar
  if (spent.calls === 0) return `${barDays(bar)}: nothing`
  if (unit === 'tokens')
    return `${barDays(bar)}: ${tokens(bar.paid + bar.included)}${bar.included > 0 && bar.paid > 0 ? `, ${tokens(bar.included)} of them in a subscription` : bar.included > 0 ? ' in a subscription' : ''}`
  return `${barDays(bar)}: ${amount(bar.paid)}${spent.unknown > 0 ? `, and ${replies(spent.unknown)} at an unknown price` : ''}`
}

const USES: Readonly<Record<SpentUse, string>> = {
  wicamarade: 'A Wicamarade',
  question: 'Quick questions',
  house: 'The house crab',
  newcomer: 'Making new Wicamarades',
  trial: 'Trying a key',
  voice: 'The voice',
  erased: 'Wicamarades you erased',
  others: 'What others asked with theirs',
}
export const useWords = ({ use, name }: KeySpendingView['uses'][number]) => name ?? USES[use]

const monthLong = new Intl.DateTimeFormat('en-GB', { month: 'long' })
/** The month the amounts count from, such as "December". */
export const monthOf = (since: string) => monthLong.format(new Date(since))

const again = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' })
/** Whose limit it is, and when it starts again. */
export function limitWords(limit: SpendingLimitView): string {
  const { kind, name, own } = limit
  const [spent, most] = [amount(limit.spent), amount(limit.limit)]
  if (kind === 'bank')
    return `The bank ${name} has ${amount(Math.max(0, limit.limit - limit.spent))} left for you.`
  const starts =
    limit.again === null ? '' : ` It starts again on ${again.format(new Date(limit.again))}.`
  return own
    ? `You spent ${spent} of the ${most} ${name} gives you each month.${starts}`
    : `Everyone together spent the ${most} ${name} gives each month.${starts}`
}

/** The limit that ends first, `null` with none. */
export const tightest = (limits: readonly SpendingLimitView[]): SpendingLimitView | null =>
  limits.toSorted((a, b) => fullness(b) - fullness(a))[0] ?? null
/** How full a limit is, from 0 to 1. */
export const fullness = ({ spent, limit }: Pick<SpendingLimitView, 'spent' | 'limit'>) =>
  limit <= 0 ? 1 : Math.min(1, spent / limit)

/** What the meter says on hover and to a screen reader. */
export function meterWords(view: OwnSpendingView): string {
  const spent =
    view.unknown === 0
      ? `${amount(view.spent)} spent`
      : view.spent === 0
        ? `${replies(view.unknown)} at an unknown price`
        : `${amount(view.spent)} spent, and ${replies(view.unknown)} at an unknown price`
  return `${monthOf(view.since)}: ${spent}`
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
      title: `Left in ${limit.name}`,
      amount: amount(left),
      short: `${shortAmount(left)} left`,
      bar: { full: 1 - fullness(limit), high: false },
    }
  }
  const own = tightest(view.limits.filter(({ kind }) => kind === 'organization'))
  const full = own === null ? 0 : fullness(own)
  // An unknown price is never shown as nothing.
  const nameless = spent === 0 && unknown > 0
  return {
    title: `Spent in ${monthOf(view.since)}`,
    amount: nameless ? 'Price unknown' : amount(spent),
    short: nameless ? '$?' : shortAmount(spent),
    bar: own === null ? null : { full, high: full >= 0.9 },
  }
}
