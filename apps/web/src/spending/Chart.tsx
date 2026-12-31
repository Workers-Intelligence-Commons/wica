// The days of a period as bars, in dollars or in tokens, read against a few lines. One bar is
// chosen, the last one with something in it at first, and said whole above them: by a press, by the
// pointer passing over it or by the arrows, so that no word ever hides under a finger. The same
// numbers are in a table under it.

import { Button } from '@workers-intelligence-commons/components'
import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from 'react'
import { useWords } from '../language/i18n.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { useLayout } from '../ui/useLayout.ts'
import type { KeySpendingView } from '@workers-intelligence-commons/wica-client/api'
import { barDays, barsOf, barWords, dayShort, stepsOf, stepWords, type Unit } from './words.ts'
import { explains } from '../explain/explanations.ts'

/** The most bars a chart draws: past them, each one is a week. */
const MOST = { phone: 31, wide: 92 } as const

export function Chart(props: {
  readonly keys: readonly Pick<KeySpendingView, 'subscription' | 'days'>[]
  readonly from: string
  readonly to: string
  readonly unit: Unit
  /** What it shows, for someone who hears it. */
  readonly label: string
}) {
  const t = useWords()
  const { keys, from, to, unit } = props
  const most = useLayout() === 'phone' ? MOST.phone : MOST.wide
  const bars = useMemo(() => barsOf(keys, { from, to }, unit, most), [keys, from, to, unit, most])
  const used = bars.findLastIndex(({ spent }) => spent.calls > 0)
  const last = used === -1 ? bars.length - 1 : used
  const [chosen, setChosen] = useState<number | null>(null)
  const [table, setTable] = useState(false)
  // Other days, another key or another unit: what was chosen is not what is there now.
  useEffect(() => setChosen(null), [from, to, unit, keys, most])
  const at = Math.min(chosen ?? last, bars.length - 1)
  const plot = useRef<unknown>(null)
  const highest = Math.max(...bars.map(({ paid, included }) => paid + included))
  const steps = stepsOf(highest)
  const top = steps.at(-1)! || 1
  const both = bars.some(({ included }) => included > 0) && bars.some(({ paid }) => paid > 0)
  const bar = bars[at]!
  const weekly = bars[0]!.from !== bars[0]!.to
  const point = (event: PointerEvent) => {
    const box = (plot.current as HTMLElement).getBoundingClientRect()
    const along = (event.clientX - box.left) / box.width
    setChosen(Math.max(0, Math.min(bars.length - 1, Math.floor(along * bars.length))))
  }
  const move = (event: KeyboardEvent) => {
    const next = {
      ArrowRight: at + 1,
      ArrowUp: at + 1,
      ArrowLeft: at - 1,
      ArrowDown: at - 1,
      Home: 0,
      End: bars.length - 1,
    }[event.key]
    if (next === undefined) return
    event.preventDefault()
    setChosen(Math.max(0, Math.min(bars.length - 1, next)))
  }
  const length = (value: number) => `${(value / top) * 100}%` as const
  return (
    <WebView style={classes('wica-chart')} {...explains('spending-chart')}>
      <WebView style={classes('wica-chart-head')}>
        <WebText style={classes('wica-chart-said')} aria-hidden>
          {barWords(bar, unit)}
        </WebText>
        {both ? (
          <WebView style={classes('wica-chart-legend')}>
            <WebText style={classes('wica-chart-name')}>
              <WebText style={classes('wica-chart-swatch')} aria-hidden /> {t('spending:paid')}
            </WebText>
            <WebText style={classes('wica-chart-name')}>
              <WebText style={classes('wica-chart-swatch wica-chart-included')} aria-hidden />{' '}
              {t('spending:subscription')}
            </WebText>
          </WebView>
        ) : null}
      </WebView>
      <WebView style={classes('wica-chart-field')}>
        {highest > 0 ? null : (
          <WebText style={classes('wica-chart-empty')}>
            {unit === 'dollars' ? t('spending:noMoney') : t('spending:nothingShort')}
          </WebText>
        )}
        <WebView style={classes('wica-chart-steps')} aria-hidden>
          {steps.map((step) => (
            <WebView key={step} style={[classes('wica-chart-step'), { bottom: length(step) }]}>
              <WebText style={classes('wica-chart-mark')}>{stepWords(step, unit)}</WebText>
            </WebView>
          ))}
        </WebView>
        <WebView
          ref={plot}
          role="slider"
          tabIndex={0}
          aria-label={props.label}
          aria-valuemin={1}
          aria-valuemax={bars.length}
          aria-valuenow={at + 1}
          aria-valuetext={barWords(bar, unit)}
          style={classes('wica-chart-plot wic-focus')}
          {...({ onPointerMove: point, onPointerDown: point, onKeyDown: move } as object)}
        >
          {bars.map(({ from: day, paid, included }, i) => (
            <WebView
              key={day}
              style={classes(
                `wica-chart-place${i === at && highest > 0 ? ' wica-chart-chosen' : ''}`,
              )}
              aria-hidden
            >
              {included > 0 ? (
                <WebView
                  style={[
                    classes('wica-chart-bar wica-chart-included'),
                    { height: length(included) },
                  ]}
                />
              ) : null}
              {paid > 0 ? (
                <WebView style={[classes('wica-chart-bar'), { height: length(paid) }]} />
              ) : null}
            </WebView>
          ))}
        </WebView>
      </WebView>
      <WebView style={classes('wica-chart-days')} aria-hidden>
        <WebText style={classes('wica-chart-mark')}>{dayShort(from)}</WebText>
        {weekly ? (
          <WebText style={classes('wica-chart-mark')}>{t('spending:weekly')}</WebText>
        ) : null}
        <WebText style={classes('wica-chart-mark')}>{dayShort(to)}</WebText>
      </WebView>
      <WebView style={classes('wica-start')}>
        <Button
          variant="quiet"
          onClick={() => setTable(!table)}
          label={table ? t('spending:hideNumbers') : t('spending:readNumbers')}
        />
      </WebView>
      {table ? <Numbers bars={bars} unit={unit} /> : null}
    </WebView>
  )
}

/** The same bars as rows, those with nothing left out. */
function Numbers(props: { readonly bars: ReturnType<typeof barsOf>; readonly unit: Unit }) {
  const t = useWords()
  const filled = props.bars.filter(({ spent }) => spent.calls > 0)
  return filled.length === 0 ? (
    <WebText role="paragraph" style={classes('wica-spent-help')}>
      {t('spending:nothing')}
    </WebText>
  ) : (
    <WebView role="list" style={classes('wica-numbers')}>
      {filled.map((bar) => (
        <WebText key={bar.from} role="listitem" style={classes('wica-number')}>
          <WebText style={classes('wica-strong')}>{barDays(bar)}</WebText>
          {barWords(bar, props.unit).slice(barDays(bar).length)}
        </WebText>
      ))}
    </WebView>
  )
}
