// The money really spent this month, small, on the rail of every screen and in the hall (the
// wica-interface skill, "Costs"). One press on either opens the page of what was spent.

import type { OwnSpendingView } from '@workers-intelligence-commons/wica-client/api'
import { useResource } from '@workers-intelligence-commons/wica-react'
import { Icon } from '@workers-intelligence-commons/icons'
import { useEffect, useState } from 'react'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { pathOf, navigate } from '../navigation.ts'
import { explains } from '../explain/explanations.ts'
import {
  amount,
  fullness,
  limitWords,
  meterShort,
  meterWords,
  monthOf,
  tightest,
  zoneHere,
} from '../spending/words.ts'

/** How often the meter reads what was spent while the page is in sight. */
const EVERY_MS = 30_000

export type MonthCost = { readonly of: string | null; readonly view: OwnSpendingView }

/**
 * What the keys of the person spent this month, or those of the organization they are in; `null`
 * while it loads, or where Wica does not tell it.
 */
export function useMonthCost(organizationId: string | null): MonthCost | null {
  const [zone] = useState(zoneHere)
  const read = useResource<OwnSpendingView>(
    (c) =>
      c.spending({ ...(organizationId === null ? {} : { organization: organizationId }), zone }),
    organizationId ?? '',
    'month-cost',
  )
  const { reload } = read
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    const timer = setInterval(again, EVERY_MS)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [reload])
  return read.state === 'ready' ? { of: organizationId, view: read.value } : null
}

/** How full the limit that ends first is; nothing without a limit. */
function Bar(props: { readonly view: OwnSpendingView; readonly vertical?: boolean }) {
  const limit = tightest(props.view.limits)
  if (limit === null) return null
  const full = fullness(limit)
  const length = `${Math.round(full * 100)}%` as const
  return (
    <WebView style={classes(props.vertical ? 'wica-meter wica-meter-v' : 'wica-meter')} aria-hidden>
      <WebView
        style={[
          classes(full >= 0.9 ? 'wica-meter-fill wica-meter-high' : 'wica-meter-fill'),
          props.vertical ? { height: length } : { width: length },
        ]}
      />
    </WebView>
  )
}

/** The meter, which leads to the page. `look`: the rail's small one, or the hall's. */
export function CostMeter(props: {
  readonly cost: MonthCost
  readonly look: 'rail' | 'hall'
  readonly current?: boolean
}) {
  const { view, of } = props.cost
  // On a phone the rail is the top bar, and a tooltip beside it would run off the screen.
  const phone = useLayout() === 'phone'
  const tip = props.look === 'rail' && !phone ? 'right' : 'down'
  const limit = tightest(view.limits)
  const sentence = [meterWords(view), limit === null ? null : limitWords(limit)]
    .filter(Boolean)
    .join('. ')
  const to = { page: 'spending', of, bank: null } as const
  return (
    <WebText
      role="link"
      href={pathOf(to)}
      aria-label={`${sentence.replace(/\.$/u, '')}. See what was spent.`}
      {...(props.current === true ? { 'aria-current': 'page' as const } : {})}
      {...explains('cost')}
      onPress={(event) => {
        const click = event as unknown as {
          metaKey?: boolean
          ctrlKey?: boolean
          preventDefault(): void
        }
        if (click.metaKey || click.ctrlKey) return
        click.preventDefault()
        navigate(to)
      }}
      style={classes(
        `wica-cost wica-cost-${props.look}${props.current === true ? ' wica-cost-current' : ''} wic-focus wic-tipped wic-tip-${tip}`,
      )}
    >
      {props.look === 'rail' ? (
        <>
          {limit === null ? <Icon name="coins" size={20} /> : <Bar view={view} vertical />}
          <WebText style={classes('wica-cost-short')}>{meterShort(view)}</WebText>
        </>
      ) : (
        <>
          <WebText style={classes('wica-cost-month')}>{`Spent in ${monthOf(view.since)}`}</WebText>
          <WebText style={classes('wica-cost-amount')}>
            {view.spent === 0 && view.unknown > 0 ? 'Price unknown' : amount(view.spent)}
          </WebText>
          <Bar view={view} />
        </>
      )}
      <WebText style={classes('wic-tip')} aria-hidden>
        {sentence}
      </WebText>
    </WebText>
  )
}
