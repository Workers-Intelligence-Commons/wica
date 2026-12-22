// Setup, full screen, with no rail and no sidebar (the wica-interface skill, "The house crab"): three
// steps, a model, the tools, then the first Wicamarade. On each step the house crab walks over the
// screen holding the step's text up on its card, the focal point; the step's choices are pieces of
// paper laid around it; three stones say how far the person is; "Next" is the only red button.
// Every step can be skipped and found again later: the models and the services in Settings, a new
// Wicamarade in the hall. Once setup ends, finished or skipped, Wica keeps that for the person and
// it never shows again.

import type {
  AccountView,
  CatalogEntryView,
  ConnectorView,
  ProviderAccessView,
} from '@workers-intelligence-commons/wica-client'
import {
  type Resource,
  useConnectorCatalog,
  useModelAccess,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import {
  Badge,
  Button,
  Dialog,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { Crab } from '@workers-intelligence-commons/wica-crab'
import { type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ProviderLogo } from '../composer/ProviderLogo.tsx'
import { describe } from '../failures.ts'
import type { Route } from '../navigation.ts'
import { HouseCrab } from '../rooms/HouseCrab.tsx'
import {
  ConnectorWindow,
  type ConnectorWindowState,
  ServiceLogo,
  signInOutcome,
  useServiceSignIn,
} from '../settings/Connectors.tsx'
import { ConnectionLine } from '../shell/ConnectionLine.tsx'
import { useChanges } from '../settings/frame.tsx'
import { alwaysText, KeyWindow, Models, SignInWindow, TEST_PROVIDER } from '../settings/Models.tsx'
import { Failure, submitOnEnter, WicaMark, Unread } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { typesHere } from '../ui/pointer.ts'
import {
  keepPlace,
  type SetupPlace,
  type SetupStep,
  STEP_WORDS,
  STEPS,
  stepAfter,
  stepBefore,
} from './setup.ts'

/** How long the crab takes to walk to its place for a step, under the 500 ms of every move. */
export const WALK_MS = 450

/** The text the house crab holds up on each step. */
export const CARDS: Readonly<Record<SetupStep, { readonly title: string; readonly text: string }>> =
  {
    // What Wica is opens the first step, whose choice it explains, rather than a step of its own.
    model: {
      title: 'A model',
      text: 'You talk with Wicamarades here: helpers that work for you, each in its own room. A model writes their replies.',
    },
    tools: {
      title: 'Your tools',
      text: 'A Wicamarade can work in the services you already use. Connect the ones you want, or go on without.',
    },
    wicamarade: {
      title: 'Your first Wicamarade',
      text: 'It works for you: you talk to it and ask it things. Give it a name.',
    },
  }

/** The card once the first Wicamarade is born. */
export const bornCard = (name: string) => ({
  title: `${name} is here`,
  text: 'Go into its room and ask it what it can do.',
})

/** How many providers setup lays out as cards; every other one is in the list of all providers. */
const PROVIDERS_SHOWN = 4

/** Whether a provider answers already, with nothing to connect. */
const ready = (p: ProviderAccessView) => p.connection !== null

/** The models that answer already first, Test after the real ones, then those to connect. */
const rank = (p: ProviderAccessView) => (!ready(p) ? 2 : p.id === TEST_PROVIDER ? 1 : 0)

/**
 * The providers setup lays out: those ready to use, so that a person who knows none of the names
 * sees first that they can go on, then the others in the order people prefer them, as Wica lists
 * them (ADR 0050).
 */
export function shownProviders(providers: readonly ProviderAccessView[]): ProviderAccessView[] {
  const sorted = providers.toSorted((a, b) => rank(a) - rank(b))
  return [...sorted.filter(ready), ...sorted.filter((p) => !ready(p)).slice(0, PROVIDERS_SHOWN)]
}

/** What the step of the model says first: whether the person can simply go on, and what to expect. */
export function readyText(providers: readonly ProviderAccessView[]): string {
  const real = providers.filter((p) => ready(p) && p.id !== TEST_PROVIDER)
  if (real.length > 0) return 'A model is ready. Go on, or connect one of your own.'
  return providers.some(ready)
    ? 'Go on and try Wica with Test, whose replies are written in advance. For real answers, connect a model.'
    : 'Connect a model to get answers, now or later in Settings.'
}

export function Setup(props: {
  readonly personId: string
  readonly account: AccountView
  readonly place: SetupPlace
  /** Setup ended, finished or skipped; the page goes to `to`. */
  readonly onEnd: (to: Route) => void
}) {
  const client = useWicaClient()
  const [place, setPlace] = useState(props.place)
  const [failure, setFailure] = useState<string | null>(null)
  /** Whether the person went on without a name, which the name's field says itself. */
  const [unnamed, setUnnamed] = useState(0)
  const [busy, setBusy] = useState(false)
  const [name, setName] = useState('')
  const connectors = useResource((c) => c.connectors())
  const { step } = place
  const at = STEPS.indexOf(step)

  const go = (next: SetupPlace) => {
    keepPlace(props.personId, next)
    setFailure(null)
    setUnnamed(0)
    setPlace(next)
  }
  const end = async (to: Route) => {
    setBusy(true)
    const ended = await client.endSetup()
    setBusy(false)
    if (!ended.ok) return setFailure(describe(ended.failure))
    props.onEnd(to)
  }
  const born = place.born
  const bornName = name.trim() || 'Your Wicamarade'

  const next = async () => {
    if (busy) return
    const after = stepAfter(step)
    if (after !== null) return go({ step: after, born: null })
    if (born !== null) return end({ page: 'agent', agentId: born })
    if (!name.trim()) return setUnnamed((times) => times + 1)
    setBusy(true)
    setFailure(null)
    // Like a Wicamarade made in the hall, it uses every service the person connected.
    const made = await client.createAgent({
      name: name.trim(),
      connectors: connectors.state === 'ready' ? connectors.value.connectors.map((c) => c.id) : [],
    })
    setBusy(false)
    if (!made.ok) return setFailure(describe(made.failure))
    go({ step, born: made.value.id })
  }
  /** Back to the step before, which keeps what the person chose there. */
  const back = () => {
    if (busy) return
    const before = stepBefore(step)
    if (before !== null) go({ step: before, born: null })
  }
  const skip = () => {
    if (busy) return
    void end({ page: 'home' })
  }

  const card = born !== null ? bornCard(bornName) : CARDS[step]
  const walker = useWalk(step)
  // Each step moves the focus to the text of its card, which a screen reader then reads.
  const first = useRef(true)
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false
      return
    }
    // The step of the name asks for words: its field takes the cursor (NameChoice).
    if (step === 'wicamarade' && born === null && typesHere()) return
    const carrier = walker.current as HTMLElement | null
    const title = carrier?.querySelector<HTMLElement>('h1, [role="heading"]')
    title?.setAttribute('tabindex', '-1')
    title?.focus({ preventScroll: true })
  }, [step, born])

  return (
    <WebView role="main" style={classes(`wica-setup wica-setup-${step}`)}>
      <ConnectionLine />
      <WebView style={classes('wica-setup-stage')}>
        <WebView style={classes('wica-setup-head')}>
          <WicaMark height={36} />
        </WebView>
        <WebView style={classes('wica-setup-floor')}>
          <WebView ref={walker as never} style={classes('wica-setup-carrier')}>
            <HouseCrab look="wica-setup-crab">
              <WebView
                role="region"
                aria-label={`Step ${at + 1} of ${STEPS.length}: ${card.title}`}
                style={classes('wica-setup-card')}
              >
                <WebText style={classes('wica-tape wica-setup-tape')}>
                  Step {at + 1} of {STEPS.length}
                </WebText>
                <WebText role="heading" aria-level={1} style={classes('wica-setup-title')}>
                  {card.title}
                </WebText>
                <WebText style={classes('wica-setup-text')}>{card.text}</WebText>
              </WebView>
            </HouseCrab>
          </WebView>
          <WebView
            key={step}
            role="group"
            aria-label={STEP_WORDS[step]}
            style={classes('wica-setup-choices')}
          >
            {step === 'model' ? (
              <ModelChoices
                onConnected={() => {
                  const after = stepAfter(step)
                  if (after !== null) go({ step: after, born: null })
                }}
              />
            ) : null}
            {step === 'tools' ? (
              <ToolChoices account={props.account} connectors={connectors} />
            ) : null}
            {step === 'wicamarade' ? (
              <NameChoice
                name={name}
                onName={setName}
                unnamed={name.trim() === '' ? unnamed : 0}
                born={born}
                bornName={bornName}
                onSubmit={() => void next()}
              />
            ) : null}
          </WebView>
        </WebView>
      </WebView>
      <WebView role="navigation" aria-label="Setup" style={classes('wica-setup-foot')}>
        <WebView role="list" aria-label="Setting up" style={classes('wica-stones')}>
          {STEPS.map((s, i) => (
            <WebView
              key={s}
              role="listitem"
              aria-label={`${STEP_WORDS[s]}${i < at ? ', done' : i === at ? ', now' : ''}`}
              {...(i === at ? { 'aria-current': 'step' as const } : {})}
              style={classes(
                `wica-stone-item${i < at ? ' wica-stone-done' : i === at ? ' wica-stone-now' : ''}`,
              )}
            >
              <WebView style={classes('wica-stone')} aria-hidden />
              <WebText style={classes('wica-stone-word')}>{STEP_WORDS[s]}</WebText>
            </WebView>
          ))}
        </WebView>
        <WebText style={classes('wica-setup-later')}>
          {step === 'wicamarade'
            ? 'You can make more Wicamarades from Home.'
            : 'You can change this later in Settings.'}
        </WebText>
        <WebView style={classes('wica-setup-buttons')}>
          {at > 0 && born === null ? (
            <Button variant="quiet" disabled={busy} onClick={back} label="Back" />
          ) : null}
          {/* Next already goes on without choosing: only the name asks for something. */}
          {born === null && stepAfter(step) === null ? (
            <Button variant="quiet" disabled={busy} onClick={skip} label="Skip" />
          ) : null}
          <Button
            variant="primary"
            busy={busy}
            onClick={() => void next()}
            label={born === null ? 'Next' : 'Go in'}
          />
        </WebView>
        {failure === null ? null : (
          <WebView style={classes('wica-setup-failure')}>
            <Failure>{failure}</Failure>
          </WebView>
        )}
      </WebView>
    </WebView>
  )
}

