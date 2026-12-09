// What the person spent on models this month, for the meter of the rail and the hall (the
// wica-interface skill, "Costs"), as Wica tells each person their own: for their own work, or for
// the organization they are in.

import type { OwnSpendingView } from '@workers-intelligence-commons/wica-client'

/** US dollars spent since `since`, the start of the month, and the limit, `null` for none. */
export type MonthCost = OwnSpendingView

const dollars = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

/** An amount as the meter writes it, such as "$18.40". */
export const amount = (value: number) => dollars.format(value)

/** The month the amounts count from, such as "December". */
export const monthOf = (since: string) =>
  new Date(since).toLocaleDateString('en-GB', { month: 'long', timeZone: 'UTC' })

/** How full the month is, from 0 to 1; `null` without a limit. */
export const share = (cost: MonthCost): number | null =>
  cost.limit === null || cost.limit <= 0 ? null : Math.min(1, cost.spent / cost.limit)

/** What the meter says, as its tooltip and accessible name. */
export const costSentence = (cost: MonthCost) =>
  cost.limit === null
    ? `${monthOf(cost.since)}: ${amount(cost.spent)} spent on models`
    : `${monthOf(cost.since)}: ${amount(cost.spent)} of your ${amount(cost.limit)} limit`

/** What the details of the meter say under the amount: nothing spent yet, or what it counts. */
export function costNote(cost: MonthCost): string {
  if (cost.spent === 0)
    return cost.limit === null
      ? 'Nothing spent on models yet this month. No limit is set.'
      : 'Nothing spent on models yet this month.'
  return cost.limit === null
    ? 'Spent on models this month. No limit is set.'
    : 'Spent on models this month, against your limit.'
}
