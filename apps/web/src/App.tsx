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
  useResource,
  useSession,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button, Notice, Skeleton } from '@workers-intelligence-commons/components'
import { useEffect, useMemo, useRef, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { describe } from './failures.ts'
import { earlierGuestKeys, forgetEarlierKey, forgetGuestKey, guestKey, handedKey } from './guest.ts'
import { Link } from './Link.tsx'
import { navigate, type Route, useRoute } from './navigation.ts'
import { type Notice as NoticeValue, NoticesProvider, useNotice } from './notices.tsx'
import { Consent, Pair } from './screens/Approvals.tsx'
import { Consents } from './screens/Consents.tsx'
import { ConversationScreen, NewConversation } from './screens/ConversationScreen.tsx'
import { Guest } from './screens/Guest.tsx'
import { NewAgent } from './screens/NewAgent.tsx'
import { Settings } from './screens/Settings.tsx'
import { Shell } from './screens/Shell.tsx'
import { Sidebar } from './screens/Sidebar.tsx'
import { ResetPassword, SignIn } from './screens/SignIn.tsx'
import { Trash } from './screens/Trash.tsx'
import { Heading, P, Page, PageBody, Row, Standalone, WicaMark } from './ui/kit.tsx'
// Metro puts the stylesheet in the build; the import has no value.
// oxlint-disable-next-line import/no-unassigned-import
import './styles.css'

/**
 * The device's copy of the streams, from which a reloaded page resumes and which stays readable
 * offline (ADR 0011); signing out forgets it.
 */
const replicas =
  typeof indexedDB === 'undefined' ? null : storageReplicaStore(indexedDbStorage('wica'))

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
  if (session.state === 'failed' || session.session.kind !== 'person') {
    const signedOut =
      session.state === 'failed'
        ? session.failure._tag === 'Unauthenticated'
        : session.session.kind === 'guest'
    if (!signedOut && session.state === 'failed')
      return (
        <Standalone>
          <WicaMark height={56} />
          <Notice title="Wica does not answer">{describe(session.failure)}</Notice>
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
      <TakeGuestConversations client={client} />
      <Shell
        route={route}
        sidebar={<Sidebar route={route} name={name} onSignOut={singlePerson ? null : signOut} />}
      >
        <Content route={route} name={name} onSignOut={singlePerson ? null : signOut} />
      </Shell>
    </Consents>
  )
}

/**
 * Moves to the person's account, once after the sign-in, the conversations this browser held as a
 * guest. A key a guest chat on another site handed over in the address moves only once the person
 * agrees, since anyone can send a link that holds a key.
 */
function TakeGuestConversations(props: { readonly client: WicaClient }) {
  const { client } = props
  const notice = useNotice()
  const done = useRef(false)
  useEffect(() => {
    if (done.current) return
    done.current = true
    const own = guestKey()
    const handed = handedKey()
    const take = async (key: GuestKeyView) => {
      const taken = await client.takeGuestConversations(key)
      // A key Wica no longer knows has nothing left to move.
      const gone = taken.ok || taken.failure._tag === 'Forbidden'
      return { moved: taken.ok ? taken.value.conversations : 0, gone, taken }
    }
    void (async () => {
      let moved = 0
      for (const key of [own, ...earlierGuestKeys()]) {
        if (key === null) continue
        const result = await take(key)
        moved += result.moved
        if (result.gone) {
          if (key === own) forgetGuestKey()
          else forgetEarlierKey(key)
        }
      }
      if (handed !== null && handed.id !== own?.id)
        notice({
          text: 'A guest chat on another site sent conversations with this link. Add them to your account?',
          action: {
            label: 'Add them',
            run: async () => {
              const result = await take(handed)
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
      ? 'Your conversation as a guest is now in your account. Find it with the search on the left.'
      : `Your ${moved} conversations as a guest are now in your account. Find them with the search on the left.`,
})

function Content(props: {
  readonly route: Route
  readonly name: string
  /** `null` where no one signs out, on a Wica that runs for one person. */
  readonly onSignOut: (() => void) | null
}) {
  const { route } = props
  switch (route.page) {
    case 'home':
    case 'sign-in':
    case 'reset-password':
      return <Home />
    case 'agent':
      return <ConversationScreen key={route.agentId} conversationId={route.agentId} />
    case 'conversation':
      return route.conversationId === null ? (
        <NewConversation key="new" />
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
            <Heading>No such page</Heading>
            <P>This address leads to no page of Wica. It may have changed, or been mistyped.</P>
            <Link to={{ page: 'home' }}>Back to your agents</Link>
          </PageBody>
        </Page>
      )
  }
}

/** The first page: what agents are, and the ways to start. */
function Home() {
  const [creating, setCreating] = useState(false)
  return (
    <Page>
      <PageBody>
        <Heading>Your agents</Heading>
        <P>
          Each agent keeps one long conversation with you, and works on its own between your
          messages: it can wake up at a time you set, or when a service calls it. Choose one in the
          list, or make a new one.
        </P>
        <P>
          For a small question that belongs to no agent, ask a quick question. You find it later
          with the search in the list.
        </P>
        <Row>
          <Button variant="primary" onClick={() => setCreating(true)}>
            Make an agent
          </Button>
          <Link button="quiet" to={{ page: 'conversation', conversationId: null }}>
            Ask a quick question
          </Link>
        </Row>
      </PageBody>
      <NewAgent
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(agentId) => {
          setCreating(false)
          navigate({ page: 'agent', agentId })
        }}
      />
    </Page>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
})
