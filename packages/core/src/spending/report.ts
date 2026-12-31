// What a key spent, from the rows of the ledger summed by day (ADR 0088). Pure.

import type {
  KeySpendingView,
  SpentOnView,
  SpentUse,
  SpentView,
} from '@workers-intelligence-commons/wica-client/api'
import { dayText } from './calendar.ts'
import { NANO, type SpendingSum } from './port.ts'

export const keyIdOf = ({ provider, kind }: Pick<SpendingSum, 'provider' | 'kind'>): string =>
  kind === 'subscription' ? `${provider}:subscription` : provider

const totals = (sums: readonly SpendingSum[]): SpentView => {
  let [amount, tokens, calls, unknown, estimates, seconds, characters] = [0, 0, 0, 0, 0, 0, 0]
  for (const it of sums) {
    amount += it.amount
    tokens += it.input + it.output + it.cacheRead + it.cacheWrite
    calls += it.calls
    estimates += it.estimates
    seconds += it.seconds
    characters += it.characters
    if (it.kind === 'unknown') unknown += it.calls
  }
  // One division, once everything is added: the sum of the rows and this are the same number.
  return {
    spent: amount / NANO,
    tokens,
    calls,
    unknown,
    estimates,
    ...(seconds === 0 ? {} : { seconds }),
    ...(characters === 0 ? {} : { characters }),
  }
}

const grouped = <K>(
  sums: readonly SpendingSum[],
  by: (sum: SpendingSum) => K,
): ReadonlyMap<K, readonly SpendingSum[]> => {
  const groups = new Map<K, SpendingSum[]>()
  for (const sum of sums) {
    const key = by(sum)
    const group = groups.get(key)
    if (group) group.push(sum)
    else groups.set(key, [sum])
  }
  return groups
}

const spentOn = (sums: readonly SpendingSum[], first: number): SpentOnView => ({
  ...totals(sums),
  days: [...grouped(sums, ({ day }) => day)]
    .toSorted(([a], [b]) => a - b)
    .map(([day, of]) => ({ day: dayText(first + day), ...totals(of) })),
})

const most = (a: SpentView, b: SpentView) => b.spent - a.spent || b.tokens - a.tokens

export type ReportNames = {
  readonly provider: (id: string) => KeySpendingView['provider']
  /** The Wicamarades of the person who reads, by name: no other one is ever named. */
  readonly rooms: ReadonlyMap<string, string>
  readonly people: ReadonlyMap<string, string>
}

/** What a row was for, as the person who reads may know it. */
const useOf =
  (names: ReportNames, reader: string | null) =>
  (sum: SpendingSum): string => {
    if (sum.usedFor !== 'wicamarade') return sum.usedFor
    if (sum.roomId !== null && names.rooms.has(sum.roomId)) return sum.roomId
    return sum.roomId === null &&
      (reader === null || sum.personId === reader || sum.personId === null)
      ? 'erased'
      : 'others'
  }

export function reportOf(
  sums: readonly SpendingSum[],
  options: {
    readonly first: number
    readonly names: ReportNames
    /** The person whose keys these are; `null` for an organization's or the instance's. */
    readonly reader: string | null
    /** The keys that are there now, whether they were used or not. */
    readonly connected: readonly { readonly provider: string; readonly subscription: boolean }[]
  },
): readonly KeySpendingView[] {
  const { first, names, reader } = options
  const keys = new Map(grouped(sums, keyIdOf))
  const connected = new Set(
    options.connected.map(({ provider, subscription }) =>
      keyIdOf({ provider, kind: subscription ? 'subscription' : 'amount' }),
    ),
  )
  for (const id of connected) if (!keys.has(id)) keys.set(id, [])
  return [...keys]
    .map(([id, of]): KeySpendingView => {
      const subscription = id.endsWith(':subscription')
      const provider = subscription ? id.slice(0, -':subscription'.length) : id
      const people = [...grouped(of, ({ personId }) => personId)]
      return {
        id,
        provider: names.provider(provider),
        subscription,
        connected: connected.has(id),
        ...spentOn(of, first),
        models: [...grouped(of, ({ model }) => model)]
          .map(([model, on]) => ({ model, ...spentOn(on, first) }))
          .toSorted(most),
        uses:
          reader === null
            ? []
            : [...grouped(of, useOf(names, reader))]
                .map(([use, on]) => ({
                  id: use,
                  use: (names.rooms.has(use) ? 'wicamarade' : use) as SpentUse,
                  name: names.rooms.get(use) ?? null,
                  ...spentOn(on, first),
                }))
                .toSorted(most),
        people:
          reader !== null && people.every(([personId]) => personId === reader)
            ? []
            : people
                .map(([personId, on]) => ({
                  id: personId,
                  name: personId === null ? null : (names.people.get(personId) ?? null),
                  ...spentOn(on, first),
                }))
                .toSorted(most),
      }
    })
    .toSorted((a, b) => most(a, b) || (a.id < b.id ? -1 : 1))
}
