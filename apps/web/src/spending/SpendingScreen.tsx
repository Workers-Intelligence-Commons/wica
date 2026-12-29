// The page of what is spent (the wica-interface skill, "Costs"), which the meters open: the money
// really spent this month, the days as a chart, one card for each key, and the banks. Pressing a
// card shows what it was for and keeps its days alone in the chart.

import { useAccount, useResource } from '@workers-intelligence-commons/wica-react'
import type {
  OwnSpendingView,
  SpendingLimitView,
} from '@workers-intelligence-commons/wica-client/api'
import { Button, Select, Skeleton } from '@workers-intelligence-commons/components'
import { useRef, useState } from 'react'
import { describe } from '../failures.ts'
import { LinkButton } from '../Link.tsx'
import { navigate } from '../navigation.ts'
import { useAlone, useIsGuest } from '../people/people.ts'
import { Column, Title } from '../people/PersonScreen.tsx'
import { Room } from '../rooms/Room.tsx'
import { explains } from '../explain/explanations.ts'
import { manages } from '../settings/tree.ts'
import { Choice, Help, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { BankPage, Banks } from './Banks.tsx'
import { Chart } from './Chart.tsx'
import { Keys, type Of } from './Keys.tsx'
import {
  amount,
  dayIn,
  fullness,
  limitWords,
  meterWords,
  monthOf,
  periodDays,
  type PeriodName,
  PERIODS,
  type Unit,
  zoneHere,
} from './words.ts'

const INSTANCE = 'wica'
const MINE = ''

export function SpendingScreen(props: {
  readonly of: string | null
  readonly bank: string | null
}) {
  return props.bank === null ? (
    <Room title="Spending" crab={null} icon="coins" find={false} views={[]} explain="spending">
      <Column>
        <Whose of={props.of ?? MINE} />
      </Column>
    </Room>
  ) : (
    <BankPage key={props.bank} id={props.bank} />
  )
}

/** Whose keys: the person's, those of an organization they are in, or this Wica's. */
function Whose(props: { readonly of: string }) {
  const account = useAccount()
  const alone = useAlone()
  const guest = useIsGuest()
  if (account.state === 'loading' && !guest)
    return <Skeleton lines={6} label="Reading what was spent" />
  const known = account.state === 'ready' ? account.value : null
  const organizations = known?.organizations ?? []
  const options = [
    { value: MINE, label: 'My own keys' },
    ...organizations.map(({ id, name }) => ({ value: id, label: name })),
    ...(known?.administrator === true && !alone ? [{ value: INSTANCE, label: 'This Wica' }] : []),
  ]
  const of = options.some(({ value }) => value === props.of) ? props.of : MINE
  const role = organizations.find(({ id }) => id === of)?.role
  return (
    <>
      {options.length === 1 ? null : (
        <Select
          label="Whose keys"
          value={of}
          onChange={(event) =>
            navigate(
              {
                page: 'spending',
                of: event.target.value === MINE ? null : event.target.value,
                bank: null,
              },
              { replace: true },
            )
          }
          options={options}
        />
      )}
      <Spent
        key={of}
        of={of === MINE ? {} : of === INSTANCE ? { instance: true } : { organization: of }}
        whose={options.find(({ value }) => value === of)!.label}
        settles={!guest && (role === undefined || manages(role))}
        mine={of === MINE}
        alone={alone}
        guest={guest}
      />
    </>
  )
}

function Spent(props: {
  readonly of: Of
  readonly whose: string
  readonly settles: boolean
  readonly mine: boolean
  readonly alone: boolean
  readonly guest: boolean
}) {
  const { of, mine, settles } = props
  const [zone] = useState(zoneHere)
  const [period, setPeriod] = useState<PeriodName>('month')
  const [unit, setUnit] = useState<Unit>('dollars')
  const [chosen, setChosen] = useState<string | null>(null)
  const days = periodDays(period, dayIn(zone))
  const read = useResource(
    (client) => client.spending({ ...of, ...days, zone }),
    `${JSON.stringify(of)} ${days.from} ${days.to}`,
    'spending',
  )
  // Other days come in place of those shown, which stay until they are read.
  const last = useRef<OwnSpendingView | null>(null)
  if (read.state === 'ready') last.current = read.value
  const view = last.current
  if (read.state === 'failed')
    return <Unread onRetry={read.reload}>{describe(read.failure)}</Unread>
  if (view === null) return <Skeleton lines={6} label="Reading what was spent" />
  const key = view.keys.find(({ id }) => id === chosen)
  // A subscription and an unknown price are no money: their days have only tokens to show.
  const shown: Unit = key?.subscription === true ? 'tokens' : unit
  const name = key && `${key.provider.name}${key.subscription ? ', subscription' : ''}`
  return (
    <>
      <Total view={view} {...props} />
      {/* What a bank has left stands with the bank, below. */}
      {view.limits
        .filter(({ kind }) => kind !== 'bank')
        .map((limit) => (
          <Limit key={`${limit.kind} ${limit.id} ${limit.own}`} limit={limit} />
        ))}
      <WebView style={classes('wica-spent-days')}>
        <WebView style={classes('wica-spent-filters')}>
          <Choice
            label="Which days"
            labelHidden
            options={PERIODS}
            value={period}
            onChange={setPeriod}
          />
          {key?.subscription === true ? null : (
            <Choice
              label="Counted in"
              labelHidden
              options={[
                { value: 'dollars', label: 'Dollars' },
                { value: 'tokens', label: 'Tokens' },
              ]}
              value={unit}
              onChange={setUnit}
            />
          )}
        </WebView>
        {key === undefined ? null : (
          <WebView style={classes('wica-spent-only')}>
            <WebText role="status" style={classes('wica-strong')}>
              {`Only ${name}`}
            </WebText>
            <Button variant="quiet" onClick={() => setChosen(null)} label="Show every key" />
          </WebView>
        )}
        {key?.subscription === true ? (
          <Help>A subscription costs nothing more, so its days are counted in tokens.</Help>
        ) : null}
        <Chart
          keys={key === undefined ? view.keys : [key]}
          from={view.from}
          to={view.to}
          unit={shown}
          label={`${name ?? 'Every key'}, by day, in ${shown}`}
        />
      </WebView>
      <Title>{mine ? 'Your keys' : 'Keys'}</Title>
      {view.keys.length === 0 ? (
        props.guest ? (
          <Help>You have no key of your own here: the bank below pays for you.</Help>
        ) : settles ? (
          <>
            <Help>No key is connected, and none was used in these days.</Help>
            {mine ? (
              <WebView style={classes('wica-start')}>
                <LinkButton
                  look="ink"
                  to={{ page: 'settings', place: { group: 'you', section: 'models' } }}
                  label="Connect a key"
                />
              </WebView>
            ) : null}
          </>
        ) : (
          <Help>{`None of the keys of ${props.whose} was used for you in these days.`}</Help>
        )
      ) : (
        <Keys
          keys={view.keys}
          of={of}
          settles={settles}
          chosen={chosen}
          onChoose={setChosen}
          reload={read.reload}
        />
      )}
      {view.earlier === null || view.earlier <= 0 ? null : (
        <Help>
          {`${amount(view.earlier)} more was counted before the detail was kept. Subscriptions were counted in it as if they were paid, and no limit counts it.`}
        </Help>
      )}
      {mine && !props.alone ? <Banks guest={props.guest} anyKey={view.keys.length > 0} /> : null}
    </>
  )
}

/** The money really spent this month: what the page is for. */
function Total(props: {
  readonly view: OwnSpendingView
  readonly whose: string
  readonly settles: boolean
  readonly mine: boolean
}) {
  const { view, mine } = props
  const month = monthOf(view.since)
  const subscription = view.keys.some(({ subscription: it }) => it)
  return (
    <WebView style={classes('wica-spent-total')} {...explains('cost')}>
      <WebText
        role="heading"
        aria-level={2}
        aria-label={meterWords(view)}
        style={classes('wica-spent-amount')}
      >
        {view.spent === 0 && view.unknown > 0 ? 'Price unknown' : amount(view.spent)}
      </WebText>
      <WebText style={classes('wica-spent-what')}>
        {mine
          ? `really spent in ${month}`
          : props.settles
            ? `really spent by ${props.whose} in ${month}`
            : `spent for you by ${props.whose} in ${month}`}
      </WebText>
      {view.unknown === 0 ? null : (
        <Help>
          {`${view.unknown === 1 ? '1 reply' : `${view.unknown.toLocaleString('en-US')} replies`} of this month ${view.unknown === 1 ? 'is' : 'are'} not in this amount, because nobody said what the model costs.`}
        </Help>
      )}
      {subscription ? <Help>Your subscription is apart: using it costs nothing more.</Help> : null}
    </WebView>
  )
}

function Limit({ limit }: { readonly limit: SpendingLimitView }) {
  const full = fullness(limit)
  return (
    <WebView style={classes('wica-spent-limit')}>
      <WebView style={classes('wica-meter')} aria-hidden>
        <WebView
          style={[
            classes(full >= 0.9 ? 'wica-meter-fill wica-meter-high' : 'wica-meter-fill'),
            { width: `${Math.round(full * 100)}%` },
          ]}
        />
      </WebView>
      <Help>{limitWords(limit)}</Help>
    </WebView>
  )
}