const reducedMotion = () =>
  typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * The crab walks to its place for each step: from where it stood, or in from the left edge the
 * first time and wherever its place does not move, such as on a phone, in under 500 ms, its feet
 * bobbing on the way. Under reduced motion it simply stands there.
 */
function useWalk(step: SetupStep) {
  const element = useRef<unknown>(null)
  const last = useRef<number | null>(null)
  useLayoutEffect(() => {
    const node = element.current as HTMLElement | null
    if (!node) return
    const left = node.getBoundingClientRect().left
    const from = last.current
    last.current = left
    if (reducedMotion() || typeof node.animate !== 'function') return
    const dx = from === null || Math.abs(from - left) < 2 ? -Math.min(160, left + 80) : from - left
    node.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], {
      duration: WALK_MS,
      easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)',
    })
    node
      .querySelector('svg')
      ?.animate(
        [
          { transform: 'translateY(0) rotate(0deg)' },
          { transform: 'translateY(-6px) rotate(1.5deg)' },
          { transform: 'translateY(0) rotate(0deg)' },
        ],
        { duration: WALK_MS / 3, iterations: 3 },
      )
  }, [step])
  return element
}

/** A piece of paper laid around the crab: one choice of the step. */
function Paper(props: { readonly label: string; readonly children: ReactNode }) {
  return (
    <WebView role="group" aria-label={props.label} style={classes('wica-paper')}>
      {props.children}
    </WebView>
  )
}

