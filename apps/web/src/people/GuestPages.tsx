// What someone who came by a link sees (ADR 0087): the conversation they came for, whole and at once,
// and nothing else of Wica. After the first reply, one calm line above the field offers an account,
// which is the same person: they keep the conversation.

import { useAround, useConversation } from '@workers-intelligence-commons/wica-react'
import { Button, Skeleton } from '@workers-intelligence-commons/components'
import type { Item } from '@workers-intelligence-commons/wica-client'
import { useEffect, useRef, useState } from 'react'
import { writerOf } from '../conversation/view.ts'
import { navigate, type Route } from '../navigation.ts'
import { Link } from '../Link.tsx'
import { MateCrab } from './Face.tsx'
import { firstNameOf, usePeople } from './people.ts'
import { keepRoom } from './kept.ts'
import { HasEnded, LinkIsClosed, NO_LONGER_SHARED } from './LinkScreen.tsx'
import { ConversationScreen } from '../screens/ConversationScreen.tsx'
import { SignIn } from '../screens/SignIn.tsx'
import { ConnectionLine } from '../shell/ConnectionLine.tsx'
import { PageTitle, RoomTitle } from '../shell/title.tsx'
import { Heading, Row, Standalone, WicaMark } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'

const roomRoute = (kind: 'agent' | 'channel', id: string): Route =>
  kind === 'agent' ? { page: 'agent', agentId: id } : { page: 'conversation', conversationId: id }

export function GuestPages(props: { readonly route: Route }) {
  const { route } = props
  const { around } = useAround()
  const people = usePeople()
  const [signing, setSigning] = useState<'new' | 'known' | null>(null)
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
  const sign = (how: 'new' | 'known') => {
    if (room !== undefined)
      keepRoom({
        to: roomRoute(room.kind, room.id),
        name: room.room?.title ?? 'This conversation',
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
          joining={{ isNew: signing === 'new', onBack: () => setSigning(null) }}
          onSignedIn={() => location.reload()}
        />
      </>
    )
  if (around === null || only !== undefined)
    return <Skeleton lines={6} label="Opening the conversation" />
  if (room === undefined && rooms.length === 0)
    return (
      <Standalone>
        <PageTitle route={null} page={ended ? NO_LONGER_SHARED : 'This link is closed'} />
        <WicaMark height={56} />
        {ended ? <HasEnded /> : <LinkIsClosed />}
        <Row>
          <Button variant="primary" onClick={() => sign('known')} label="Sign in" />
        </Row>
      </Standalone>
    )
  if (room === undefined)
    return (
      <Standalone>
        <PageTitle route={null} page="Your conversations" />
        <WicaMark height={56} />
        {ended ? <HasEnded /> : null}
        <Heading>Where do you want to go?</Heading>
        <WebView role="list" style={classes('wica-guest-rooms')}>
          {rooms.map(({ id, kind, owner, room: view }) => (
            <WebView key={id} role="listitem">
              <Link to={roomRoute(kind, id)} classNames="wica-row wic-focus">
                {kind === 'agent' ? <MateCrab id={id} size={34} /> : null}
                <WebText style={classes('wica-row-title')}>
                  {view?.title ?? 'A conversation'}
                </WebText>
                <WebText style={classes('wica-handle')}>
                  {`of ${firstNameOf(people.personOf(owner))}`}
                </WebText>
              </Link>
            </WebView>
          ))}
        </WebView>
        <Row>
          <Button variant="quiet" onClick={() => sign('known')} label="I have an account" />
        </Row>
      </Standalone>
    )
  return (
    <WebView style={classes('wica-guest')}>
      <RoomTitle route={route} />
      <WebView role="banner" style={classes('wica-strip')}>
        <WicaMark height={28} />
        <Button variant="quiet" onClick={() => sign('known')} label="I have an account" />
      </WebView>
      <WebView role="main" style={classes('wica-main')}>
        <ConnectionLine />
        <ConversationScreen
          key={room.id}
          conversationId={room.id}
          above={<Keep room={room.id} me={people.me?.id ?? null} onKeep={() => sign('new')} />}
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

/** Once something answered the guest: how to keep the conversation. */
function Keep(props: {
  readonly room: string
  readonly me: string | null
  readonly onKeep: () => void
}) {
  const { items } = useConversation(props.room)
  if (props.me === null || !wasAnswered(items, props.me)) return null
  return (
    <WebView role="status" style={classes('wica-keep')}>
      <WebText style={classes('wica-keep-words')}>
        Create an account to keep this conversation
      </WebText>
      <Button variant="ink" onClick={props.onKeep} label="Create an account" />
    </WebView>
  )
}
