// The interface: Wica's client for the origin that served the page, the person's session, and
// the page the address names. The browser's session cookie signs every request in. A visitor
// without a session talks to Wica as a guest, or signs in.

import {
  createWicaClient,
  type GuestKeyView,
  storageReplicaStore,
  type WicaClient,
} from '@workers-intelligence-commons/wica-client'
import { indexedDbStorage } from '@workers-intelligence-commons/wica-client/indexeddb'
import {
  WicaProvider,
  useAccount,
  useAgents,
  useConversations,
  useModels,
  useResource,
  useSession,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe } from './failures.ts'
import { ExplainProvider } from './explain/Explain.tsx'
import { forgetEarlierKey, forgetGuestKey, guestKey, handedKey, keysAtSignIn } from './guest.ts'
import { Link } from './Link.tsx'
import { navigate, type Route, useRoute } from './navigation.ts'
import { type Notice as NoticeValue, NoticesProvider, useNotice } from './notices.tsx'
import { Consent, Pair, SignInCode } from './screens/Approvals.tsx'
import { Consents } from './screens/Consents.tsx'
import { ConversationScreen, NewConversation } from './screens/ConversationScreen.tsx'
import { Guest } from './screens/Guest.tsx'
import { Settings } from './screens/Settings.tsx'
import { Shell, withRooms } from './screens/Shell.tsx'
import { ResetPassword, SignIn } from './screens/SignIn.tsx'
import { Trash } from './screens/Trash.tsx'
import { Hall } from './rooms/Hall.tsx'
import { Blocking } from './rooms/HouseCrab.tsx'
import { Setup } from './setup/Setup.tsx'
import { FIRST_PLACE, forgetPlace, keptPlace, setupDue } from './setup/setup.ts'
import { RoomsProvider } from './rooms/watch.tsx'
import { JUST_ME, Rail } from './shell/Rail.tsx'
import { RoomList } from './shell/RoomList.tsx'
import { OrganizationProvider, useOrganizationPlace } from './shell/organization.tsx'
import { applyTheme } from './shell/theme.ts'
import { Page, PageBody, Standalone, WicaMark } from './ui/kit.tsx'
import { useLayout } from './ui/useLayout.ts'
// Metro puts the stylesheet in the build; the import has no value.
// oxlint-disable-next-line import/no-unassigned-import
import './styles.css'
// oxlint-disable-next-line import/no-unassigned-import
import './shell.css'
// oxlint-disable-next-line import/no-unassigned-import
import './house.css'

/**
 * The device's copy of the streams, from which a reloaded page resumes and which stays readable
 * offline (ADR 0011); signing out forgets it.
 */
const replicas =
  typeof indexedDB === 'undefined' ? null : storageReplicaStore(indexedDbStorage('wica'))

// The theme the person chose in this browser applies before the first page is drawn.
applyTheme()

export function App() {
  const client = useMemo(
    () => createWicaClient({ url: location.origin, ...(replicas ? { store: replicas } : {}) }),
    [],
  )
  return (
    <WicaProvider client={client}>
      <NoticesProvider>
        <Session />
      </NoticesProvider>
    </WicaProvider>
  )
}

/** After a sign-in, the page loads again with the new session: every stream starts over. */
const signedIn = (route: Route) => () =>
  location.assign(route.page === 'sign-in' ? '/' : location.href)

