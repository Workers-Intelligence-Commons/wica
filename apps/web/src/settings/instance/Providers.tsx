// The models of this Wica (ADR 0022, 0050, 0080): a model of its own for everyone, the providers
// people may connect, and the ways a provider opens only to some Wicas, each with its condition.

import type { InstanceSettingsView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, SecretField, Switch, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { useWords } from '../../language/i18n.ts'
import { Failure, Heading, Help, P, Row, Stack } from '../../ui/kit.tsx'
import { useFocusBack } from '../../ui/focus.ts'
import { maybeInvented } from '../../spending/words.ts'
import { Confirm, Description, Fold, useChanges, useConfirm } from '../frame.tsx'
import {
  clean,
  type InstanceSection,
  numberOf,
  Problem,
  saidBy,
  Saved,
  secretHint,
  SettingForm,
  useCheck,
} from './frame.tsx'

/** The model this Wica gives everyone, served by a server of its own. */
export function OwnModel({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const { model } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const check = useCheck('model', model !== null, JSON.stringify(model))
  const removal = useConfirm(() => client.removeInstanceModel(), reload)
  return (
    <Stack>
      <Heading level={3}>{t('instance:ownModel')}</Heading>
      {model === null || changing ? null : (
        <Problem
          check={check}
          meanwhile={t('instance:ownModelMeanwhile')}
          onChange={() => setChanging(true)}
        />
      )}
      <P>{t('instance:ownModelAbout')}</P>
      {changing ? (
        <OwnModelForm
          model={model}
          onDone={async () => {
            await reload()
            setChanging(false)
          }}
          onCancel={() => setChanging(false)}
        />
      ) : model === null ? (
        <Row>
          <Button
            ref={button}
            variant="quiet"
            onClick={() => setChanging(true)}
            label={t('instance:setAddress')}
          />
        </Row>
      ) : (
        <Saved title={model.model} about={t('instance:at', { address: model.baseUrl })}>
          <Button
            ref={button}
            variant="quiet"
            onClick={() => setChanging(true)}
            label={t('instance:change')}
          />
          <Button
            variant="quiet"
            onClick={() => removal.ask(undefined)}
            label={t('instance:remove')}
          />
        </Saved>
      )}
      <Confirm
        {...removal.props}
        title={t('instance:removeModel')}
        action={t('instance:remove')}
        question={t('instance:removeModelAsk', { model: model?.model ?? t('instance:theModel') })}
      />
    </Stack>
  )
}

const PRICES = [
  ['input', 'instance:priceInput'],
  ['output', 'instance:priceOutput'],
  ['cacheRead', 'instance:priceCacheRead'],
  ['cacheWrite', 'instance:priceCacheWrite'],
] as const

function OwnModelForm(props: {
  readonly model: InstanceSettingsView['model']
  readonly onDone: () => Promise<void>
  readonly onCancel: () => void
}) {
  const t = useWords()
  const client = useWicaClient()
  const { model } = props
  const [baseUrl, setBaseUrl] = useState(model?.baseUrl ?? '')
  const [name, setName] = useState(model?.model ?? '')
  const [key, setKey] = useState('')
  const [prices, setPrices] = useState(() =>
    Object.fromEntries(PRICES.map(([kind]) => [kind, String(model?.prices?.[kind] ?? '')])),
  )
  const priceOf = (kind: string) => numberOf(prices[kind] ?? '')
  // Prices nobody gave stay unknown: they are never counted as an invented amount (ADR 0088).
  const unsaid = PRICES.every(([kind]) => clean(prices[kind] ?? '') === '')
  return (
    <SettingForm
      label={t('instance:ownModelForm')}
      saved={t('instance:ownModelSaved')}
      wrong={() =>
        clean(baseUrl) === ''
          ? t('instance:giveModelAddress')
          : clean(name) === ''
            ? t('instance:giveModelName')
            : !unsaid && PRICES.some(([kind]) => (priceOf(kind) ?? -1) < 0)
              ? t('instance:pricesWrong')
              : null
      }
      save={() =>
        client.setInstanceModel({
          baseUrl: clean(baseUrl),
          model: clean(name),
          ...(unsaid
            ? {}
            : {
                prices: {
                  input: priceOf('input') ?? 0,
                  output: priceOf('output') ?? 0,
                  cacheRead: priceOf('cacheRead') ?? 0,
                  cacheWrite: priceOf('cacheWrite') ?? 0,
                },
              }),
          ...(clean(key) === '' ? {} : { key: clean(key) }),
        })
      }
      onDone={props.onDone}
      onCancel={props.onCancel}
    >
      <TextInput
        label={t('instance:address')}
        type="url"
        hint={t('instance:ownModelAddressHint')}
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
      />
      <TextInput
        label={t('instance:modelName')}
        hint={t('instance:modelNameHint')}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <SecretField
        label={t('instance:apiKey')}
        hint={secretHint(model?.key === true && model.baseUrl === clean(baseUrl))}
        value={key}
        onChange={(e) => setKey(e.target.value)}
      />
      <Fold title={t('instance:costs')}>
        <Help>{t('instance:costsAbout')}</Help>
        {maybeInvented(model?.prices) ? <Help>{t('instance:costsInvented')}</Help> : null}
        {PRICES.map(([kind, label]) => (
          <TextInput
            key={kind}
            label={t(label)}
            type="number"
            min={0}
            step="any"
            value={prices[kind] ?? ''}
            onChange={(e) => setPrices({ ...prices, [kind]: e.target.value })}
          />
        ))}
      </Fold>
    </SettingForm>
  )
}

/** A switch that turns at once, and turns back when Wica could not do it. */
function Turn(props: {
  readonly label: string
  readonly hint?: string
  readonly on: boolean
  readonly changes: ReturnType<typeof useChanges>
  readonly name: string
  readonly turn: (on: boolean) => Parameters<ReturnType<typeof useChanges>['run']>[0]
}) {
  const { changes, name } = props
  return (
    <Switch
      label={props.label}
      {...(props.hint === undefined ? {} : { hint: props.hint })}
      checked={props.on !== changes.on(name)}
      onChange={() => {
        if (changes.busy) return
        void changes.run(props.turn(!props.on), saidBy, name)
      }}
    />
  )
}

/** The subscriptions a provider opens only under a condition, which the administrator declares met. */
export function ConditionedWays({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  const changes = useChanges(reload)
  return (
    <Stack>
      {settings.ways.map((way) => (
        <Turn
          key={way.id}
          label={way.name}
          hint={way.condition}
          on={way.on}
          changes={changes}
          name={way.id}
          turn={(on) => () => client.setProviderWay(way.id, on)}
        />
      ))}
      <Failure>{changes.failure}</Failure>
    </Stack>
  )
}

/** Which providers people on this Wica may connect. */
export function OfferedProviders(props: InstanceSection) {
  const t = useWords()
  const { settings, reload } = props
  const client = useWicaClient()
  const changes = useChanges(reload)
  const conditioned = new Set(settings.ways.map(({ id }) => id))
  return (
    <Fold title={t('instance:offered')}>
      <P>{t('instance:offeredAbout')}</P>
      {settings.providers
        .filter(({ id }) => !conditioned.has(id))
        .map((provider) => (
          <Turn
            key={provider.id}
            label={provider.name}
            on={provider.offered}
            changes={changes}
            name={provider.id}
            turn={(on) => () => client.offerProvider(provider.id, on)}
          />
        ))}
      <Failure>{changes.failure}</Failure>
      <P>{t('instance:conditioned')}</P>
      <ConditionedWays {...props} />
      {settings.offers.linkedBilling ? <LinkedBilling {...props} /> : null}
    </Fold>
  )
}

/** On a Wica of one person, only the subscriptions that need a yes. */
export function Subscriptions(props: InstanceSection) {
  const t = useWords()
  return (
    <Stack>
      <Description>{t('instance:subscriptions')}</Description>
      <ConditionedWays {...props} />
    </Stack>
  )
}

const BILLING = [
  ['clientId', 'instance:billingClientId'],
  ['federationRuleId', 'instance:billingRule'],
  ['organizationId', 'instance:billingOrganization'],
  ['serviceAccountId', 'instance:billingAccount'],
  ['workspaceId', 'instance:billingWorkspace'],
] as const

/** The registration through which people link their Claude organization, on the official Wica. */
function LinkedBilling({ settings, reload }: InstanceSection) {
  const t = useWords()
  const client = useWicaClient()
  const { linkedBilling } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const removal = useConfirm(() => client.removeLinkedBilling(), reload)
  const [typed, setTyped] = useState<Record<string, string>>({ ...linkedBilling })
  const field = (name: string) => clean(typed[name] ?? '')
  return (
    <Stack>
      <Heading level={3}>{t('instance:linked')}</Heading>
      <P>{t('instance:linkedAbout')}</P>
      {changing ? (
        <SettingForm
          label={t('instance:linkedForm')}
          saved={t('instance:linkedSaved')}
          wrong={() =>
            BILLING.some(([name]) => name !== 'workspaceId' && field(name) === '')
              ? t('instance:giveFour')
              : null
          }
          save={() =>
            client.setLinkedBilling({
              clientId: field('clientId'),
              federationRuleId: field('federationRuleId'),
              organizationId: field('organizationId'),
              serviceAccountId: field('serviceAccountId'),
              ...(field('workspaceId') === '' ? {} : { workspaceId: field('workspaceId') }),
            })
          }
          onDone={async () => {
            await reload()
            setChanging(false)
          }}
          onCancel={() => setChanging(false)}
        >
          {BILLING.map(([name, label]) => (
            <TextInput
              key={name}
              label={t(label)}
              value={typed[name] ?? ''}
              onChange={(e) => setTyped({ ...typed, [name]: e.target.value })}
            />
          ))}
        </SettingForm>
      ) : (
        <Row>
          <Button
            ref={button}
            variant="quiet"
            onClick={() => setChanging(true)}
            label={
              linkedBilling === null
                ? t('instance:setRegistration')
                : t('instance:changeRegistration')
            }
          />
          {linkedBilling === null ? null : (
            <Button
              variant="quiet"
              onClick={() => removal.ask(undefined)}
              label={t('instance:remove')}
            />
          )}
        </Row>
      )}
      <Confirm
        {...removal.props}
        title={t('instance:removeRegistration')}
        action={t('instance:remove')}
        question={t('instance:removeLinkedAsk')}
      />
    </Stack>
  )
}
