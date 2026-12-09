// What the person spent on models this month, for the meter of the rail and the hall (the
// wica-interface skill, "Costs"). Wica tells a person what they spent only through the usage
// limits its administrators read: the instance's, or an organization's. The meter shows the
// person's own line when one of them is open to the person, and nothing otherwise.

import type {
  InstanceLimitsView,
  OrganizationLimitsView,
} from '@workers-intelligence-commons/wica-client'

export type MonthCost = {
  /** US dollars spent since `since`. */
  readonly spent: number
  /** The most the person may spend this month, `null` for no limit. */
  readonly limit: number | null
  /** An ISO 8601 date: the start of the month. */
  readonly since: string
}

/** The person's line among the usage limits that are open to them, the instance's first. */
export function monthCost(
  personId: string,
  instance: InstanceLimitsView | null,
  organizations: readonly OrganizationLimitsView[],
): MonthCost | null {
  const own = instance?.people.find((p) => p.personId === personId)
  if (instance && own) return { spent: own.spent, limit: own.limit, since: instance.since }
  for (const organization of organizations) {
    const member = organization.members.find((m) => m.personId === personId)
    if (member) return { spent: member.spent, limit: member.limit, since: organization.since }
  }
  return null
}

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