function Session() {
  const session = useSession()
  const client = useWicaClient()
  // A Wica that runs for one person opens signed in from the command line, with no way back in.
  const methods = useResource((c) => c.signInMethods())
  const singlePerson = methods.state === 'ready' && methods.value.mode === 'single-person'
  const route = useRoute()
  if (session.state === 'loading')
    return (
      <View style={styles.fill}>
        <Skeleton lines={6} label="Loading" />
      </View>
    )
  // A reset link opens the same page whether a session is open or not.
  if (route.page === 'reset-password') return <ResetPassword token={route.token} />
  // The code to paste shows whether a session is open or not: it is the application's.
  if (route.page === 'sign-in-code') return <SignInCode code={route.code} error={route.error} />
  if (session.state === 'failed' || session.session.kind !== 'person') {
    const signedOut =
      session.state === 'failed'
        ? session.failure._tag === 'Unauthenticated'
        : session.session.kind === 'guest'
    if (!signedOut && session.state === 'failed')
      return (
        <Standalone>
          <WicaMark height={56} />
          <Blocking
            title="Wica does not answer"
            action={
              <Button variant="primary" onClick={() => location.reload()}>
                Try again
              </Button>
            }
          >
            {describe(session.failure)}
          </Blocking>
        </Standalone>
      )
    if (route.page === 'sign-in') return <SignIn error={route.error} onSignedIn={signedIn(route)} />
    // The approvals a link opens need an account: signing in comes back to them.
    if (route.page === 'pair' || route.page === 'consent' || route.page === 'settings')
      return <SignIn error={null} onSignedIn={signedIn(route)} />
    return <Guest route={route} />
  }

  const { name } = session.session
  const signOut = () =>
    void client
      .signOut()
      .then(() => replicas?.forgetAll())
      .catch(() => undefined)
      .then(() => location.assign('/sign-in'))
  return (
    <Consents onSignOut={signOut}>
      <SetupFirst personId={session.session.personId}>
        <OrganizationProvider>
          <RoomsProvider currentRoom={roomOf(route)}>
            <TakeGuestConversations client={client} />
            <ExplainProvider>
              <SignedIn route={route} name={name} onSignOut={singlePerson ? null : signOut} />
            </ExplainProvider>
          </RoomsProvider>
        </OrganizationProvider>
      </SetupFirst>
    </Consents>
  )
}

/**
 * Setup, full screen, before anything else, for a person it is due to (see `setupDue`); the
 * person's pages otherwise. Whether it shows is decided once per page, so that a model connected
 * at its first step does not end it.
 */
function SetupFirst(props: { readonly personId: string; readonly children: ReactNode }) {
  const account = useAccount()
  const { agents, isLoading } = useAgents()
  const models = useModels()
  const kept = useMemo(() => keptPlace(props.personId), [props.personId])
  const [ended, setEnded] = useState(false)
  const decided = useRef<boolean | null>(null)
  if (decided.current === null && account.state !== 'loading') {
    if (account.state === 'failed' || account.value.setupEndedAt !== null) decided.current = false
    else if (kept !== null) decided.current = true
    else if (!isLoading && models.state !== 'loading')
      decided.current =
        models.state === 'ready' &&
        setupDue({
          setupEndedAt: account.value.setupEndedAt,
          kept,
          wicamarades: agents.length,
          models: models.value,
        })
  }
  if (ended || decided.current === false) return props.children
  if (decided.current === null || account.state !== 'ready')
    return (
      <View style={styles.fill}>
        <Skeleton lines={6} label="Loading" />
      </View>
    )
  return (
    <Setup
      personId={props.personId}
      account={account.value}
      place={kept ?? FIRST_PLACE}
      onEnd={(to) => {
        forgetPlace(props.personId)
        setEnded(true)
        navigate(to)
      }}
    />
  )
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
  readonly onSignOut: (() => void) | null
}) {
  const { route } = props
  const layout = useLayout()
  const account = useAccount()
  const place = useOrganizationPlace()
  const organizations = [JUST_ME, ...(account.state === 'ready' ? account.value.organizations : [])]
  // An organization the person left, or one this browser kept from another account, gives way.
  const organizationId =
    account.state === 'ready' && !organizations.some((o) => o.id === place.current)
      ? null
      : place.current
  useFollowRoom(route)
  const organization = organizations.find((o) => o.id === organizationId) ?? JUST_ME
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
        />
      }
      beside={withRooms(route)}
    >
      <Content
        route={route}
        name={props.name}
        onSignOut={props.onSignOut}
        organizationId={organizationId}
        organizationName={organization.name}
      />
    </Shell>
  )
}

