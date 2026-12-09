// A visitor without an account (ADR 0016): they agree first to the count of their messages, then
// talk to Wica in conversations without agent, which stay with this browser until they sign in.

import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { GUEST_CONSENT } from '@workers-intelligence-commons/wica-guest-chat'
import { WicaProvider } from '@workers-intelligence-commons/wica-react'
import { Button, Notice, Poster, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useState } from 'react'
import { View } from 'react-native'
import {
  adoptKey,
  answerGuestConsent,
  GuestContext,
  guestConsent,
  guestKey,
  handedKey,
  startGuest,
} from '../guest.ts'
import { Link } from '../Link.tsx'
import { useNotice } from '../notices.tsx'
import type { Route } from '../navigation.ts'
import {
  Failure,
  Heading,
  P,
  Page,
  PageBody,
  Row,
  Stack,
  Standalone,
  WicaMark,
} from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { GuestAddresses } from '../shell/addresses.ts'
import { RoomTitle } from '../shell/title.tsx'
import { Shell } from './Shell.tsx'
import { GuestSidebar } from './Sidebar.tsx'
import { ConversationScreen, NewConversation } from './ConversationScreen.tsx'

export function Guest(props: { readonly route: Route }) {
  const notice = useNotice()
  // A key handed over in a link waits for the visitor's answer: whoever sent the link holds it too.
  const [handed, setHanded] = useState(() => {
    const key = handedKey()
    return key !== null && key.id !== guestKey()?.id ? key : null
  })
  const [consent, setConsent] = useState<boolean | null>(guestConsent)
  const [client, setClient] = useState<WicaClient | null>(null)
  const [failure, setFailure] = useState<string | null>(null)

  useEffect(() => {
    if (consent !== true) return
    let current = true
    void startGuest(location.origin).then((started) => {
      if (!current) return
      if (started === null)
        setFailure('Wica could not let you in as a guest. Try again later, or sign in.')
      else setClient(started)
    })
    return () => {
      current = false
    }
  }, [consent])

  if (handed !== null)
    return (
      <HandedGate
        onAnswer={(adopted) => {
          if (adopted && adoptKey(handed))
            notice({
              text: 'You see the conversations of the guest chat you came from. Your earlier conversations as a guest come back when you sign in.',
            })
          setHanded(null)
        }}
      />
    )
  if (consent !== true || failure !== null)
    return (
      <GuestGate
        declined={consent === false}
        failure={failure}
        onAnswer={(granted) => {
          answerGuestConsent(granted)
          setFailure(null)
          setConsent(granted)
        }}
      />
    )
  if (client === null) return <Skeleton lines={6} label="Loading" />
  return (
    <WicaProvider client={client}>
      <GuestContext value={true}>
        <Shell route={props.route} sidebar={<GuestSidebar route={props.route} />}>
          <GuestAddresses route={props.route} />
          <RoomTitle route={props.route} />
          <GuestContent route={props.route} />
        </Shell>
      </GuestContext>
    </WicaProvider>
  )
}

function GuestContent(props: { readonly route: Route }) {
  const { route } = props
  if (route.page === 'home' || (route.page === 'conversation' && route.conversationId === null))
    return <NewConversation key="new" />
  if (route.page === 'conversation' && route.conversationId !== null)
    return <ConversationScreen key={route.conversationId} conversationId={route.conversationId} />
  return (
    <Page>
      <PageBody>
        <Heading>Sign in to go on</Heading>
        <P>This page is for people with an account. As a guest, you can ask Wica questions.</P>
        <Row>
          <Link button="primary" to={{ page: 'sign-in', error: null }}>
            Sign in or create an account
          </Link>
          <Link button="quiet" to={{ page: 'home' }}>
            Ask a question
          </Link>
        </Row>
      </PageBody>
    </Page>
  )
}

/** The question a link that holds a guest chat's key asks before its conversations show. */
function HandedGate(props: { readonly onAnswer: (adopted: boolean) => void }) {
  return (
    <Standalone>
      <Sheet>
        <WicaMark height={56} />
        <Heading>Continue a guest chat?</Heading>
        <P>
          This link holds the conversations of a guest chat on another site. Continue them only if
          you opened that chat yourself: anyone who has this link can read what you write in them.
        </P>
        <Row>
          <Button variant="primary" onClick={() => props.onAnswer(true)}>
            Continue them
          </Button>
          <Button variant="quiet" onClick={() => props.onAnswer(false)}>
            Start my own
          </Button>
        </Row>
      </Sheet>
    </Standalone>
  )
}

/** The consent a visitor gives before talking to Wica without an account. */
function GuestGate(props: {
  readonly declined: boolean
  readonly failure: string | null
  readonly onAnswer: (granted: boolean) => void
}) {
  return (
    <Standalone>
      <Sheet>
        <WicaMark height={56} />
        <Heading>Try Wica</Heading>
        <P>
          You can talk to Wica without an account. Your conversations stay with this browser until
          you sign in, then they move to your account. Wica forgets them after 30 days without a
          message.
        </P>
        <Stack gap={space[3]}>
          <Heading level={2}>{GUEST_CONSENT.title}</Heading>
          <P>{GUEST_CONSENT.text}</P>
          <Row>
            <Button variant="primary" onClick={() => props.onAnswer(true)}>
              I agree
            </Button>
            <Button variant="quiet" onClick={() => props.onAnswer(false)}>
              I decline
            </Button>
          </Row>
        </Stack>
        {props.declined ? (
          <Notice title="No guest chat">
            Without this, Wica cannot count your messages, so you cannot talk to it as a guest. You
            can still sign in or create an account.
          </Notice>
        ) : null}
        <Failure>{props.failure}</Failure>
        <Row>
          <Link button="ink" to={{ page: 'sign-in', error: null }}>
            Sign in or create an account
          </Link>
        </Row>
      </Sheet>
    </Standalone>
  )
}

/** The design system's poster, the sheet of the pages a visitor sees first. */
function Sheet(props: { readonly children: ReactNode }) {
  return (
    <Poster>
      <View style={sheet}>{props.children}</View>
    </Poster>
  )
}

const sheet = { gap: space[4], padding: space[6] }
