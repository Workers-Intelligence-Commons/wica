// The models of this Wica (ADR 0022, 0050, 0080): a model of its own for everyone, the providers
// people may connect, and the ways a provider opens only to some Wicas, each with its condition.

import type { InstanceSettingsView } from '@workers-intelligence-commons/wica-client'
import { useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Button, SecretField, Switch, TextInput } from '@workers-intelligence-commons/components'
import { useState } from 'react'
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
  const client = useWicaClient()
  const { model } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const check = useCheck('model', model !== null, JSON.stringify(model))
  const removal = useConfirm(() => client.removeInstanceModel(), reload)
  return (
    <Stack>
      <Heading level={3}>A model of this Wica</Heading>
      {model === null || changing ? null : (
        <Problem
          check={check}
          meanwhile="Until then, Wicamarades that use it do not answer."
          onChange={() => setChanging(true)}
        />
      )}
      <P>
        If you run a model yourself, or rent one for everyone here, people can use it with nothing
        to connect.
      </P>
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
            label="Set its address"
          />
        </Row>
      ) : (
        <Saved title={model.model} about={`At ${model.baseUrl}.`}>
          <Button ref={button} variant="quiet" onClick={() => setChanging(true)} label="Change" />
          <Button variant="quiet" onClick={() => removal.ask(undefined)} label="Remove" />
        </Saved>
      )}
      <Confirm
        {...removal.props}
        title="Remove the model"
        action="Remove"
        question={`Remove ${model?.model ?? 'the model'}? Wicamarades that used it take another model they reach, or stop answering until one is connected.`}
      />
    </Stack>
  )
}

const PRICES = [
  ['input', 'What it reads'],
  ['output', 'What it writes'],
  ['cacheRead', 'What it reads again'],
  ['cacheWrite', 'What it keeps to read again'],
] as const

function OwnModelForm(props: {
  readonly model: InstanceSettingsView['model']
  readonly onDone: () => Promise<void>
  readonly onCancel: () => void
}) {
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
      label="The model of this Wica"
      saved="Everyone can use this model from now on."
      wrong={() =>
        clean(baseUrl) === ''
          ? 'Give the address of the model.'
          : clean(name) === ''
            ? 'Give the name of the model.'
            : !unsaid && PRICES.some(([kind]) => (priceOf(kind) ?? -1) < 0)
              ? 'Give all four prices, each a number of dollars, 0 or more, or none of them.'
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
        label="Address"
        type="url"
        hint="Of a server that speaks the Open Responses API, such as https://models.example.org/v1."
        value={baseUrl}
        onChange={(e) => setBaseUrl(e.target.value)}
      />
      <TextInput
        label="Name of the model"
        hint="As its server names it."
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <SecretField
        label="API key, if it needs one"
        hint={secretHint(model?.key === true && model.baseUrl === clean(baseUrl))}
        value={key}
        onChange={(e) => setKey(e.target.value)}
      />
      <Fold title="What it costs">
        <Help>
          In US dollars for a million tokens, which is about 750,000 words. The spending limits
          count with these. Leave all four empty if you do not know: what is spent then shows as an
          unknown price, and nobody held to a limit can use this model. 0 is for what costs nothing.
        </Help>
        {maybeInvented(model?.prices) ? (
          <Help>
            Wica once wrote $1 everywhere when nobody gave a price. If that is not what this model
            costs, change it, or empty all four.
          </Help>
        ) : null}
        {PRICES.map(([kind, label]) => (
          <TextInput
            key={kind}
            label={label}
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
  const { settings, reload } = props
  const client = useWicaClient()
  const changes = useChanges(reload)
  const conditioned = new Set(settings.ways.map(({ id }) => id))
  return (
    <Fold title="What people may connect">
      <P>
        People and organizations connect their own access to these providers. One you turn off is
        used by nobody, and what was connected comes back if you turn it on again.
      </P>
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
      <P>Two subscriptions are open only to some Wicas:</P>
      <ConditionedWays {...props} />
      {settings.offers.linkedBilling ? <LinkedBilling {...props} /> : null}
    </Fold>
  )
}

/** On a Wica of one person, only the subscriptions that need a yes. */
export function Subscriptions(props: InstanceSection) {
  return (
    <Stack>
      <Description>
        Two subscriptions can write your replies only under a condition of their provider. Once
        turned on, connect yours in Models.
      </Description>
      <ConditionedWays {...props} />
    </Stack>
  )
}

const BILLING = [
  ['clientId', 'Client ID of the OAuth app'],
  ['federationRuleId', 'Federation rule'],
  ['organizationId', 'Organization of the operator'],
  ['serviceAccountId', 'Service account'],
  ['workspaceId', 'Workspace, if the rule covers several'],
] as const

/** The registration through which people link their Claude organization, on the official Wica. */
function LinkedBilling({ settings, reload }: InstanceSection) {
  const client = useWicaClient()
  const { linkedBilling } = settings
  const [changing, setChanging] = useState(false)
  const button = useFocusBack(changing)
  const removal = useConfirm(() => client.removeLinkedBilling(), reload)
  const [typed, setTyped] = useState<Record<string, string>>({ ...linkedBilling })
  const field = (name: string) => clean(typed[name] ?? '')
  return (
    <Stack>
      <Heading level={3}>Linked Claude organizations</Heading>
      <P>
        People link their Claude organization, which Anthropic then bills for what they use here.
      </P>
      {changing ? (
        <SettingForm
          label="The registration with Anthropic"
          saved="People can link their Claude organization."
          wrong={() =>
            BILLING.some(([name]) => name !== 'workspaceId' && field(name) === '')
              ? 'Give the four identifiers of the registration.'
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
              label={label}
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
            label={linkedBilling === null ? 'Set the registration' : 'Change the registration'}
          />
          {linkedBilling === null ? null : (
            <Button variant="quiet" onClick={() => removal.ask(undefined)} label="Remove" />
          )}
        </Row>
      )}
      <Confirm
        {...removal.props}
        title="Remove the registration"
        action="Remove"
        question="Stop offering people to link their Claude organization? Those who linked one stop reaching its models."
      />
    </Stack>
  )
}
