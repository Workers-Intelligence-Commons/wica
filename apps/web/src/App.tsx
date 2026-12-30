// The interface: Wica's client for the origin that served the page, the person's session, and
// the frame around the page the address names, which Expo Router draws from its file of `src/app`
// (ADR 0041). The browser's session cookie signs every request in. A visitor without a session
// signs in; one who came by the link of a room sees that room (ADR 0087).

import { createWicaClient, type WicaClient } from '@workers-intelligence-commons/wica-client'
import {
  AroundProvider,
  WicaProvider,
  useAccount,
  useConversations,
  useModels,
  useWayIn,
  useSession,
  useWicaClient,
  useResource,
} from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe } from './failures.ts'
import { ComponentWords } from './language/ComponentWords.tsx'
import { say, useWords } from './language/i18n.ts'
import { serverAddress } from './server.ts'
import { ExplainProvider } from './explain/Explain.tsx'
import { navigate, pathOf, type Route, useRoute } from './navigation.ts'
import { startWorker } from './notifications/device.ts'
import { FollowNotifications } from './notifications/Follow.tsx'
import { followLeaving, keptAnswers, leave, owesSignOut, replicas, sendSettled } from './forget.ts'
import { FrameContext } from './pages.tsx'
import { MovedLine } from './shell/MovedLine.tsx'
import { TurnedAwayLine } from './shell/TurnedAwayLine.tsx'
import { useAddressBook } from './shell/addresses.ts'
import { PageTitle, RoomTitle } from './shell/title.tsx'
import { NoticesProvider, useNotice } from './notices.tsx'
import { Consents } from './screens/Consents.tsx'
import { BanksProvider } from './spending/banks.ts'
import { AccountRequestsProvider } from './people/account-requests.ts'
import { GuestEntry, PaidLine, useSigning } from './people/GuestOfBank.tsx'
import { GuestPages } from './people/GuestPages.tsx'
import { forgetCopy, forgetRoom, keptCopy, keptRoom } from './people/kept.ts'
import { usePeople, useRooms } from './people/people.ts'
import { Shell, withRooms } from './screens/Shell.tsx'
import { Arrival } from './screens/Arrival.tsx'
import { SignIn } from './screens/SignIn.tsx'
import { Blocking } from './rooms/HouseCrab.tsx'
import { startsWorkFor } from './settings/tree.ts'
import { Setup } from './setup/Setup.tsx'
import { setupDue } from './setup/setup.ts'
import { LooksProvider } from './rooms/looks.tsx'
import { YoloProvider } from './rooms/yolo.tsx'
import { RoomsProvider } from './rooms/watch.tsx'
import { WordsLeft } from './rooms/WordsLeft.tsx'
import { JUST_ME, Rail } from './shell/Rail.tsx'
import { RoomList } from './shell/RoomList.tsx'
import { OrganizationProvider, useOrganizationPlace } from './shell/organization.tsx'
import { readButtons } from './buttons/own.ts'
import { applyDisplay, readDisplay } from './shell/display.ts'
import { OnceProvider } from './conversation/Once.tsx'
import { SendUnsent } from './conversation/SendUnsent.tsx'
import { Caught } from './ui/Caught.tsx'
import { Row, Standalone, Unread, WicaMark } from './ui/kit.tsx'
import { ReadyMarkdown } from './markdown/Markdown'
import { keepFocus } from './ui/keep-focus.ts'
import { watchPerson } from './ui/person-here.ts'
import { guardPresses } from './ui/replaced.ts'
import { useLayout } from './ui/useLayout.ts'
// Metro puts the stylesheets in the build, in this order, and serves them the same way while
// developing; the imports have no value.
// oxlint-disable-next-line import/no-unassigned-import
import '@workers-intelligence-commons/tokens/tokens.css'
// oxlint-disable-next-line import/no-unassigned-import
import '@workers-intelligence-commons/components/styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import './styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import './shell.css'
// oxlint-disable-next-line import/no-unassigned-import
import './house.css'
// oxlint-disable-next-line import/no-unassigned-import
import './rooms/errand.css'
// oxlint-disable-next-line import/no-unassigned-import
import './rooms/decor.css'
// oxlint-disable-next-line import/no-unassigned-import
import './rooms/planned.css'
// oxlint-disable-next-line import/no-unassigned-import
import './screens/wiconseil.css'
// oxlint-disable-next-line import/no-unassigned-import
import './people/people.css'
// oxlint-disable-next-line import/no-unassigned-import
import './spending/spending.css'
// oxlint-disable-next-line import/no-unassigned-import
import './pages/page.css'

