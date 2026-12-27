// Access to models at one level (ADR 0022): the person's own, an organization's, or this Wica's.
// The providers come in the order people prefer them, each with its sign-in first where Wica runs
// one and its API key last (ADR 0050), and the notice about the provider's terms shows wherever
// someone connects one. Under them, the model servers this level added, each reached directly or
// through one of the person's machines (ADR 0049).

import type {
  MachineView,
  ModelAccessOwner,
  ModelServerApi,
  ModelServerView,
  ModelSignInEvent,
  ProviderAccessView,
} from '@workers-intelligence-commons/wica-client'
import {
  useModelAccess,
  useModelSignIn,
  useResource,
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
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe, SIGN_IN_GONE, signInReason } from '../failures.ts'
import { ProviderLogo } from '../composer/ProviderLogo.tsx'
import { OutLink, OutButton } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import {
  Aside,
  Choice,
  Failure,
  Heading,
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
import { Confirm, Description, Loaded, type Scope, useChanges, useConfirm } from './frame.tsx'
import { KEY_PAGES } from './key-pages.ts'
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

/** The Test provider's id (ADR 0022), whose replies are written in advance. */
export const TEST_PROVIDER = 'test'

/** What a provider that is always there gives: Test's replies, or a model of this Wica. */
export const alwaysText = (provider: Pick<ProviderAccessView, 'id'>) =>
  provider.id === TEST_PROVIDER
    ? 'Replies written in advance, to try Wica for free.'
    : 'Ready on this Wica: nothing to connect.'

/** The state a provider's row says. */
function stateText(provider: ProviderAccessView): string | null {
  const { connection } = provider
  if (connection === null) return null
  if (connection.kind === 'always') return `Always on. ${alwaysText(provider)}`
  if (connection.kind === 'key')
    return `Connected with an API key on ${dateText(connection.since)}.`
  return provider.signIn?.subscription
    ? `Your plan, connected on ${dateText(connection.since)}.`
    : `Signed in on ${dateText(connection.since)}.`
}

export function Models(props: {
  readonly scope: Scope
  /** On a Wica for one person, there is no other access than the person's. */
  readonly singlePerson?: boolean
  /** Called once a sign-in connected a provider, for the page that goes on from there. */
  readonly onSignedIn?: () => void
}) {
  const client = useWicaClient()
  const owner = accessOwner(props.scope)
  const access = useModelAccess(owner)
  const organization = props.scope.kind === 'organization' ? props.scope.name : undefined
  const [keyFor, setKeyFor] = useState<ProviderAccessView | null>(null)
  const [signInTo, setSignInTo] = useState<ProviderAccessView | null>(null)
  const [addingServer, setAddingServer] = useState(false)
  const machines = useResource((c) => c.machines())
  const disconnect = useConfirm(
    (provider: Pick<ProviderAccessView, 'id' | 'name'>) =>
      client.disconnectModel(provider.id, owner),
    access.reload,
    organization,
  )
  const removeServer = useConfirm(
    (server: ModelServerView) => client.removeModelServer(server.id, owner),
    access.reload,
    organization,
  )
  const machineList = machines.state === 'ready' ? machines.value.machines : []
  return (
    <Stack>
      <Description>{description(props.scope, props.singlePerson === true)}</Description>
      <Loaded
        resource={access}
        label={loading(props.scope)}
        {...(organization ? { organization } : {})}
      >
        {({ notice, providers, servers, withdrawn }) => {
          const row = (provider: ProviderAccessView) => (
            <RowItem key={provider.id} named={provider.id}>
              <View style={styles.logo} aria-hidden>
                <ProviderLogo provider={provider} />
              </View>
              <View style={styles.provider}>
                <WebText style={text.cue}>{provider.name}</WebText>
                {stateText(provider) ? <Help>{stateText(provider)}</Help> : null}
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
              <Rows>{providers.map(row)}</Rows>
              {withdrawn.length === 0 ? null : (
                <>
                  <Heading level={3}>No longer offered here</Heading>
                  <P>
                    This Wica stopped offering these providers, so none of their models answers. It
                    still keeps the key or the sign-in you gave, until you disconnect it.
                  </P>
                  <Rows>
                    {withdrawn.map((provider) => (
                      <RowItem key={provider.id} named={provider.id}>
                        <View style={styles.logo} aria-hidden>
                          <ProviderLogo provider={provider} />
                        </View>
                        <View style={styles.provider}>
                          <WebText style={text.cue}>{provider.name}</WebText>
                          <Help>{`Kept since ${dateText(provider.since)}.`}</Help>
                        </View>
                        <Spacer />
                        <Button
                          variant="quiet"
                          onClick={() => disconnect.ask(provider)}
                          label="Disconnect"
                        />
                      </RowItem>
                    ))}
                  </Rows>
                </>
              )}
              <Heading level={3}>Your own model servers</Heading>
              <P>
                A model server runs models on a computer of yours, such as llama.cpp or vLLM. Wica
                reaches it at its address, or through one of your machines when only that machine
                can reach it.
              </P>
              {servers.length === 0 ? null : (
                <Rows>
                  {servers.map((server) => (
                    <RowItem key={server.id} named={server.id}>
                      <View style={styles.logo} aria-hidden>
                        <ProviderLogo provider={{ ...server, logo: null }} />
                      </View>
                      <View style={styles.provider}>
                        <WebText style={text.cue}>{server.name}</WebText>
                        <Help>{serverLine(server, machineList)}</Help>
                      </View>
                      <Spacer />
                      <Button
                        variant="quiet"
                        onClick={() => removeServer.ask(server)}
                        label="Remove"
                      />
                    </RowItem>
                  ))}
                </Rows>
              )}
              <Row>
                <Button
                  variant="quiet"
                  onClick={() => setAddingServer(true)}
                  label="Add a model server"
                />
              </Row>
              <Confirm
                {...removeServer.props}
                title="Remove the server"
                action="Remove"
                question={`Remove ${removeServer.asked?.name ?? ''}? Your conversations and Wicamarades stop using its models. The server itself keeps running.`}
              />
              {addingServer ? (
                <ServerWindow
                  owner={owner}
                  machines={machineList}
                  onClose={() => setAddingServer(false)}
                  onAdded={() => {
                    setAddingServer(false)
                    void access.reload()
                  }}
                />
              ) : null}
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
                  {...(props.onSignedIn
                    ? {
                        onConnected: () => {
                          setSignInTo(null)
                          void access.reload()
                          props.onSignedIn?.()
                        },
                      }
                    : {})}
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
        <Button variant="quiet" onClick={props.onKey} label="Replace the key" />
        <Button variant="quiet" onClick={props.onDisconnect} label="Disconnect" />
      </Row>
    )
  if (connection?.kind === 'sign-in')
    return <Button variant="quiet" onClick={props.onDisconnect} label="Disconnect" />
  // The sign-in comes first where there is one, and the key last (ADR 0050).
  return (
    <Row gap={space[1]}>
      {provider.signIn ? (
        <Button variant="quiet" onClick={props.onSignIn} label={provider.signIn.name} />
      ) : null}
      {provider.apiKey ? (
        <Button variant="quiet" onClick={props.onKey} label="Add an API key" />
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
          <OutLink href={page} newTab alone>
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
          <Button
            variant="primary"
            busy={changes.busy}
            onClick={() => void connect()}
            label="Connect"
          />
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
  /**
   * Called once the provider is connected, with no click when the sign-in has nothing to warn
   * about, and after the person read the warning when it has one: the page that opened the window
   * goes on from there. Absent, the window ends with a button the person presses.
   */
  readonly onConnected?: () => void
}) {
  const { provider } = props
  const signIn = useModelSignIn(props.owner)
  const [answer, setAnswer] = useState('')
  const title = provider.signIn?.name ?? `Sign in to ${provider.name}`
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
  const connected = useRef(props.onConnected)
  connected.current = props.onConnected
  const needsReading = Boolean(done?.warning)
  const isDone = done !== undefined
  useEffect(() => {
    if (isDone && !needsReading) connected.current?.()
  }, [isDone, needsReading])

  return (
    <Dialog open onClose={close} title={title} closeLabel="Close">
      <View style={styles.window}>
        {signIn.status === 'done' ? null : <Aside>{props.notice}</Aside>}
        {signIn.status === 'running' ? (
          <>
            {step?.type === 'open' ? (
              <>
                <P>Sign in on {page}. Wica connects it once you come back here.</P>
                <Row>
                  {/* Once the page asks for a code, sending it is the next step, and the red. */}
                  <OutButton
                    href={step.url}
                    newTab
                    look={signIn.prompt === null ? 'primary' : 'ink'}
                    label={`Open ${page}`}
                  />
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
                  <Button
                    onClick={() => void navigator.clipboard?.writeText(step.code)}
                    label="Copy the code"
                  />
                  <OutButton href={step.url} newTab look="primary" label={`Open ${page}`} />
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
                    <OutLink key={link.url} href={link.url} newTab alone>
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
                  <Button variant="primary" onClick={() => void send(answer.trim())} label="Send" />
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
                <Notice title="about subscriptions">{done.warning}</Notice>
                <Row>
                  <Button
                    variant="primary"
                    onClick={props.onConnected ?? props.onClose}
                    label="I understand"
                  />
                </Row>
              </>
            ) : (
              <Row>
                <Button variant="primary" onClick={props.onClose} label="Done" />
              </Row>
            )}
          </>
        ) : null}
        {signIn.status === 'failed' ? (
          <>
            <Failure>
              {failed?.code === 'expired' || signIn.failure?._tag === 'UnknownSignIn'
                ? SIGN_IN_GONE
                : failed
                  ? signInReason(failed.reason)
                  : signIn.failure
                    ? describe(signIn.failure)
                    : null}
            </Failure>
            <Row>
              <Button
                variant="primary"
                onClick={() => signIn.start(provider.id)}
                label="Start again"
              />
            </Row>
          </>
        ) : null}
        {signIn.status === 'running' && signIn.failure ? (
          <Failure>
            {signIn.failure._tag === 'UnknownSignIn' ? SIGN_IN_GONE : describe(signIn.failure)}
          </Failure>
        ) : null}
      </View>
    </Dialog>
  )
}

/** Where a server is and how Wica reaches it, as its row says it. */
export function serverLine(server: ModelServerView, machines: readonly MachineView[]): string {
  const machine = machines.find((m) => m.id === server.machine)?.name ?? server.machine
  const path = machine === null ? 'directly' : `through ${machine}`
  return `${server.baseUrl}, reached ${path}${server.key ? ', with a key' : ''}.`
}

const DIRECT = ''

/** The window that adds a model server: its name, its address, its API, its path and its key. */
function ServerWindow(props: {
  readonly owner: ModelAccessOwner
  readonly machines: readonly MachineView[]
  readonly onClose: () => void
  readonly onAdded: () => void
}) {
  const client = useWicaClient()
  const changes = useChanges()
  const [name, setName] = useState('')
  const [baseUrl, setBaseUrl] = useState('')
  const [api, setApi] = useState<ModelServerApi>('chat-completions')
  const [machine, setMachine] = useState(DIRECT)
  const [key, setKey] = useState('')
  const field = useFocusWhenOpen(true)
  const through = props.machines.find((m) => m.id === machine)?.name
  const add = async () => {
    if (changes.busy) return
    if (!name.trim() || !baseUrl.trim()) {
      changes.setFailure('Give the server a name and its address.')
      return
    }
    const done = await changes.run(
      () =>
        client.addModelServer(
          {
            name: name.trim(),
            baseUrl: baseUrl.trim(),
            api,
            ...(machine === DIRECT ? {} : { machine }),
            ...(key.trim() ? { key: key.trim() } : {}),
          },
          props.owner,
        ),
      (failure) => serverFailure(failure._tag, through),
    )
    if (done !== null) props.onAdded()
  }
  return (
    <Dialog open onClose={props.onClose} title="Add a model server">
      <View style={styles.window}>
        <TextInput
          ref={field}
          label="Name"
          hint="How you will recognize its models, such as Llama at home."
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <TextInput
          label="Address"
          type="url"
          hint="The address of its API, such as http://192.168.1.20:8080/v1."
          value={baseUrl}
          onChange={(e) => setBaseUrl(e.target.value)}
        />
        <Choice
          label="It speaks"
          hint="llama.cpp, vLLM and Ollama speak Chat Completions."
          options={[
            { value: 'chat-completions', label: 'Chat Completions' },
            { value: 'responses', label: 'Responses' },
          ]}
          value={api}
          onChange={setApi}
        />
        {props.machines.length === 0 ? null : (
          <Choice
            label="Wica reaches it"
            hint="Through a machine when the server is on a network only that machine reaches."
            options={[
              { value: DIRECT, label: 'Directly' },
              ...props.machines.map((m) => ({ value: m.id, label: `Through ${m.name}` })),
            ]}
            value={machine}
            onChange={setMachine}
          />
        )}
        <SecretField
          label="Key"
          hint="Only if the server asks for one. Wica never shows it again."
          value={key}
          onChange={(e) => setKey(e.target.value)}
          {...submitOnEnter(() => void add())}
        />
        <Failure>{changes.failure}</Failure>
        <Row>
          <Button variant="primary" busy={changes.busy} onClick={() => void add()} label="Add" />
        </Row>
      </View>
    </Dialog>
  )
}

/** What the server window says when a server was not added; `null` for the usual words. */
export function serverFailure(tag: string, machine?: string): string | null {
  switch (tag) {
    case 'KeyRefused':
      return 'The server refused this key.'
    case 'ProviderUnreachable':
      return machine === undefined
        ? 'Wica could not reach a model server at this address. Check the address, and that the server runs.'
        : `${machine} could not reach a model server at this address. Check the address, that the server runs, and that ${machine} is online.`
    case 'InvalidRequest':
      return 'This address cannot be a model server’s. It starts with http:// or https:// and holds no key.'
    default:
      return null
  }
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
