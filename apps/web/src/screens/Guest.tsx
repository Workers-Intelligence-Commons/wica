// A visitor without an account (ADR 0016): they agree first to the count of their messages, then
// talk to Wica in conversations without agent, which stay with this browser until they sign in.

import type { WicaClient } from '@workers-intelligence-commons/wica-client'
import { WicaProvider } from '@workers-intelligence-commons/wica-react'
import { Button, Poster, Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useState } from 'react'
import { View } from 'react-native'
import {
  answerGuestConsent,
  GUEST_CONSENT,
  GuestContext,
  guestConsent,
  startGuest,
} from '../guest.ts'
import { LinkButton } from '../Link.tsx'
import { serverAddress } from '../server.ts'
import type { Route } from '../navigation.ts'
import { Failure, Heading, P, Page, PageBody, Row, Standalone, WicaMark } from '../ui/kit.tsx'
import { space } from '../ui/theme.ts'
import { GuestAddresses } from '../shell/addresses.ts'
import { Fold } from '../settings/frame.tsx'
import { RoomTitle } from '../shell/title.tsx'
import { Shell } from './Shell.tsx'
import { GuestSidebar } from './Sidebar.tsx'
import { ConversationScreen, NewConversation } from './ConversationScreen.tsx'

export function Guest(props: { readonly route: Route }) {
  const [consent, setConsent] = useState<boolean | null>(guestConsent)
  const [client, setClient] = useState<WicaClient | null>(null)
  const [failure, setFailure] = useState<string | null>(null)
  const [tries, setTries] = useState(0)

  useEffect(() => {
    if (consent !== true) return
    let current = true
    void startGuest(serverAddress()).then((started) => {
      if (!current) return
      if (started === null)
        setFailure('Wica could not open the guest chat. Try again in a moment, or sign in.')
      else setClient(started)
    })
    return () => {
      current = false
    }
  }, [consent, tries])

  if (consent !== true || failure !== null)
    return (
      <GuestGate
        declined={consent === false}
        failure={failure}
        onAnswer={(granted) => {
          answerGuestConsent(granted)
          setFailure(null)
          setConsent(granted)
          setTries((n) => n + 1)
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
          <LinkButton
            look="primary"
            to={{ page: 'sign-in', error: null }}
            label="Sign in or join"
          />
          <LinkButton look="quiet" to={{ page: 'home' }} label="Ask a question" />
        </Row>
      </PageBody>
    </Page>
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
        {props.declined ? (
          <P>
            You declined, so Wica cannot count your messages and the guest chat stays closed. You
            can still sign in, or change your mind.
          </P>
        ) : (
          <P>{GUEST_CONSENT.text}</P>
        )}
        <Failure>{props.failure}</Failure>
        <Row>
          <Button
            variant={props.declined ? 'ink' : 'primary'}
            onClick={() => props.onAnswer(true)}
            label={props.failure !== null ? 'Try again' : 'I agree'}
          />
          {props.declined ? null : (
            <Button variant="quiet" onClick={() => props.onAnswer(false)} label="I decline" />
          )}
        </Row>
        <Row>
          <LinkButton
            look={props.declined ? 'primary' : 'ink'}
            to={{ page: 'sign-in', error: null }}
            label="Sign in or join"
          />
        </Row>
        <Fold title="What Wica keeps of you">
          {GUEST_CONSENT.more.map((words) => (
            <P key={words}>{words}</P>
          ))}
        </Fold>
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