// The look this browser kept applies before the first page is drawn, then the one Wica keeps.
applyDisplay()

// Outside the components, which a change of address may draw anew: what held the focus before counts.
if (typeof document !== 'undefined') keepFocus(document)

/** `page`: the page the address names, which Expo Router draws. */
export function App(props: { readonly page: ReactNode }) {
  useEffect(() => (typeof document === 'undefined' ? undefined : guardPresses(window)), [])
  useEffect(() => (typeof document === 'undefined' ? undefined : watchPerson(window)), [])
  useEffect(() => (typeof document === 'undefined' ? undefined : followLeaving()), [])
  // From then on this browser opens Wica without a network too (ADR 0105).
  useEffect(() => void startWorker()?.catch(() => undefined), [])
  const client = useMemo(
    () =>
      createWicaClient({
        url: serverAddress(),
        fetch: sendSettled,
        kept: keptAnswers,
        ...(replicas ? { store: replicas } : {}),
      }),
    [],
  )
  return (
    <WicaProvider client={client}>
      <ComponentWords>
        <NoticesProvider>
          <Caught instead={<Broken />}>
            <Session page={props.page} />
          </Caught>
        </NoticesProvider>
      </ComponentWords>
    </WicaProvider>
  )
}

/** In place of a page that failed to draw, which would otherwise leave an empty window. */
function Broken() {
  const t = useWords()
  return (
    <Standalone>
      <PageTitle route={null} />
      <Blocking
        title={t('common:broke')}
        action={
          <Row>
            <Button
              variant="primary"
              onClick={() => location.reload()}
              label={t('common:loadAgain')}
            />
            <Button
              variant="ink"
              onClick={() => location.assign(pathOf({ page: 'home' }))}
              label={t('common:goHome')}
            />
          </Row>
        }
      >
        {t('common:brokeSafe')}
      </Blocking>
    </Standalone>
  )
}

/** After a sign-in, the page loads again with the new session: every stream starts over. */
const signedIn = (route: Route) => () =>
  location.assign(route.page === 'sign-in' ? pathOf({ page: 'home' }) : location.href)

