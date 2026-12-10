// Access to models at one level (ADR 0022): the person's own, an organization's, or this Wica's.
// Each provider connects with an API key or a sign-in, and the notice about the provider's terms
// shows wherever someone connects one.

import type {
  ModelAccessOwner,
  ModelSignInEvent,
  ProviderAccessView,
} from '@workers-intelligence-commons/wica-client'
import {
  useModelAccess,
  useModelSignIn,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Button,
  Dialog,
  Notice,
  SecretField,
  Status,
  TextInput,
} from '@workers-intelligence-commons/components'
import { useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe, signInReason } from '../failures.ts'
import { ProviderLogo } from '../composer/ProviderLogo.tsx'
import { OutLink } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import {
  Aside,
  Empty,
  Failure,
  Help,
  OptionButton,
  P,
  Row,
  RowItem,
  Rows,
  Spacer,
  Stack,
  submitOnEnter,
} from '../ui/kit.tsx'
import { color, space, text } from '../ui/theme.ts'
import { WebText, WebView } from '../ui/web.ts'
import { Confirm, Description, Fold, Loaded, type Scope, useChanges, useConfirm } from './frame.tsx'
import { KEY_PAGES, KNOWN_PROVIDERS } from './key-pages.ts'
import { dateText } from './tree.ts'
import { useFocusWhenOpen } from '../ui/focus.ts'

const accessOwner = (scope: Scope): ModelAccessOwner =>
  scope.kind === 'organization' ? { kind: 'organization', id: scope.id } : scope

function description(scope: Scope, singlePerson: boolean): string {
  switch (scope.kind) {
    case 'person':
      if (singlePerson) return 'Connect the providers whose models write your replies.'
      return 'Connect the providers whose models write your replies. Yours come first, then those this Wica gives everyone.'
    case 'organization':
      return `Access to models that ${scope.name} pays for. Wicamarades that work for ${scope.name} use it, and so do its members when they start a conversation for ${scope.name}.`
    case 'instance':
      return "Access to models that everyone on this Wica can use, after their own access and their organization's."
  }
}

/** Where a provider stands among those most people use, -1 when it is not one of them. */
const known = (p: ProviderAccessView) => KNOWN_PROVIDERS.indexOf(p.id)

/** Connected first, then the known ones in their order and Test; the others fold away. */
const rank = (p: ProviderAccessView) =>
  p.connection !== null && p.connection.kind !== 'always'
    ? 0
    : known(p) >= 0
      ? 1 + known(p)
      : p.connection?.kind === 'always'
        ? 1 + KNOWN_PROVIDERS.length
        : Number.POSITIVE_INFINITY

/**
 * The providers in the order the list shows them: those connected first, then the ones most
 * people use, and the many others behind a fold, `rest`. A search shows every match in `first`.
 */
export function providerGroups(
  providers: readonly ProviderAccessView[],
  search: string,
): { readonly first: ProviderAccessView[]; readonly rest: ProviderAccessView[] } {
  const wanted = search.trim().toLowerCase()
  const sorted = providers.toSorted((a, b) => rank(a) - rank(b))
  if (wanted !== '')
    return { first: sorted.filter((p) => p.name.toLowerCase().includes(wanted)), rest: [] }
  return {
    first: sorted.filter((p) => Number.isFinite(rank(p))),
    rest: sorted.filter((p) => !Number.isFinite(rank(p))),
  }
}

/** The state a provider's row says. */
function stateText(provider: ProviderAccessView): string | null {
  const { connection } = provider
  if (connection === null) return null
  if (connection.kind === 'always')
    return 'Always on. It answers with replies written in advance, so you can try Wica for free.'
  if (connection.kind === 'key')
    return `Connected with an API key on ${dateText(connection.since)}.`
  return provider.signIn?.subscription
    ? `Subscription connected on ${dateText(connection.since)}.`
    : `Signed in on ${dateText(connection.since)}.`
}