function PaperHead(props: { readonly logo: ReactNode; readonly name: string }) {
  return (
    <WebView style={classes('wica-paper-head')}>
      <WebView style={classes('wica-paper-logo')} aria-hidden>
        {props.logo}
      </WebView>
      <WebText style={classes('wica-paper-name')}>{props.name}</WebText>
    </WebView>
  )
}

/** What a provider's card says it is: a subscription, a key, or the free Test provider. */
export function providerLine(provider: ProviderAccessView): string {
  if (provider.connection?.kind === 'always') return alwaysText(provider)
  const key = provider.apiKey ? ', or an API key' : ''
  if (provider.signIn?.subscription) {
    const offer = subscriptionOf(provider.signIn.name)
    return `Your ${offer === null ? '' : `${offer} `}subscription${key}.`
  }
  if (provider.signIn) return `A sign-in${key}.`
  return 'With an API key, which you copy from your account there.'
}

/**
 * The offer a subscription's sign-in names, such as Claude Pro/Max in "Anthropic (Claude
 * Pro/Max)" or Muse in "Meta (Muse subscription)"; `null` when it names none beside the word.
 */
export function subscriptionOf(signIn: string): string | null {
  const inside = /\(([^)]*)\)/u.exec(signIn)?.[1] ?? signIn
  const offer = inside.replace(/\s*subscription\s*$/iu, '').trim()
  return offer === '' ? null : offer
}

