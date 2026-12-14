// The month's cost, small, on the rail of every screen and in the hall, with its details one click
// away (the wica-interface skill, "Costs"). Wica gives no cost per day yet, nor the part of it
// that a subscription covers: the details hold what Wica gives, the month's total and its limit.

import type { OwnSpendingView } from '@workers-intelligence-commons/wica-client'
import { useResource } from '@workers-intelligence-commons/wica-react'
import { Icon } from '@workers-intelligence-commons/icons'
import { useLayout } from '../ui/useLayout.ts'
import { Pressable } from 'react-native'
import { Popover, type PopoverSide } from '@workers-intelligence-commons/components'
import { classes, WebText, WebView } from '../ui/web.ts'
import { amount, costNote, costSentence, type MonthCost, monthOf, share } from './cost.ts'
import { explains } from '../explain/explanations.ts'

/**
 * What the person spent this month, for their own work or for the organization they are in;
 * `null` while it loads, or where Wica does not tell it.
 */
export function useMonthCost(organizationId: string | null): MonthCost | null {
  const spending = useResource<OwnSpendingView>(
    (c) => c.ownSpending(organizationId),
    organizationId ?? '',
  )
  return spending.state === 'ready' ? spending.value : null
}

/** A bar of how full the month is against its limit; nothing without a limit, which it lacks. */
function Bar(props: { readonly cost: MonthCost; readonly vertical?: boolean }) {
  const full = share(props.cost)
  if (full === null) return null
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
      <WebText style={classes('wica-cost-note')}>{costNote(cost)}</WebText>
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
  // On a phone the rail is the top bar, and a tooltip beside its button runs off the screen: it
  // opens under the button there, as the person's own menu does.
  const phone = useLayout() === 'phone'
  const tip = props.look === 'rail' && !phone ? 'right' : 'down'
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
          {...explains('cost')}
          onPress={toggle}
          style={classes(`wica-cost wica-cost-${props.look} wic-focus wic-tipped wic-tip-${tip}`)}
        >
          {props.look === 'rail' ? (
            <>
              {share(cost) === null ? (
                <Icon name="coins" size={20} />
              ) : (
                <Bar cost={cost} vertical />
              )}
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
          <WebText style={classes('wic-tip')} aria-hidden>
            {sentence}
          </WebText>
        </Pressable>
      )}
    >
      {() => <Details cost={cost} />}
    </Popover>
  )
}
