// The pages of a person who signed in, each drawn by its file of `src/app` (ADR 0041), inside the
// frame of `App.tsx`: the rail, the rooms of their organization, and the page. A page reads the
// route the root layout read from the address, and shows that no page matches when the address
// does not name one of its own, such as an owner that is a fixed page of Wica.

import { createContext, useContext } from 'react'
import { useWords } from './language/i18n.ts'
import { LinkButton } from './Link.tsx'
import { useRoute } from './navigation.ts'
import { Consent, Pair, SignInCode } from './screens/Approvals.tsx'
import { SignInBack } from './screens/SignInBack.tsx'
import { ConversationScreen, NewConversation } from './screens/ConversationScreen.tsx'
import { Settings } from './screens/Settings.tsx'
import { Enter } from './screens/Enter.tsx'
import { Trash } from './screens/Trash.tsx'
import { HouseAgain } from './setup/Setup.tsx'
import { NewWicamarade } from './newcomer/NewWicamarade.tsx'
import { ContactsScreen } from './people/ContactsScreen.tsx'
import { CopyScreen } from './people/CopyScreen.tsx'
import { LinkScreen } from './people/LinkScreen.tsx'
import { PersonScreen } from './people/PersonScreen.tsx'
import { SpendingScreen } from './spending/SpendingScreen.tsx'
import { Hall } from './rooms/Hall.tsx'
import { Blocking } from './rooms/HouseCrab.tsx'
import { Page, PageBody } from './ui/kit.tsx'

/** What the frame knows that its pages need: the person, and the organization they are in. */
export type Frame = {
  readonly name: string
  /** `null` where no one signs out, on a Wica that runs for one person. */
  readonly onSignOut: (() => void) | null
  readonly organizationId: string | null
  readonly organizationName: string
  /** Whether the person may start something for this organization: a viewer only reads. */
  readonly mayStart: boolean
}

export const FrameContext = createContext<Frame>({
  name: '',
  onSignOut: null,
  organizationId: null,
  organizationName: '',
  mayStart: true,
})

/** The hall, which `/` shows, and `/sign-in` once the person signed in. */
export function HallPage() {
  const route = useRoute()
  const frame = useContext(FrameContext)
  if (route.page !== 'home' && route.page !== 'sign-in') return <NotFoundPage />
  return (
    <Hall
      route={route}
      organizationId={frame.organizationId}
      organizationName={frame.organizationName}
      mayStart={frame.mayStart}
    />
  )
}

/** The room of a Wicamarade. */
export function AgentPage() {
  const route = useRoute()
  if (route.page !== 'agent') return <NotFoundPage />
  return <ConversationScreen key={route.agentId} conversationId={route.agentId} />
}

/** A quick question, or a new one. */
export function ConversationPage() {
  const route = useRoute()
  const frame = useContext(FrameContext)
  if (route.page !== 'conversation') return <NotFoundPage />
  return route.conversationId === null ? (
    <NewConversation
      key={`new:${frame.mayStart}`}
      organizationId={frame.mayStart ? frame.organizationId : null}
    />
  ) : (
    <ConversationScreen key={route.conversationId} conversationId={route.conversationId} />
  )
}

/** The making of a new Wicamarade. */
export function NewWicamaradePage() {
  const route = useRoute()
  const frame = useContext(FrameContext)
  if (route.page !== 'new-wicamarade') return <NotFoundPage />
  return (
    <NewWicamarade
      conversationId={route.conversationId}
      organizationId={frame.mayStart ? frame.organizationId : null}
    />
  )
}

export function SettingsPage() {
  const route = useRoute()
  const frame = useContext(FrameContext)
  if (route.page === 'house') return <HouseAgain />
  if (route.page !== 'settings') return <NotFoundPage />
  return (
    <Settings
      place={route.place}
      agentId={route.agentId ?? null}
      skillId={route.skillId ?? null}
      menu={route.menu === true}
      onSignOut={frame.onSignOut}
    />
  )
}

export function TrashPage() {
  return <Trash />
}

export function PairPage() {
  const route = useRoute()
  return route.page === 'pair' ? <Pair code={route.code} /> : <NotFoundPage />
}

export function ConsentPage() {
  const route = useRoute()
  return route.page === 'consent' ? <Consent requestId={route.requestId} /> : <NotFoundPage />
}

/** The page of a link that lets someone in, the same whether a session is open or not. */
export function EnterPage() {
  const route = useRoute()
  return route.page === 'enter' ? <Enter /> : <NotFoundPage />
}

/** The page a room's link opens, the same whether a session is open or not. */
export function LinkPage() {
  const route = useRoute()
  return route.page === 'link' ? <LinkScreen /> : <NotFoundPage />
}

/** The page the link of a copy opens, the same whether a session is open or not. */
export function CopyPage() {
  const route = useRoute()
  return route.page === 'copy' ? <CopyScreen /> : <NotFoundPage />
}

/** Someone's page. */
export function PersonPage() {
  const route = useRoute()
  return route.page === 'person' ? (
    <PersonScreen key={route.username} username={route.username} />
  ) : (
    <NotFoundPage />
  )
}

export function ContactsPage() {
  return <ContactsScreen />
}

/** What was spent, and the banks. */
export function SpendingPage() {
  const route = useRoute()
  return route.page === 'spending' ? (
    <SpendingScreen of={route.of} bank={route.bank} />
  ) : (
    <NotFoundPage />
  )
}

/** The code to paste, which shows whether a session is open or not: it is the application's. */
export function SignInCodePage() {
  const route = useRoute()
  return route.page === 'sign-in-code' ? (
    <SignInCode code={route.code} error={route.error} />
  ) : (
    <NotFoundPage />
  )
}

export function ModelSignInPage() {
  const route = useRoute()
  return route.page === 'model-sign-in' ? <SignInBack state={route.state} /> : <NotFoundPage />
}

export function NotFoundPage() {
  const t = useWords()
  return (
    <Page>
      <PageBody>
        <Blocking
          title={t('common:noPage')}
          action={<LinkButton look="primary" to={{ page: 'home' }} label={t('common:backHome')} />}
        >
          {t('common:noPageWhy')}
        </Blocking>
      </PageBody>
    </Page>
  )
}
