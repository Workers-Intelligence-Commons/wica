// One card for each key: what it cost, what is left behind it where its provider tells it, and once
// pressed, its models, what it was used for and for whom. A subscription is no money spent, and what
// nobody knows the price of is said to be unknown, with the way to give it.

import type { KeySpendingView, SpentView } from '@workers-intelligence-commons/wica-client/api'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, Dialog, Select, TextInput } from '@workers-intelligence-commons/components'
import { Icon } from '@workers-intelligence-commons/icons'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { ProviderLogo } from '../composer/ProviderLogo.tsx'
import { describe } from '../failures.ts'
import { useWords } from '../language/i18n.ts'
import { Words } from '../language/Words.tsx'
import { Link } from '../Link.tsx'
import { useBusy } from '../ui/busy.ts'
import { Failure, Help, P, Row, submitOnEnter } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { amount, costWords, maybeInvented, purposeWords, units } from './words.ts'

/** Whose keys the page is about, as the API takes it. */
export type Of = { readonly organization?: string; readonly instance?: true }

/** How many cards show before the person asks for all, and lines of a card before all of them. */
const SHOWN = 6
const LINES = 8

export function Keys(props: {
  readonly keys: readonly KeySpendingView[]
  readonly of: Of
  /** Whether the person settles these keys: they see their credit and give the price of a model. */
  readonly settles: boolean
  readonly chosen: string | null
  readonly onChoose: (id: string | null) => void
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const [all, setAll] = useState(false)
  const { keys, chosen } = props
  const shown = all ? keys : keys.filter(({ id }, i) => i < SHOWN || id === chosen)
  return (
    <>
      <WebView role="list" style={classes('wica-keys')}>
        {shown.map((key) => (
          <KeyCard key={key.id} {...props} view={key} open={key.id === chosen} />
        ))}
      </WebView>
      {shown.length === keys.length ? null : (
        <WebView style={classes('wica-start')}>
          <Button
            variant="quiet"
            onClick={() => setAll(true)}
            label={t('spending:allKeys', { number: keys.length })}
          />
        </WebView>
      )}
    </>
  )
}

function KeyCard(props: {
  readonly view: KeySpendingView
  readonly open: boolean
  readonly of: Of
  readonly settles: boolean
  readonly onChoose: (id: string | null) => void
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const { view, open } = props
  const searches = view.id === 'search'
  const spent = view.calls === 0 ? t('spending:notUsed') : costWords(view, view.subscription)
  return (
    <WebView role="listitem" style={classes(`wica-key${open ? ' wica-key-open' : ''}`)}>
      <Pressable
        role="button"
        aria-expanded={open}
        onPress={() => props.onChoose(open ? null : view.id)}
        style={classes('wica-key-face wic-focus')}
      >
        <ProviderLogo provider={view.provider} />
        <WebView style={classes('wica-key-words')}>
          <WebText style={classes('wica-strong')}>
            {view.subscription
              ? t('spending:withSubscription', { name: view.provider.name })
              : view.provider.name}
          </WebText>
          <WebText style={classes('wica-spent-help')}>
            {[
              view.calls === 0 ? null : units(view, searches),
              view.connected || searches || !props.settles ? null : t('spending:notConnected'),
              view.estimates === 0 ? null : t('spending:estimates', { number: view.estimates }),
            ]
              .filter(Boolean)
              .join(', ')}
          </WebText>
          {props.settles && view.connected && !view.subscription ? (
            <Credit provider={view.provider.id} of={props.of} />
          ) : null}
        </WebView>
        <WebText style={classes('wica-key-amount')}>{spent}</WebText>
        <Icon name={open ? 'caret-down' : 'caret-right'} size={16} />
      </Pressable>
      {open ? <Details {...props} searches={searches} /> : null}
    </WebView>
  )
}

/** What is left behind the key, where its provider tells it to such a key: nothing otherwise. */
function Credit(props: { readonly provider: string; readonly of: Of }) {
  const t = useWords()
  const { provider, of } = props
  const read = useResource(
    (client) => client.keyCredit(provider, of),
    `${provider} ${of.organization ?? ''} ${of.instance ?? ''}`,
    'key-credit',
  )
  if (read.state !== 'ready' || read.value.left === null) return null
  return (
    <WebText style={classes('wica-spent-help')}>
      {t(read.value.of === 'key' ? 'spending:creditKey' : 'spending:creditAccount', {
        amount: amount(read.value.left),
      })}
    </WebText>
  )
}

function Details(props: {
  readonly view: KeySpendingView
  readonly of: Of
  readonly settles: boolean
  readonly searches: boolean
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const { view, searches } = props
  /** The model whose price is asked, empty for one still to choose. */
  const [pricing, setPricing] = useState<string | null>(null)
  const prices = props.settles && !view.subscription && !searches
  if (view.calls === 0 && !prices) return null
  const prefix = `${view.provider.id}/`
  const nameOf = (model: string) => (model.startsWith(prefix) ? model.slice(prefix.length) : model)
  return (
    <WebView style={classes('wica-key-details')}>
      {view.calls === 0 ? null : (
        <Lines
          title={t('spending:models')}
          subscription={view.subscription}
          searches={searches}
          lines={view.models.map((it) => ({
            key: it.model,
            name: nameOf(it.model),
            spent: it,
            ...(prices && it.unknown > 0 ? { onPrice: () => setPricing(it.model) } : {}),
          }))}
        />
      )}
      {view.uses.length === 0 ? null : (
        <Lines
          title={t('spending:whatFor')}
          subscription={view.subscription}
          searches={searches}
          lines={view.uses.map((it) => ({ key: it.id, name: purposeWords(it), spent: it }))}
        />
      )}
      {view.people.length === 0 ? null : (
        <Lines
          title={t('spending:forWhom')}
          subscription={view.subscription}
          searches={searches}
          lines={view.people.map((it) => ({
            key: it.id ?? 'erased',
            name: it.id === null ? t('spending:erasedPerson') : (it.name ?? t('people:someone')),
            spent: it,
          }))}
        />
      )}
      {prices && props.of.instance && view.provider.id === 'wica' ? <MaybeInvented /> : null}
      {prices ? (
        <WebView style={classes('wica-start')}>
          <Button variant="quiet" onClick={() => setPricing('')} label={t('spending:givePrice')} />
        </WebView>
      ) : null}
      {pricing === null ? null : (
        <PriceWindow
          model={pricing === '' || pricing.startsWith(prefix) ? pricing : `${prefix}${pricing}`}
          provider={view.provider}
          of={props.of}
          onClose={() => setPricing(null)}
          reload={props.reload}
        />
      )}
    </WebView>
  )
}

/** Says that the price of this Wica's own model may be one nobody chose (ADR 0088). */
function MaybeInvented() {
  const t = useWords()
  const read = useResource((client) => client.instanceSettings(), '', 'instance-settings')
  if (read.state !== 'ready' || !maybeInvented(read.value.model?.prices)) return null
  return (
    <Help>
      <Words
        of="spending:invented"
        values={{ model: read.value.model?.model ?? t('spending:itsOwnModel') }}
        parts={{
          a: <Link to={{ page: 'settings', place: { group: 'wica', section: 'models' } }} />,
        }}
      />
    </Help>
  )
}

function Lines(props: {
  readonly title: string
  readonly subscription: boolean
  readonly searches: boolean
  readonly lines: readonly {
    readonly key: string
    readonly name: string
    readonly spent: SpentView
    readonly onPrice?: () => void
  }[]
}) {
  const t = useWords()
  const [all, setAll] = useState(false)
  const { lines } = props
  return (
    <WebView style={classes('wica-key-part')}>
      <WebText role="heading" aria-level={4} style={classes('wica-side-label')}>
        {props.title}
      </WebText>
      <WebView role="list">
        {(all ? lines : lines.slice(0, LINES)).map(({ key, name, spent, onPrice }) => (
          <WebView key={key} role="listitem" style={classes('wica-key-line')}>
            <WebView style={classes('wica-key-words')}>
              <WebText style={classes('wica-strong')}>{name}</WebText>
              <WebText style={classes('wica-spent-help')}>{units(spent, props.searches)}</WebText>
            </WebView>
            <WebText style={classes('wica-key-cost')}>
              {costWords(spent, props.subscription)}
            </WebText>
            {onPrice === undefined ? null : (
              <Button variant="quiet" onClick={onPrice} label={t('spending:giveItsPrice')} />
            )}
          </WebView>
        ))}
      </WebView>
      {all || lines.length <= LINES ? null : (
        <WebView style={classes('wica-start')}>
          <Button
            variant="quiet"
            onClick={() => setAll(true)}
            label={t('spending:allLines', { number: lines.length })}
          />
        </WebView>
      )}
    </WebView>
  )
}

const numberIn = (typed: string) => (typed.trim() === '' ? NaN : Number(typed.replace(',', '.')))

/** What a model costs, when nobody else says it. */
function PriceWindow(props: {
  /** Empty for one the person chooses. */
  readonly model: string
  readonly provider: KeySpendingView['provider']
  readonly of: Of
  readonly onClose: () => void
  readonly reload: () => Promise<void>
}) {
  const t = useWords()
  const client = useWicaClient()
  const busy = useBusy()
  const [model, setModel] = useState(props.model)
  const choosing = props.model === ''
  const listed = useResource(
    (c) => (props.of.instance ? c.everyonesModels() : c.models(props.of.organization)),
    JSON.stringify(props.of),
  )
  const models =
    listed.state === 'ready'
      ? listed.value.models.filter(({ provider }) => provider.id === props.provider.id)
      : []
  const [reads, setReads] = useState('')
  const [writes, setWrites] = useState('')
  const [failure, setFailure] = useState<string | null>(null)
  const save = (key: string, input: number, output: number) =>
    void busy.run(key, async () => {
      if (model === '') return setFailure(t('spending:chooseModel'))
      if (!(input >= 0 && output >= 0)) return setFailure(t('spending:wrongPrice'))
      const set = await client.setModelPrice(
        model,
        { input, output, cacheRead: input, cacheWrite: input },
        props.of,
      )
      if (!set.ok) return setFailure(describe(set.failure))
      await props.reload()
      props.onClose()
    })
  const given = () => save('give', numberIn(reads), numberIn(writes))
  return (
    <Dialog
      open
      title={
        choosing
          ? t('spending:priceOfAModel')
          : t('spending:priceOf', { model: model.slice(props.provider.id.length + 1) })
      }
      onClose={props.onClose}
    >
      <WebView style={classes('wica-share')}>
        <P>{t(choosing ? 'spending:priceChoose' : 'spending:priceMissing')}</P>
        {choosing ? (
          <Select
            label={t('spending:theModel')}
            value={model}
            onChange={(event) => setModel(event.target.value)}
            options={[
              { value: '', label: t('common:chooseOne') },
              ...models.map(({ id, name }) => ({ value: id, label: name })),
            ]}
          />
        ) : null}
        <TextInput
          label={t('spending:priceReads')}
          inputMode="decimal"
          value={reads}
          onChange={(event) => setReads(event.target.value)}
        />
        <TextInput
          label={t('spending:priceWrites')}
          inputMode="decimal"
          value={writes}
          onChange={(event) => setWrites(event.target.value)}
          {...submitOnEnter(given)}
        />
        <Help>{t('spending:priceLimits')}</Help>
        <Failure>{failure}</Failure>
        <Row>
          <Button
            variant="primary"
            busy={busy.on('give')}
            onClick={given}
            label={t('spending:keepPrice')}
          />
          <Button
            variant="ink"
            busy={busy.on('free')}
            onClick={() => save('free', 0, 0)}
            label={t('spending:free')}
          />
        </Row>
      </WebView>
    </Dialog>
  )
}
