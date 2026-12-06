// The interface: the hub's client for the origin that served the page, the person's session, and
// the page the address names. The browser's session cookie signs every request in.

import { createHubClient, storageReplicaStore } from '@workers-intelligence-commons/wica-hub-client'
import { indexedDbStorage } from '@workers-intelligence-commons/wica-hub-client/indexeddb'
import { HubProvider, useHubClient, useSession } from '@workers-intelligence-commons/wica-hub-react'
import { Mark, Notice, Skeleton } from '@workers-intelligence-commons/components'
import { useMemo } from 'react'
import { View } from 'react-native'
import { describe } from './failures.ts'
import { Link } from './Link.tsx'
import { type Route, useRoute } from './navigation.ts'
import { Agent } from './screens/Agent.tsx'
import { Consent, Pair } from './screens/Approvals.tsx'
import { Consents } from './screens/Consents.tsx'
import { Settings } from './screens/Settings.tsx'
import { Sidebar } from './screens/Sidebar.tsx'
import { ResetPassword, SignIn } from './screens/SignIn.tsx'
import { Thread } from './screens/Thread.tsx'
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
    () => createHubClient({ url: location.origin, ...(replicas ? { store: replicas } : {}) }),
    [],
  )
  return (
    <HubProvider client={client}>
      <Session />
    </HubProvider>
  )
}

/** After a sign-in, the page loads again with the new session: every stream starts over. */
const signedIn = (route: Route) => () =>
  location.assign(route.page === 'sign-in' ? '/' : location.href)

function Session() {
  const session = useSession()
  const client = useHubClient()
  const route = useRoute()
  if (session.state === 'loading')
    return (
      <View style={{ flex: 1 }}>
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
        <main className="sign-in">
          <Mark name="hub" height={56} label="WIC hub" />
          <Notice title="The hub does not answer">
            <p>{describe(session.failure)}</p>
          </Notice>
        </main>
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
  return (
    <Consents>
      <div className="shell">
        <Sidebar route={route} name={name} onSignOut={signOut} />
        <main className="main">
          <Page route={route} name={name} onSignOut={signOut} />
        </main>
      </div>
    </Consents>
  )
}

function Page(props: {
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
        <section className="page page-body home">
          <h1>Your agents</h1>
          <p>
            Each agent keeps one long conversation with you, and works on its own between your
            messages. Choose one on the left, or make a new one.
          </p>
          <p>
            For a small question that belongs to no agent,{' '}
            <Link to={{ page: 'thread', threadId: null }}>start a loose thread</Link>.
          </p>
        </section>
      )
    case 'agent':
      return <Agent key={route.agentId} agentId={route.agentId} />
    case 'thread':
      return <Thread key={route.threadId ?? 'new'} threadId={route.threadId} />
    case 'settings':
      return <Settings section={route.section} name={props.name} onSignOut={props.onSignOut} />
    case 'pair':
      return <Pair code={route.code} />
    case 'consent':
      return <Consent requestId={route.requestId} />
    case 'not-found':
      return (
        <section className="page page-body">
          <h1>No such page</h1>
          <Link to={{ page: 'home' }}>Back to your agents</Link>
        </section>
      )
  }
}
