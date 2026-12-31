// The money really spent this month, small, on the rail of every screen and in the hall (the
// wica-interface skill, "Costs"). One press on either opens the page of what was spent.

import type { OwnSpendingView } from '@workers-intelligence-commons/wica-client/api'
import { useResource } from '@workers-intelligence-commons/wica-react'
import { Icon } from '@workers-intelligence-commons/icons'
import { useEffect, useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { useLayout } from '../ui/useLayout.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { pathOf, navigate } from '../navigation.ts'
import { explains } from '../explain/explanations.ts'
import {
  limitWords,
  type Meter,
  meterOf,
  meterWords,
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

/** How full what the meter measures is; nothing without a limit. */
function Bar(props: { readonly bar: Meter['bar']; readonly vertical?: boolean }) {
  if (props.bar === null) return null
  const { full, high } = props.bar
  const length = `${Math.round(full * 100)}%` as const
  return (
    <WebView style={classes(props.vertical ? 'wica-meter wica-meter-v' : 'wica-meter')} aria-hidden>
      <WebView
        style={[
          classes(high ? 'wica-meter-fill wica-meter-high' : 'wica-meter-fill'),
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
  const t = useWords()
  const { view, of } = props.cost
  const meter = meterOf(view)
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
      aria-label={t('hall:seeSpent', { spent: sentence.replace(/\.$/u, '') })}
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
          {meter.bar === null ? <Icon name="coins" size={20} /> : <Bar bar={meter.bar} vertical />}
          <WebText style={classes('wica-cost-short')}>{meter.short}</WebText>
        </>
      ) : (
        <>
          <WebText style={classes('wica-cost-month')}>{meter.title}</WebText>
          <WebText style={classes('wica-cost-amount')}>{meter.amount}</WebText>
          <Bar bar={meter.bar} />
        </>
      )}
      <WebText style={classes('wic-tip')} aria-hidden>
        {sentence}
      </WebText>
    </WebText>
  )
}
