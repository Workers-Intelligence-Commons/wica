// The month's cost, small, on the rail of every screen and in the hall, with its details one click
// away (the wica-interface skill, "Costs"). Wica gives no cost per day yet, nor the part of it
// that a subscription covers: the details hold what Wica gives, the month's total and its limit.

import type {
  ClientFailure,
  ClientResult,
  InstanceLimitsView,
  OrganizationLimitsView,
} from '@workers-intelligence-commons/wica-client'
import { useResource } from '@workers-intelligence-commons/wica-react'
import { Pressable } from 'react-native'
import { Popover, type PopoverSide } from '../ui/Popover.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { amount, costSentence, type MonthCost, monthCost, monthOf, share } from './cost.ts'

const nothing = <A,>(): ClientResult<A> =>
  Promise.resolve({ ok: false, failure: { _tag: 'UnknownOrganization' } satisfies ClientFailure })

/** The person's cost this month, from the usage limits open to them; `null` when none is. */
export function useMonthCost(personId: string, organizationId: string | null): MonthCost | null {
  const instance = useResource<InstanceLimitsView>((c) => c.instanceLimits())
  const organization = useResource<OrganizationLimitsView>(
    (c) => (organizationId === null ? nothing() : c.organizationLimits(organizationId)),
    organizationId ?? '',
  )
  return monthCost(
    personId,
    instance.state === 'ready' ? instance.value : null,
    organization.state === 'ready' ? [organization.value] : [],
  )
}

/** A bar of how full the month is, in ink, or empty without a limit. */
function Bar(props: { readonly cost: MonthCost; readonly vertical?: boolean }) {
  const full = share(props.cost)
  const length = `${Math.round((full ?? 0) * 100)}%`
  return (
    <WebView style={classes(props.vertical ? 'wica-meter wica-meter-v' : 'wica-meter')} aria-hidden>
      <WebView
        style={[
          classes(
            full !== null && full >= 0.9 ? 'wica-meter-fill wica-meter-high' : 'wica-meter-fill',
          ),
          props.vertical ? { height: length } : { width: length },
        ]}
      />
    </WebView>
  )
}

/** What the month cost, as the details of a meter show it. */
function Details(props: { readonly cost: MonthCost }) {
  const { cost } = props
  return (
    <WebView style={classes('wica-cost-details')}>
      <WebText style={classes('wica-cost-month')}>{monthOf(cost.since)}</WebText>
      <WebText style={classes('wica-cost-amount')}>
        {amount(cost.spent)}
        {cost.limit === null ? null : (
          <WebText style={classes('wica-cost-of')}> of {amount(cost.limit)}</WebText>
        )}
      </WebText>
      <Bar cost={cost} />
      <WebText style={classes('wica-cost-note')}>
        {cost.limit === null
          ? 'Spent on models this month. No limit is set.'
          : 'Spent on models this month, against your limit.'}
      </WebText>
    </WebView>
  )
}

/** A meter that opens its details on a click. `look`: the rail's small one, or the hall's. */
export function CostMeter(props: {
  readonly cost: MonthCost
  readonly look: 'rail' | 'hall'
  readonly side?: PopoverSide
}) {
  const { cost } = props
  const sentence = costSentence(cost)
  return (
    <Popover
      label={`Cost of ${monthOf(cost.since)}`}
      side={props.side ?? 'right'}
      trigger={(open, toggle) => (
        <Pressable
          role="button"
          aria-label={`${sentence}. Show the details.`}
          aria-expanded={open}
          onPress={toggle}
          style={classes(
            `wica-cost wica-cost-${props.look} wic-focus wica-tip-${props.look === 'rail' ? 'right' : 'down'}`,
          )}
        >
          {props.look === 'rail' ? (
            <>
              <Bar cost={cost} vertical />
              <WebText style={classes('wica-cost-short')}>{amount(Math.round(cost.spent))}</WebText>
            </>
          ) : (
            <>
              <WebText style={classes('wica-cost-month')}>{monthOf(cost.since)}</WebText>
              <WebText style={classes('wica-cost-amount')}>
                {amount(cost.spent)}
                {cost.limit === null ? null : (
                  <WebText style={classes('wica-cost-of')}> of {amount(cost.limit)}</WebText>
                )}
              </WebText>
              <Bar cost={cost} />
            </>
          )}
          <WebText style={classes('wica-tip')} aria-hidden>
            {sentence}
          </WebText>
        </Pressable>
      )}
    >
      {() => <Details cost={cost} />}
    </Popover>
  )
}