/** Brings a row of the list to the upper third of its window, with what stands just above it. */
function showRow(row: HTMLElement) {
  const box = row.closest<HTMLElement>('.wic-dialog-body')
  if (box === null) return row.scrollIntoView({ block: 'center' })
  const heading = [...box.querySelectorAll<HTMLElement>('h2, h3, h4')].findLast(
    (h) => (h.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
  )
  const top = box.getBoundingClientRect().top
  const from = row.getBoundingClientRect()
  const head = heading?.getBoundingClientRect()
  // The heading shows too when both fit in the window.
  const start = head && from.bottom - head.top < box.clientHeight ? head.top : from.top - 96
  box.scrollTop += start - top - 8
}

/** Step 1: the providers to connect, each on its card, and the list of every provider. */
function ModelChoices(props: { readonly onConnected: () => void }) {
  const access = useModelAccess({ kind: 'person' })
  const [keyFor, setKeyFor] = useState<ProviderAccessView | null>(null)
  const [signInTo, setSignInTo] = useState<ProviderAccessView | null>(null)
  const [all, setAll] = useState(false)
  const listed = access.state === 'ready' ? access.value.providers : null
  // The list opens on the providers the cards did not show: the person asked for the ones below,
  // not for the four they already read.
  useEffect(() => {
    if (!all || listed === null) return
    const extra = listed.find((p) => !shownProviders(listed).some((s) => s.id === p.id))
    if (extra === undefined) return
    let tries = 0
    const find = () => {
      const row = document.querySelector<HTMLElement>(`[data-named="${extra.id}"]`)
      // Its name, and the heading of its group, stay in sight over it.
      if (row !== null) return showRow(row)
      if (++tries < 20) setTimeout(find, 100)
    }
    find()
  }, [all, listed])
  if (access.state === 'loading') return <Skeleton lines={3} label="Loading the providers" />
  if (access.state === 'failed')
    return <Unread onRetry={access.reload}>{describe(access.failure)}</Unread>
  const { notice, providers } = access.value
  return (
    <>
      <WebText role="paragraph" style={classes('wica-setup-ready')}>
        {readyText(providers)}
      </WebText>
      {shownProviders(providers).map((provider) => (
        <Paper key={provider.id} label={provider.name}>
          <PaperHead logo={<ProviderLogo provider={provider} />} name={provider.name} />
          <WebText style={classes('wica-paper-text')}>{providerLine(provider)}</WebText>
          <WebView style={classes('wica-paper-act')}>
            {provider.connection?.kind === 'always' ? (
              <Badge status="admitted">Always on</Badge>
            ) : provider.connection !== null ? (
              <Badge status="admitted">Connected</Badge>
            ) : (
              <>
                <Button
                  onClick={() => (provider.signIn ? setSignInTo(provider) : setKeyFor(provider))}
                  label={provider.signIn && provider.apiKey ? 'Sign in' : 'Connect'}
                />
                {/* The card offers both ways it names: a sign-in, or a key. */}
                {provider.signIn && provider.apiKey ? (
                  <Button variant="quiet" onClick={() => setKeyFor(provider)} label="Use a key" />
                ) : null}
              </>
            )}
          </WebView>
        </Paper>
      ))}
      {providers.length > shownProviders(providers).length ? (
        <Paper label="Every provider">
          <WebText style={classes('wica-paper-name')}>Another provider</WebText>
          <WebText style={classes('wica-paper-text')}>
            Every provider Wica knows, with a key or a sign-in.
          </WebText>
          <WebView style={classes('wica-paper-act')}>
            <Button onClick={() => setAll(true)} label="See them all" />
          </WebView>
        </Paper>
      ) : null}
      {keyFor ? (
        <KeyWindow
          provider={keyFor}
          notice={notice}
          owner={{ kind: 'person' }}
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
          owner={{ kind: 'person' }}
          onClose={() => {
            setSignInTo(null)
            void access.reload()
          }}
          // The sign-in happened on the provider's page, in another tab: setup goes on without a click.
          onConnected={() => {
            setSignInTo(null)
            props.onConnected()
          }}
        />
      ) : null}
      <Dialog
        open={all}
        title="Every provider"
        onClose={() => {
          setAll(false)
          void access.reload()
        }}
      >
        {all ? (
          <Models
            scope={{ kind: 'person' }}
            onSignedIn={() => {
              setAll(false)
              props.onConnected()
            }}
          />
        ) : null}
      </Dialog>
    </>
  )
}

/** Whether a service of the catalog has an account ready among the person's own services. */
const readyFor = (entry: Pick<CatalogEntryView, 'id'>, connectors: readonly ConnectorView[]) =>
  connectors.some(
    (c) =>
      c.catalogId === entry.id &&
      c.owner.kind === 'person' &&
      c.accounts.some((a) => a.status === 'ready'),
  )

/**
 * Step 2: the services of Wica's catalog, each on its card; a suite takes one card for all its
 * services, which Settings still lists one by one.
 */
function ToolChoices(props: {
  readonly account: AccountView
  readonly connectors: Resource<{ connectors: ConnectorView[] }>
}) {
  const { connectors } = props
  const catalog = useConnectorCatalog()
  const reload = async () => {
    await Promise.all([connectors.reload(), catalog.reload()])
  }
  const changes = useChanges(reload)
  const [window, setWindow] = useState<ConnectorWindowState | null>(null)
  /** The service the person last tried to connect, whose card says what went wrong. */
  const [trying, setTrying] = useState<string | null>(null)
  const entries = catalog.state === 'ready' ? catalog.value.entries : []
  const suites = catalog.state === 'ready' ? catalog.value.suites : []
  const service = useServiceSignIn({
    scope: { kind: 'person' },
    connectors,
    entries,
    changes,
    onWindow: setWindow,
  })
  const outcome = signInOutcome(typeof location === 'undefined' ? '' : location.search)
  if (catalog.state === 'loading' || connectors.state === 'loading')
    return <Skeleton lines={3} label="Loading the services" />
  if (catalog.state === 'failed')
    return <Unread onRetry={catalog.reload}>{describe(catalog.failure)}</Unread>
  const own = connectors.state === 'ready' ? connectors.value.connectors : []
  const inSuite = new Set(suites.flatMap((suite) => suite.services))
  return (
    <>
      {outcome ? (
        <WebView role="status" style={classes('wica-setup-outcome')}>
          <WebText>{outcome}</WebText>
        </WebView>
      ) : null}
      {suites.map((suite) => {
        const connected = suite.services.every((id) => readyFor({ id }, own))
        return (
          <Paper key={suite.id} label={suite.name}>
            <PaperHead
              logo={<ServiceLogo name={suite.name} logo={suite.logo} />}
              name={suite.name}
            />
            <WebText style={classes('wica-paper-text')}>{suite.description}</WebText>
            <WebView style={classes('wica-paper-act')}>
              {connected ? (
                <Badge status="admitted">Connected</Badge>
              ) : (
                <Button
                  busy={changes.busy && trying === suite.id}
                  disabled={changes.busy}
                  onClick={() => {
                    setTrying(suite.id)
                    void service.connectSuite(suite)
                  }}
                  label={
                    trying === suite.id && changes.failure !== null ? 'Try again' : 'Connect all'
                  }
                />
              )}
            </WebView>
            {trying === suite.id && changes.failure !== null ? (
              <Failure>{changes.failure}</Failure>
            ) : null}
          </Paper>
        )
      })}
      {entries
        .filter((entry) => !inSuite.has(entry.id))
        .map((entry) => (
          <Paper key={entry.id} label={entry.name}>
            <PaperHead
              logo={<ServiceLogo name={entry.name} logo={entry.logo} />}
              name={entry.name}
            />
            <WebText style={classes('wica-paper-text')}>{entry.description}</WebText>
            <WebView style={classes('wica-paper-act')}>
              {readyFor(entry, own) ? (
                <Badge status="admitted">Connected</Badge>
              ) : (
                <Button
                  busy={changes.busy && trying === entry.id}
                  disabled={changes.busy}
                  onClick={() => {
                    setTrying(entry.id)
                    void service.connect(entry)
                  }}
                  label={trying === entry.id && changes.failure !== null ? 'Try again' : 'Connect'}
                />
              )}
            </WebView>
            {trying === entry.id && changes.failure !== null ? (
              <Failure>{changes.failure}</Failure>
            ) : null}
          </Paper>
        ))}
      {changes.failure === null || trying !== null ? null : <Failure>{changes.failure}</Failure>}
      {window ? (
        <ConnectorWindow
          window={window}
          entry={service.entryOf(window.connector)}
          service={service.serviceName(window.connector)}
          account={props.account}
          organization={undefined}
          onClose={() => setWindow(null)}
          onDone={async (next) => {
            setWindow(next)
            await reload()
          }}
          onSignIn={(connector, a) => void service.signIn(connector, a)}
        />
      ) : null}
    </>
  )
}

/** Step 3: the name of the first Wicamarade, then its crab, born. */
function NameChoice(props: {
  readonly name: string
  readonly onName: (name: string) => void
  readonly born: string | null
  readonly bornName: string
  /** How many times the person went on without a name. */
  readonly unnamed: number
  readonly onSubmit: () => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const { born, unnamed } = props
  useEffect(() => {
    if (born === null && (unnamed > 0 || typesHere())) field.current?.focus()
  }, [born, unnamed])
  if (props.born !== null)
    return (
      <WebView style={classes('wica-paper wica-born')}>
        <WebText style={classes('wica-door-plate wica-born-plate')}>{props.bornName}</WebText>
        <WebView style={classes('wica-born-crab')}>
          <Crab seed={props.born} size={120} label={`The crab of ${props.bornName}`} />
        </WebView>
      </WebView>
    )
  return (
    <WebView style={classes('wica-paper')}>
      <TextInput
        label="Its name"
        hint="Who it is for you, such as Paperwork or Garden."
        value={props.name}
        ref={field}
        {...(unnamed > 0 ? { error: 'Give it a name first, or skip this step.' } : {})}
        onChange={(e) => props.onName(e.target.value)}
        maxLength={200}
        {...submitOnEnter(props.onSubmit)}
      />
    </WebView>
  )
}