export function Models(props: {
  readonly scope: Scope
  /** On a Wica for one person, there is no other access than the person's. */
  readonly singlePerson?: boolean
}) {
  const client = useWicaClient()
  const owner = accessOwner(props.scope)
  const access = useModelAccess(owner)
  const organization = props.scope.kind === 'organization' ? props.scope.name : undefined
  const [search, setSearch] = useState('')
  const [keyFor, setKeyFor] = useState<ProviderAccessView | null>(null)
  const [signInTo, setSignInTo] = useState<ProviderAccessView | null>(null)
  const disconnect = useConfirm(
    (provider: ProviderAccessView) => client.disconnectModel(provider.id, owner),
    access.reload,
    organization,
  )
  return (
    <Stack>
      <Description>{description(props.scope, props.singlePerson === true)}</Description>
      <Loaded
        resource={access}
        label={loading(props.scope)}
        {...(organization ? { organization } : {})}
      >
        {({ notice, providers }) => {
          const { first, rest } = providerGroups(providers, search)
          const row = (provider: ProviderAccessView) => (
            <RowItem key={provider.id} named={provider.id}>
              <View style={styles.logo} aria-hidden>
                <ProviderLogo provider={provider} />
              </View>
              <View style={styles.provider}>
                <WebText style={text.cue}>{provider.name}</WebText>
                {stateText(provider) ? <Aside>{stateText(provider)}</Aside> : null}
              </View>
              <Spacer />
              <View style={styles.buttons}>
                <ProviderButtons
                  provider={provider}
                  onKey={() => setKeyFor(provider)}
                  onSignIn={() => setSignInTo(provider)}
                  onDisconnect={() => disconnect.ask(provider)}
                />
              </View>
            </RowItem>
          )
          return (
            <>
              <TextInput
                label="Find a provider"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {first.length === 0 ? (
                <Empty>No provider matches “{search.trim()}”.</Empty>
              ) : (
                <Rows>{first.map(row)}</Rows>
              )}
              {rest.length === 0 ? null : (
                <Fold title={`${rest.length} more providers`}>
                  <Rows>{rest.map(row)}</Rows>
                </Fold>
              )}
              <Confirm
                {...disconnect.props}
                title="Disconnect"
                action="Disconnect"
                question={`Disconnect ${disconnect.asked?.name ?? ''}? Your conversations and Wicamarades stop using it, unless this Wica or an organization gives access to it.`}
              />
              {keyFor ? (
                <KeyWindow
                  provider={keyFor}
                  notice={notice}
                  owner={owner}
                  onClose={() => setKeyFor(null)}
                  onConnected={() => {
                    setKeyFor(null)
                    void access.reload()
                  }}
                />
              ) : null}
              {signInTo ? (
                <SignInWindow
                  provider={signInTo}
                  notice={notice}
                  owner={owner}
                  onClose={() => {
                    setSignInTo(null)
                    void access.reload()
                  }}
                />
              ) : null}
            </>
          )
        }}
      </Loaded>
    </Stack>
  )
}

const loading = (scope: Scope) =>
  scope.kind === 'person'
    ? 'Loading your models'
    : scope.kind === 'organization'
      ? `Loading the models of ${scope.name}`
      : 'Loading the models of this Wica'

function ProviderButtons(props: {
  readonly provider: ProviderAccessView
  readonly onKey: () => void
  readonly onSignIn: () => void
  readonly onDisconnect: () => void
}) {
  const { provider } = props
  const { connection } = provider
  if (connection?.kind === 'always') return null
  if (connection?.kind === 'key')
    return (
      <Row gap={space[1]}>
        <Button variant="quiet" onClick={props.onKey}>
          Replace the key
        </Button>
        <Button variant="quiet" onClick={props.onDisconnect}>
          Disconnect
        </Button>
      </Row>
    )
  if (connection?.kind === 'sign-in')
    return (
      <Button variant="quiet" onClick={props.onDisconnect}>
        Disconnect
      </Button>
    )
  return (
    <Row gap={space[1]}>
      {provider.apiKey ? (
        <Button variant="quiet" onClick={props.onKey}>
          Add an API key
        </Button>
      ) : null}
      {provider.signIn ? (
        <Button variant="quiet" onClick={props.onSignIn}>
          {provider.signIn.subscription ? 'Connect a subscription' : 'Sign in'}
        </Button>
      ) : null}
    </Row>
  )
}