function Session(props: { readonly page: ReactNode }) {
  const t = useWords()
  const session = useSession()
  const client = useWicaClient()
  // A Wica that runs for one person opens signed in from the command line, with no way back in.
  const way = useWayIn()
  const singlePerson = way.state === 'ready' && way.value.mode === 'single-person'
  const route = useRoute()
  // The page may open without a network as the person this browser kept; when Wica then names
  // someone else, nothing of the first one stays on the page.
  const person = session.state === 'ready' ? session.session.personId : null
  const opened = useRef(person)
  useEffect(() => {
    if (person === null) return
    if (opened.current !== null && opened.current !== person) location.reload()
    opened.current = person
  }, [person])
  if (session.state === 'loading')
    return (
      <View style={styles.fill}>
        <PageTitle route={null} />
        <Skeleton lines={6} label={t('common:loading')} />
      </View>
    )
  // A link that lets someone in opens the same page whether a session is open or not, and so does the code to
  // paste, which is the application's, and the page a model provider sends the browser back to,
  // which may come on another address than the session's, such as 127.0.0.1.
  if (
    route.page === 'enter' ||
    route.page === 'link' ||
    route.page === 'copy' ||
    route.page === 'sign-in-code' ||
    route.page === 'model-sign-in'
  )
    return (
      <>
        <PageTitle route={route} />
        {props.page}
      </>
    )
  if (session.state === 'failed' || session.session.kind !== 'person') {
    const unreached = session.state === 'failed' && session.failure._tag === 'NetworkFailed'
    const signedOut =
      session.state === 'failed'
        ? session.failure._tag === 'Unauthenticated' || (unreached && owesSignOut())
        : session.session.kind === 'guest'
    if (!signedOut && session.state === 'failed')
      return (
        <Standalone saysReach>
          <PageTitle route={null} />
          <WicaMark height={56} />
          <Blocking
            title={t('common:noAnswer')}
            action={
              <Button
                variant="primary"
                onClick={() => (unreached ? client.connection.check() : location.reload())}
                label={t('common:tryAgain')}
              />
            }
          >
            {unreached ? t('common:noAnswerWhy') : describe(session.failure)}
          </Blocking>
        </Standalone>
      )
    if (route.page === 'sign-in')
      return (
        <>
          <PageTitle route={route} />
          <SignIn error={route.error} onSignedIn={signedIn(route)} />
        </>
      )
    if (session.state === 'ready')
      return (
        <AroundProvider>
          <BanksProvider>
            <OrganizationProvider>
              <RoomsProvider currentRoom={roomOf(route)}>
                <YoloProvider>
                  <LooksProvider>
                    <ExplainProvider>
                      <OnceProvider>
                        <SendUnsent person={session.session.personId} />
                        <GuestEntry
                          whole={
                            <>
                              <WordsLeft />
                              <SignedIn
                                route={route}
                                name={t('shell:guest')}
                                personId={session.session.personId}
                                onSignOut={null}
                                page={props.page}
                                guest
                              />
                            </>
                          }
                          only={
                            <>
                              <GuestAddresses route={route} personId={session.session.personId} />
                              <ReadyMarkdown />
                              <GuestPages route={route} />
                            </>
                          }
                        />
                      </OnceProvider>
                    </ExplainProvider>
                  </LooksProvider>
                </YoloProvider>
              </RoomsProvider>
            </OrganizationProvider>
          </BanksProvider>
        </AroundProvider>
      )
    // What the address names opens once they are in.
    return (
      <>
        <PageTitle route={{ page: 'sign-in', error: null }} />
        <SignIn error={null} onSignedIn={signedIn(route)} />
      </>
    )
  }

  // Someone already in who comes in through the SSO and fails still learns why.
  if (route.page === 'sign-in' && route.error !== null)
    return (
      <>
        <PageTitle route={route} />
        <SignIn error={route.error} onSignedIn={signedIn(route)} />
      </>
    )

  const { name } = session.session
  const signOut = () => void leave(client)
  return (
    <Consents onSignOut={signOut}>
      <Arrival>
        <AroundProvider>
          <BanksProvider>
            <BackToKept />
            <BackToCopy />
            <AccountRequestsProvider>
              <SetupFirst route={route}>
                <OrganizationProvider>
                  <RoomsProvider currentRoom={roomOf(route)}>
                    <YoloProvider>
                      <LooksProvider>
                        <WordsLeft />
                        <FollowDisplay client={client} />
                        <SendUnsent person={session.session.personId} />
                        <FollowNotifications person={session.session.personId} />
                        <ExplainProvider>
                          <OnceProvider>
                            <SignedIn
                              route={route}
                              name={name}
                              personId={session.session.personId}
                              onSignOut={singlePerson ? null : signOut}
                              page={props.page}
                            />
                          </OnceProvider>
                        </ExplainProvider>
                      </LooksProvider>
                    </YoloProvider>
                  </RoomsProvider>
                </OrganizationProvider>
              </SetupFirst>
            </AccountRequestsProvider>
          </BanksProvider>
        </AroundProvider>
      </Arrival>
    </Consents>
  )
}

