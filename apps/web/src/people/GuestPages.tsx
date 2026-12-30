// What someone who came by a link sees (ADR 0087): the conversation they came for, whole and at once,
// and nothing else of Wica. After the first reply, one calm line above the field offers an account,
// which is the same person: they keep the conversation.

import { useAround, useConversation } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { useEffect, useRef, useState } from 'react'
import { writerOf } from '../conversation/view.ts'
import { useWords } from '../language/i18n.ts'
import { navigate, type Route } from '../navigation.ts'
import { Link } from '../Link.tsx'
import { useOwnAccountRequest } from './account-requests.ts'
import { AskAccount, requestWords } from './AskAccount.tsx'
import { MateCrab } from './Face.tsx'
import { firstNameOf, usePeople } from './people.ts'
import { keepRoom } from './kept.ts'
import { HasEnded, LinkIsClosed } from './LinkScreen.tsx'
import { ConversationScreen } from '../screens/ConversationScreen.tsx'
import { SignIn } from '../screens/SignIn.tsx'
import { ConnectionLine } from '../shell/ConnectionLine.tsx'
import { PageTitle, RoomTitle } from '../shell/title.tsx'
import { Heading, Row, Standalone, WicaMark } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

const roomRoute = (kind: 'agent' | 'channel', id: string): Route =>
  kind === 'agent' ? { page: 'agent', agentId: id } : { page: 'conversation', conversationId: id }

export function GuestPages(props: { readonly route: Route }) {
  const t = useWords()
  const { route } = props
  const { around } = useAround()
  const people = usePeople()
  const [signing, setSigning] = useState<'new' | 'known' | null>(null)
  /** The address an administrator accepted. */
  const [accepted, setAccepted] = useState<string | undefined>(undefined)
  const rooms = [...people.rooms.values()]
  const asked =
    route.page === 'agent'
      ? route.agentId
      : route.page === 'conversation'
        ? route.conversationId
        : null
  const room = asked === null ? undefined : people.rooms.get(asked)
  // A room that ends while it is open says so, rather than leave for another one.
  const had = useRef<string | null>(null)
  if (room !== undefined) had.current = room.id
  const ended = room === undefined && asked !== null && had.current === asked
  const only = room === undefined && !ended && rooms.length === 1 ? rooms[0] : undefined
  // One who came for a single conversation is always in it, whatever the address.
  useEffect(() => {
    if (only !== undefined) navigate(roomRoute(only.kind, only.id), { replace: true })
  }, [only])
  const sign = (how: 'new' | 'known', email?: string) => {
    setAccepted(email)
    if (room !== undefined)
      keepRoom({
        to: roomRoute(room.kind, room.id),
        name: room.room?.title ?? t('people:thisConversation'),
        isNew: how === 'new',
      })
    setSigning(how)
  }
  if (signing !== null)
    return (
      <>
        <PageTitle route={{ page: 'sign-in', error: null }} />
        <SignIn
          error={null}
          joining={{
            isNew: signing === 'new',
            onBack: () => setSigning(null),
            ...(accepted === undefined ? {} : { email: accepted }),
          }}
          onSignedIn={() => location.reload()}
        />
      </>
    )
  if (around === null || only !== undefined)
    return <Skeleton lines={6} label={t('people:opening')} />
  if (room === undefined && rooms.length === 0)
    return (
      <Standalone>
        <PageTitle
          route={null}
          page={ended ? t('people:noLongerShared') : t('people:linkClosed')}
        />
        <WicaMark height={56} />
        {ended ? <HasEnded /> : <LinkIsClosed />}
        <Row>
          <Button variant="primary" onClick={() => sign('known')} label={t('people:signIn')} />
        </Row>
      </Standalone>
    )
  if (room === undefined)
    return (
      <Standalone>
        <PageTitle route={null} page={t('people:yourConversations')} />
        <WicaMark height={56} />
        {ended ? <HasEnded /> : null}
        <Heading>{t('people:whereTo')}</Heading>
        <WebView role="list" style={classes('wica-guest-rooms')}>
          {rooms.map(({ id, kind, owner, room: view }) => (
            <WebView key={id} role="listitem">
              <Link to={roomRoute(kind, id)} classNames="wica-row wic-focus">
                {kind === 'agent' ? <MateCrab id={id} size={34} /> : null}
                <WebText style={classes('wica-row-title')}>
                  {view?.title ?? t('people:aConversation')}
                </WebText>
                <WebText style={classes('wica-handle')}>
                  {t('people:of', { who: firstNameOf(people.personOf(owner)) })}
                </WebText>
              </Link>
            </WebView>
          ))}
        </WebView>
        <Row>
          <Button variant="quiet" onClick={() => sign('known')} label={t('people:haveAccount')} />
        </Row>
      </Standalone>
    )
  return (
    <WebView style={classes('wica-guest')}>
      <RoomTitle route={route} />
      <WebView role="banner" style={classes('wica-strip')}>
        <WicaMark height={28} />
        <Button variant="quiet" onClick={() => sign('known')} label={t('people:haveAccount')} />
      </WebView>
      <WebView role="main" style={classes('wica-main')}>
        <ConnectionLine />
        <ConversationScreen
          key={room.id}
          conversationId={room.id}
          above={
            <Keep
              room={room.id}
              me={people.me?.id ?? null}
              onKeep={(email) => sign('new', email)}
            />
          }
        />
      </WebView>
    </WebView>
  )
}

/** Whether something was written after what the guest said, by a Wicamarade or someone else. */
export function wasAnswered(items: readonly Item[], me: string): boolean {
  const said = items.findIndex((item) => writerOf(item) === me)
  return (
    said !== -1 &&
    items
      .slice(said + 1)
      .some(
        (item) => item.kind === 'text' || (item.kind === 'agent_message' && writerOf(item) !== me),
      )
  )
}

/** Once something answered the guest: how to keep the conversation, and what they asked for it. */
function Keep(props: {
  readonly room: string
  readonly me: string | null
  readonly onKeep: (email?: string) => void
}) {
  const t = useWords()
  const { items } = useConversation(props.room)
  const own = useOwnAccountRequest()
  if (props.me === null || own.state !== 'ready') return null
  const asked = requestWords(own.value) !== null
  if (!asked && !wasAnswered(items, props.me)) return null
  return (
    <WebView style={classes('wica-keep')}>
      {/* Said to whoever listens to the page; the button shows the rest their one line. */}
      {asked ? null : (
        <WebText role="status" style={classes('wica-hidden')}>
          {own.value.state === 'closed' ? t('people:keepCreate') : t('people:keepAsk')}
        </WebText>
      )}
      <AskAccount own={own.value} onAsked={own.reload} onCreate={props.onKeep} keeps />
    </WebView>
  )
}