/** The window that connects a provider with an API key and the values it needs besides. */
export function KeyWindow(props: {
  readonly provider: ProviderAccessView
  readonly notice: string
  readonly owner: ModelAccessOwner
  readonly onClose: () => void
  readonly onConnected: () => void
}) {
  const client = useWicaClient()
  const { provider } = props
  const settings = provider.apiKey?.settings ?? []
  const [key, setKey] = useState('')
  const [env, setEnv] = useState<Record<string, string>>({})
  const changes = useChanges()
  const notice = useNotice()
  const page = KEY_PAGES[provider.id]
  // The person pastes the key at once: the field takes the focus from the window's Close.
  const field = useFocusWhenOpen(true)
  const connect = async () => {
    if (changes.busy) return
    if (!key.trim()) {
      changes.setFailure('Paste a key before you connect.')
      return
    }
    const values = Object.fromEntries(
      Object.entries(env)
        .map(([name, value]) => [name, value.trim()] as const)
        .filter(([, value]) => value !== ''),
    )
    const done = await changes.run(
      () =>
        client.connectModelKey(
          provider.id,
          { key: key.trim(), ...(Object.keys(values).length > 0 ? { env: values } : {}) },
          props.owner,
        ),
      (failure) => keyFailure(provider.name, failure._tag),
    )
    if (done === null) return
    if (done.warning !== undefined)
      notice({
        text: `${provider.name} took the key, but the model Wica tried could not answer: ${done.warning} Turn on the models you want on ${provider.name}'s side.`,
      })
    props.onConnected()
  }
  return (
    <Dialog open onClose={props.onClose} title={`Add an API key for ${provider.name}`}>
      <View style={styles.window}>
        {page === undefined ? null : (
          <OutLink href={page} newTab>
            {`Create a key on ${provider.name}’s site`}
          </OutLink>
        )}
        <SecretField
          ref={field}
          label="API key"
          hint={
            page === undefined
              ? `Create a key on ${provider.name}’s site, then paste it here. Wica never shows it again.`
              : 'Paste it here. Wica never shows it again.'
          }
          value={key}
          onChange={(e) => setKey(e.target.value)}
          {...(settings.length === 0 ? submitOnEnter(() => void connect()) : {})}
        />
        {settings.map((setting) =>
          setting.secret ? (
            <SecretField
              key={setting.name}
              label={setting.label}
              required={setting.required}
              value={env[setting.name] ?? ''}
              onChange={(e) => setEnv({ ...env, [setting.name]: e.target.value })}
            />
          ) : (
            <TextInput
              key={setting.name}
              label={setting.label}
              required={setting.required}
              value={env[setting.name] ?? ''}
              onChange={(e) => setEnv({ ...env, [setting.name]: e.target.value })}
            />
          ),
        )}
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button variant="primary" disabled={changes.busy} onClick={() => void connect()}>
            Connect
          </Button>
        </Row>
      </View>
    </Dialog>
  )
}

/**
 * What the key window says when a key did not connect: the provider refused it, or could not be
 * reached to check it; `null` for a failure the usual words describe.
 */
export function keyFailure(provider: string, tag: string): string | null {
  switch (tag) {
    case 'KeyRefused':
    case 'InvalidRequest':
      return `${provider} refused this key. Check that you copied all of it, or create a new one.`
    case 'ProviderUnreachable':
      return `Wica could not reach ${provider} to check this key. Try again in a moment.`
    default:
      return null
  }
}

/** The last event of the kinds given, in the order they came. */
const lastOf = <T extends ModelSignInEvent['type']>(
  events: readonly ModelSignInEvent[],
  ...types: T[]
) =>
  events.findLast((event): event is Extract<ModelSignInEvent, { type: T }> =>
    (types as string[]).includes(event.type),
  )