/**
 * Setup, full screen, before anything else, for a person it is due to (see `setupDue`); the
 * person's pages otherwise. Whether it shows is decided once per page, so that a model connected
 * during setup does not end it, and only on what Wica answers now. The device's copy of the agents
 * may come from another Wica that ran at this address, and going on without an answer would skip
 * setup without a word, so a request that failed is asked again. The settings of this Wica come first
 * where they are open: whoever has just become its administrator chooses them before anything else.
 */
function SetupFirst(props: { readonly route: Route; readonly children: ReactNode }) {
  const t = useWords()
  const account = useAccount()
  const agents = useResource((client) => client.listAgents())
  const { house, isLoading: housesLoading } = useConversations()
  const models = useModels()
  const [ended, setEnded] = useState(false)
  const decided = useRef<boolean | null>(null)
  const people = usePeople()
  // Who comes for a conversation someone shares sees it first: setup is for the page they open next.
  const [asked] = useState(() => roomOf(props.route))
  const shared = asked !== null && (people.rooms.get(asked)?.level ?? null) !== null
  if (decided.current === null && account.state === 'ready') {
    if (account.value.setupEndedAt !== null || shared) decided.current = false
    else if (asked !== null && !people.known) decided.current = null
    else if (agents.state === 'ready' && !housesLoading && models.state === 'ready')
      decided.current = setupDue({
        setupEndedAt: account.value.setupEndedAt,
        started: house !== null,
        wicamarades: agents.value.agents.length,
        models: models.value,
      })
  }
  const { route } = props
  const settings = route.page === 'settings' && route.place.group === 'wica'
  if (ended || settings || decided.current === false) return props.children
  // Once setup shows, only the account still matters to it.
  const needed = decided.current === null ? [account, models, agents] : [account]
  const failed = needed.find((answer) => answer.state === 'failed')
  if (failed?.state === 'failed')
    return (
      <View style={styles.fill}>
        <PageTitle route={null} />
        <Unread onRetry={failed.reload}>{describe(failed.failure)}</Unread>
      </View>
    )
  if (decided.current === null || account.state !== 'ready')
    return (
      <View style={styles.fill}>
        <PageTitle route={null} />
        <Skeleton lines={6} label={t('common:loading')} />
      </View>
    )
  return (
    <>
      <PageTitle route={null} page={t('setup:tab')} />
      <Setup
        account={account.value}
        onEnd={(to) => {
          setEnded(true)
          navigate(to)
        }}
      />
    </>
  )
}

/** Takes how Wica looks for the person, and their buttons, as they arrive, and as they come back to the page. */
function FollowDisplay(props: { readonly client: WicaClient }) {
  const { client } = props
  useEffect(() => {
    const read = () => {
      if (document.visibilityState !== 'visible') return
      void readDisplay(client)
      void readButtons(client)
    }
    read()
    document.addEventListener('visibilitychange', read)
    return () => document.removeEventListener('visibilitychange', read)
  }, [client])
  return null
}

/** The conversation of the room the page is, `null` for a page that is not a room. */
const roomOf = (route: Route): string | null =>
  route.page === 'agent'
    ? route.agentId
    : route.page === 'conversation'
      ? route.conversationId
      : null

