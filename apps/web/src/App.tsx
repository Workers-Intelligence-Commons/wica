// The interface: Wica's client for the origin that served the page, the person's session, and
// the page the address names. The browser's session cookie signs every request in.

import { createWicaClient, storageReplicaStore } from '@workers-intelligence-commons/wica-client'
import { indexedDbStorage } from '@workers-intelligence-commons/wica-client/indexeddb'
import { WicaProvider, useWicaClient, useSession } from '@workers-intelligence-commons/wica-react'
import { Notice, Skeleton } from '@workers-intelligence-commons/components'
import { useMemo } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { describe } from './failures.ts'
import { Link } from './Link.tsx'
import { type Route, useRoute } from './navigation.ts'
import { Consent, Pair } from './screens/Approvals.tsx'
import { Consents } from './screens/Consents.tsx'
import { ConversationScreen, NewConversation } from './screens/ConversationScreen.tsx'
import { Settings } from './screens/Settings.tsx'
import { Sidebar } from './screens/Sidebar.tsx'
import { ResetPassword, SignIn } from './screens/SignIn.tsx'
import { Heading, P, Page, PageBody, Standalone, WicaMark } from './ui/kit.tsx'
import { color } from './ui/theme.ts'
import { WebView } from './ui/web.ts'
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
      <Session />
    </WicaProvider>
  )
}

/** After a sign-in, the page loads again with the new session: every stream starts over. */
const signedIn = (route: Route) => () =>
  location.assign(route.page === 'sign-in' ? '/' : location.href)

/** Below this width, the agents go above the page instead of beside it. */
const NARROW = 800

function Session() {
  const session = useSession()
  const client = useWicaClient()
  const route = useRoute()
  const { width } = useWindowDimensions()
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
    return (
      <SignIn error={route.page === 'sign-in' ? route.error : null} onSignedIn={signedIn(route)} />
    )
  }

  const { name } = session.session
  const signOut = () =>
    void client
      .signOut()
      .then(() => replicas?.forgetAll())
      .catch(() => undefined)
      .then(() => location.assign('/sign-in'))
  const narrow = width < NARROW
  return (
    <Consents>
      <View style={narrow ? styles.stacked : styles.shell}>
        <Sidebar route={route} name={name} onSignOut={signOut} narrow={narrow} />
        <WebView role="main" style={narrow ? styles.mainStacked : styles.main}>
          <Content route={route} name={name} onSignOut={signOut} />
        </WebView>
      </View>
    </Consents>
  )
}

function Content(props: {
  readonly route: Route
  readonly name: string
  readonly onSignOut: () => void
}) {
  const { route } = props
  switch (route.page) {
    case 'home':
    case 'sign-in':
    case 'reset-password':
      return (
        <Page>
          <PageBody>
            <Heading>Your agents</Heading>
            <P>
              Each agent keeps one long conversation with you, and works on its own between your
              messages. Choose one on the left, or make a new one.
            </P>
            <P>
              For a small question that belongs to no agent,{' '}
              <Link to={{ page: 'conversation', conversationId: null }}>
                start a conversation without agent
              </Link>
              .
            </P>
          </PageBody>
        </Page>
      )
    case 'agent':
      return <ConversationScreen key={route.agentId} conversationId={route.agentId} />
    case 'conversation':
      return route.conversationId === null ? (
        <NewConversation key="new" />
      ) : (
        <ConversationScreen key={route.conversationId} conversationId={route.conversationId} />
      )
    case 'settings':
      return <Settings section={route.section} name={props.name} onSignOut={props.onSignOut} />
    case 'pair':
      return <Pair code={route.code} />
    case 'consent':
      return <Consent requestId={route.requestId} />
    case 'not-found':
      return (
        <Page>
          <PageBody>
            <Heading>No such page</Heading>
            <Link to={{ page: 'home' }}>Back to your agents</Link>
          </PageBody>
        </Page>
      )
  }
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  shell: { flexDirection: 'row', width: '100%', height: '100dvh' as unknown as number },
  stacked: { flexDirection: 'column', width: '100%', minHeight: '100dvh' as unknown as number },
  main: { flex: 1, minWidth: 0, backgroundColor: color.paper },
  mainStacked: { minHeight: '100dvh' as unknown as number, backgroundColor: color.paper },
})