/** The window that follows a provider's sign-in step by step; closing it ends the sign-in. */
export function SignInWindow(props: {
  readonly provider: ProviderAccessView
  readonly notice: string
  readonly owner: ModelAccessOwner
  readonly onClose: () => void
}) {
  const { provider } = props
  const signIn = useModelSignIn(props.owner)
  const [answer, setAnswer] = useState('')
  const subscription = provider.signIn?.subscription === true
  const title = subscription
    ? `Connect your ${provider.name} subscription`
    : `Sign in to ${provider.name}`
  const close = () => {
    signIn.cancel()
    props.onClose()
  }
  const step = lastOf(signIn.events, 'open', 'device-code')
  const progress = lastOf(signIn.events, 'progress')
  const done = lastOf(signIn.events, 'done')
  const failed = lastOf(signIn.events, 'failed')
  const send = async (reply: string) => {
    if (!reply) return
    await signIn.answer(reply)
    setAnswer('')
  }
  const page = `${provider.name}'s page`
  // The sign-in starts as the window opens, under the notice about the provider's terms.
  const { start } = signIn
  useEffect(() => start(provider.id), [start, provider.id])

  return (
    <Dialog open onClose={close} title={title} closeLabel="Close">
      <View style={styles.window}>
        {signIn.status === 'done' ? null : <Aside>{props.notice}</Aside>}
        {signIn.status === 'running' ? (
          <>
            {step?.type === 'open' ? (
              <>
                <P>Sign in on {page}, then come back here.</P>
                <Row>
                  {/* Once the page asks for a code, sending it is the next step, and the red. */}
                  <OutLink
                    href={step.url}
                    newTab
                    button={signIn.prompt === null ? 'primary' : 'ink'}
                  >
                    Open {page}
                  </OutLink>
                </Row>
                {/* The prompt's own words say it again, so the instructions step back for it. */}
                {step.instructions && signIn.prompt === null ? (
                  <Help>{step.instructions}</Help>
                ) : null}
              </>
            ) : null}
            {step?.type === 'device-code' ? (
              <>
                <P>Open {page} and type this code:</P>
                <WebText selectable style={styles.code}>
                  {step.code}
                </WebText>
                <Row gap={space[2]}>
                  <Button onClick={() => void navigator.clipboard?.writeText(step.code)}>
                    Copy the code
                  </Button>
                  <OutLink href={step.url} newTab button="primary">
                    Open {page}
                  </OutLink>
                </Row>
                {step.expiresInSeconds ? (
                  <Help>
                    This code works for {Math.max(1, Math.round(step.expiresInSeconds / 60))}{' '}
                    minutes.
                  </Help>
                ) : null}
              </>
            ) : null}
            {signIn.events
              .filter((event) => event.type === 'info')
              .map((event, i) => (
                <View key={i} style={styles.info}>
                  <P>{event.message}</P>
                  {event.links?.map((link) => (
                    <OutLink key={link.url} href={link.url} newTab>
                      {link.label ?? link.url}
                    </OutLink>
                  ))}
                </View>
              ))}
            {signIn.prompt === null ? null : signIn.prompt.kind === 'select' ? (
              <WebView role="group" aria-label={signIn.prompt.message} style={styles.info}>
                <WebText style={text.cue}>{signIn.prompt.message}</WebText>
                {signIn.prompt.options.map((option) => (
                  <OptionButton
                    key={option.id}
                    label={option.label}
                    description={option.description}
                    onPress={() => void send(option.id)}
                  />
                ))}
              </WebView>
            ) : (
              <>
                {signIn.prompt.kind === 'text' ? (
                  <TextInput
                    label={signIn.prompt.message}
                    placeholder={signIn.prompt.placeholder}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    {...submitOnEnter(() => void send(answer.trim()))}
                  />
                ) : (
                  <SecretField
                    label={signIn.prompt.message}
                    {...(signIn.prompt.kind === 'code'
                      ? {}
                      : { placeholder: signIn.prompt.placeholder })}
                    value={answer}
                    onChange={(e) => setAnswer(e.target.value)}
                    {...submitOnEnter(() => void send(answer.trim()))}
                  />
                )}
                <Row>
                  <Button variant="primary" onClick={() => void send(answer.trim())}>
                    Send
                  </Button>
                </Row>
              </>
            )}
            {signIn.prompt === null && progress ? (
              <Status kind="running">{progress.message}</Status>
            ) : null}
            {step === undefined && signIn.prompt === null && progress === undefined ? (
              <Status kind="running">Waiting for {provider.name}</Status>
            ) : null}
          </>
        ) : null}
        {signIn.status === 'done' && done ? (
          <>
            <P>{provider.name} is connected.</P>
            {done.warning ? (
              <>
                <Notice title="About subscriptions">{done.warning}</Notice>
                <Row>
                  <Button variant="primary" onClick={props.onClose}>
                    I understand
                  </Button>
                </Row>
              </>
            ) : (
              <Row>
                <Button variant="primary" onClick={props.onClose}>
                  Done
                </Button>
              </Row>
            )}
          </>
        ) : null}
        {signIn.status === 'failed' ? (
          <>
            <Failure>
              {failed?.code === 'expired' || signIn.failure?._tag === 'UnknownSignIn'
                ? 'This sign-in expired or was already used. Start it again.'
                : failed
                  ? signInReason(failed.reason)
                  : signIn.failure
                    ? describe(signIn.failure)
                    : null}
            </Failure>
            <Row>
              <Button variant="primary" onClick={() => signIn.start(provider.id)}>
                Start again
              </Button>
            </Row>
          </>
        ) : null}
        {signIn.status === 'running' && signIn.failure ? (
          <Failure>
            {signIn.failure._tag === 'UnknownSignIn'
              ? 'This sign-in expired or was already used. Start it again.'
              : describe(signIn.failure)}
          </Failure>
        ) : null}
      </View>
    </Dialog>
  )
}

const styles = StyleSheet.create({
  provider: { flexShrink: 1, flexBasis: 240, flexGrow: 1, gap: space[1] },
  // On a narrow screen the buttons go one under the other rather than past the edge.
  buttons: { flexShrink: 1, maxWidth: '100%' },
  logo: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: color.lineStrong,
    borderRadius: 3,
  },
  window: { gap: space[4], minWidth: 280 },
  info: { gap: space[2] },
  code: { ...text.heading, letterSpacing: 4 },
})