/** The frame of a person's pages: the rail, the rooms of their organization, and the page. */
function SignedIn(props: {
  readonly route: Route
  readonly name: string
  readonly personId: string
  readonly onSignOut: (() => void) | null
  readonly page: ReactNode
  /** Whoever a bank pays for without an account of their own (ADR 0089). */
  readonly guest?: boolean
}) {
  // What `JUST_ME` is named follows the language.
  useWords()
  const { route } = props
  const signing = useSigning()
  const layout = useLayout()
  const account = useAccount()
  const place = useOrganizationPlace()
  const organizations = [JUST_ME, ...(account.state === 'ready' ? account.value.organizations : [])]
  // An organization the person left, or one this browser kept from another account, gives way.
  const organizationId =
    account.state === 'ready' && !organizations.some((o) => o.id === place.current)
      ? null
      : place.current
  useFollowRoom(route, props.personId)
  useAddressBook(route, props.personId, organizationId)
  const organization = organizations.find((o) => o.id === organizationId) ?? JUST_ME
  const role =
    account.state === 'ready'
      ? account.value.organizations.find((o) => o.id === organizationId)?.role
      : undefined
  const mayStart = role === undefined || startsWorkFor(role)
  if (signing.page !== null) return signing.page
  return (
    <Shell
      route={route}
      rail={
        <Rail
          route={route}
          layout={layout}
          name={props.name}
          organizations={organizations}
          organizationId={organizationId}
          onOrganization={place.set}
          onSignOut={props.onSignOut}
        />
      }
      sidebar={
        <RoomList
          route={route}
          organizationId={organizationId}
          organizationName={organization.name}
          mayStart={mayStart}
        />
      }
      beside={withRooms(route)}
      standing={
        <>
          <MovedLine />
          <TurnedAwayLine />
          {props.guest === true ? <PaidLine onSign={signing.sign} /> : null}
        </>
      }
    >
      <RoomTitle route={route} />
      <ReadyMarkdown />
      <FrameContext
        value={{
          name: props.name,
          onSignOut: props.onSignOut,
          organizationId,
          organizationName: organization.name,
          mayStart,
        }}
      >
        {props.page}
      </FrameContext>
    </Shell>
  )
}

/**
 * Entering a room of another organization moves the person to that organization, and so does the
 * address of a new quick question that names another owner.
 */
function useFollowRoom(route: Route, personId: string) {
  const { agents, channels } = useRooms()
  const { conversations } = useConversations()
  const place = useOrganizationPlace()
  const id = roomOf(route)
  const rows = [...agents, ...channels, ...conversations]
  const named =
    route.page === 'conversation' && route.conversationId === null && route.ownerId !== undefined
      ? route.ownerId === personId
        ? null
        : route.ownerId
      : undefined
  const organizationId =
    named !== undefined ? named : rows.find((row) => row.id === id)?.organizationId
  const { current, set } = place
  useEffect(() => {
    if (organizationId !== undefined && organizationId !== current) set(organizationId)
  }, [organizationId, current, set])
}

/** The address of the room a guest is in. */
function GuestAddresses(props: { readonly route: Route; readonly personId: string }) {
  useAddressBook(props.route, props.personId, null)
  return null
}

/** Brings back to their conversation someone who had it as a guest, and says who they are now. */
function BackToKept() {
  const notice = useNotice()
  const { me } = usePeople()
  const [kept] = useState(keptRoom)
  useEffect(() => {
    // Going there draws the page anew, so it goes only from elsewhere.
    if (kept !== null && location.pathname !== pathOf(kept.to)) navigate(kept.to, { replace: true })
  }, [kept])
  const username = me?.username ?? null
  const said = useRef(false)
  useEffect(() => {
    if (kept === null || username === null || said.current) return
    said.current = true
    // Only now: the page may be drawn anew on the way there.
    forgetRoom()
    notice({
      text: say('shell:welcome', { username, name: kept.name }),
      ...(kept.isNew
        ? {
            action: {
              label: say('shell:changeUsername'),
              run: () =>
                navigate({ page: 'settings', place: { group: 'you', section: 'profile' } }),
            },
          }
        : {}),
    })
  }, [kept, username, notice])
  return null
}

/** Leads whoever signed in from the link of a copy back to it (ADR 0109). */
function BackToCopy() {
  useEffect(() => {
    const token = keptCopy()
    if (token === null) return
    forgetCopy()
    location.replace(`${pathOf({ page: 'copy' })}#${token}`)
  }, [])
  return null
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
})