/** Entering a room of another organization moves the person to that organization. */
function useFollowRoom(route: Route) {
  const { agents, children } = useAgents()
  const { conversations } = useConversations()
  const place = useOrganizationPlace()
  const id = roomOf(route)
  const rows = [...agents, ...[...children.values()].flat(), ...conversations]
  const organizationId = rows.find((row) => row.id === id)?.organizationId
  const { current, set } = place
  useEffect(() => {
    if (organizationId !== undefined && organizationId !== current) set(organizationId)
  }, [organizationId, current, set])
}

/**
 * Moves to the person's account, once after the sign-in, the conversations this browser held as a
 * guest. A key a guest chat on another site handed over in a link, now or earlier, moves only once
 * the person agrees, since anyone can send a link that holds a key.
 */
function TakeGuestConversations(props: { readonly client: WicaClient }) {
  const { client } = props
  const notice = useNotice()
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    const own = guestKey()
    const { take: keys, ask } = keysAtSignIn(handedKey())
    const take = async (key: GuestKeyView) => {
      const taken = await client.takeGuestConversations(key)
      // A key Wica no longer knows has nothing left to move.
      const gone = taken.ok || taken.failure._tag === 'Forbidden'
      if (gone) {
        if (key.id === own?.id) forgetGuestKey()
        else forgetEarlierKey(key)
      }
      return { moved: taken.ok ? taken.value.conversations : 0, taken }
    }
    void (async () => {
      let moved = 0
      for (const key of keys) moved += (await take(key)).moved
      if (ask !== null)
        notice({
          text: 'A guest chat on another site sent conversations with a link. Anyone who has the link can read them. Add them to your account?',
          stays: true,
          action: {
            label: 'Add them',
            run: async () => {
              const result = await take(ask)
              if (result.moved > 0) notice(guestNotice(result.moved))
              else if (!result.taken.ok) notice({ text: describe(result.taken.failure) })
            },
          },
        })
      else if (moved > 0) notice(guestNotice(moved))
    })()
  }, [client, notice])
  return null
}

const guestNotice = (moved: number): NoticeValue => ({
  text:
    moved === 1
      ? 'Your conversation as a guest is now in your account. Find it with the search.'
      : `Your ${moved} conversations as a guest are now in your account. Find them with the search.`,
})

function Content(props: {
  readonly route: Route
  readonly name: string
  /** `null` where no one signs out, on a Wica that runs for one person. */
  readonly onSignOut: (() => void) | null
  readonly organizationId: string | null
  readonly organizationName: string
}) {
  const { route } = props
  switch (route.page) {
    case 'home':
    case 'sign-in':
    case 'reset-password':
      return (
        <Hall
          route={route}
          organizationId={props.organizationId}
          organizationName={props.organizationName}
        />
      )
    case 'agent':
      return <ConversationScreen key={route.agentId} conversationId={route.agentId} />
    case 'conversation':
      return route.conversationId === null ? (
        <NewConversation key="new" organizationId={props.organizationId} />
      ) : (
        <ConversationScreen key={route.conversationId} conversationId={route.conversationId} />
      )
    case 'settings':
      return <Settings place={route.place} menu={route.menu === true} onSignOut={props.onSignOut} />
    case 'trash':
      return <Trash />
    case 'pair':
      return <Pair code={route.code} />
    case 'consent':
      return <Consent requestId={route.requestId} />
    case 'not-found':
      return (
        <Page>
          <PageBody>
            <Blocking
              title="No such page"
              action={
                <Link button="primary" to={{ page: 'home' }}>
                  Back to Home
                </Link>
              }
            >
              This address leads to no page of Wica. It may have changed, or been mistyped.
            </Blocking>
          </PageBody>
        </Page>
      )
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
})
