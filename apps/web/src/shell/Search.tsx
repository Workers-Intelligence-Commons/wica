// The search across every room, from the rail: the Wicamarades and the channels by their names, and
// the quick questions by the words of their titles (ADR 0023), whatever organization they are in;
// then the messages that hold the words (ADR 0090), each of which opens its room where it was said.

import { useConversations } from '@workers-intelligence-commons/wica-react'
import { Icon } from '@workers-intelligence-commons/icons'
import type { FoundMessageView } from '@workers-intelligence-commons/wica-client/api'
import { findAll, wordsOf } from '@workers-intelligence-commons/wica-client/said'
import { Button, Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { messageAt } from '../conversation/arrival.ts'
import { useRoute } from '../navigation.ts'
import { Avatar } from '../rooms/Avatar.tsx'
import { firstNameOf, usePeople, useRooms } from '../people/people.ts'
import { whenOf } from '../shelf/place.ts'
import { useFocusWhenOpen } from '../ui/focus.ts'
import { Empty } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { useFoundMessages } from './found.ts'
import { matchesTitle } from './matches.ts'
import { RoomRow } from './RoomList.tsx'

/** What the keyboard does in the search: Enter opens the first room, the arrows walk the rooms. */
export function searchKey(event: {
  readonly key: string
  readonly target: unknown
  readonly currentTarget: unknown
  preventDefault(): void
}) {
  const { key } = event
  if (key !== 'Enter' && key !== 'ArrowDown' && key !== 'ArrowUp') return
  const target = event.target as HTMLElement
  const box = target.closest('.wica-search')
  if (box === null) return
  const field = box.querySelector<HTMLElement>('input')
  const rooms = [...box.querySelectorAll<HTMLElement>('.wica-row')]
  const at = rooms.indexOf(target)
  if (key === 'Enter') {
    // On a room, Enter is the link's own.
    if (at !== -1) return
    event.preventDefault()
    rooms[0]?.click()
    return
  }
  event.preventDefault()
  if (key === 'ArrowDown') rooms[Math.min(at + 1, rooms.length - 1)]?.focus()
  else if (at !== -1) (at === 0 ? field : rooms[at - 1])?.focus()
}

/** How many rooms, and how many messages before the person asks for more, the search shows. */
const FOUND_AT_MOST = 20

/** What is said around the words looked for, with these marked. */
function Around(props: { readonly text: string; readonly words: readonly string[] }) {
  const { text } = props
  const found = props.words
    .flatMap((word) => findAll(text, word))
    .toSorted((a, b) => a.start - b.start || b.end - a.end)
  const parts: React.ReactNode[] = []
  let at = 0
  for (const { start, end } of found) {
    if (start < at) continue
    parts.push(
      text.slice(at, start),
      <WebText key={start} style={classes('wica-found-word')}>
        {text.slice(start, end)}
      </WebText>,
    )
    at = end
  }
  return (
    <WebText style={classes('wica-found-text')}>
      {parts}
      {text.slice(at)}
    </WebText>
  )
}

/** A message that holds the words, under its room, who wrote it and when. */
function MessageRow(props: {
  readonly message: FoundMessageView
  readonly words: readonly string[]
  readonly onFollow: () => void
}) {
  const { message, words } = props
  const { agents, nameOf } = useRooms()
  const { personOf, me } = usePeople()
  const { conversations } = useConversations()
  const { conversation: id, by, sender } = message
  const agent = agents.find((it) => it.id === id)
  const isQuestion = conversations.some((it) => it.id === id)
  const room = agent?.name ?? (message.title || 'Untitled')
  const who =
    by === 'agent'
      ? (nameOf(sender ?? '') ?? 'Another Wicamarade')
      : by === 'answer'
        ? agent === undefined
          ? 'Wica'
          : room
        : sender === null || sender === me?.id
          ? 'You'
          : firstNameOf(personOf(sender))
  const main = by === 'answer' && agent !== undefined ? room : `${room}, ${who}`
  return (
    <WebView role="listitem">
      <RoomRow
        to={
          agent === undefined
            ? { page: 'conversation', conversationId: id }
            : { page: 'agent', agentId: id }
        }
        message={{ at: messageAt('', { item: message.message, journal: message.journal }), words }}
        onFollow={props.onFollow}
        current={false}
      >
        {agent === undefined ? (
          <Icon name={isQuestion ? 'chat-circle-dots' : 'users'} size={20} />
        ) : (
          <Avatar id={id} />
        )}
        <WebView style={classes('wica-row-text')}>
          <WebText style={classes('wica-row-title')}>{main}</WebText>
          <WebText style={classes('wica-found-when')}>{whenOf(message.at)}</WebText>
          <Around text={message.text} words={words} />
        </WebView>
      </RoomRow>
    </WebView>
  )
}

export function SearchDialog(props: { readonly open: boolean; readonly onClose: () => void }) {
  const { agents, channels } = useRooms()
  const { conversations } = useConversations()
  const [search, setSearch] = useState('')
  const route = useRoute()
  // Following a room closes the search.
  const at = JSON.stringify(route)
  const close = useRef(props.onClose)
  close.current = props.onClose
  const opened = useRef(at)
  useEffect(() => {
    if (opened.current !== at) close.current()
    opened.current = at
  }, [at])
  const field = useFocusWhenOpen(props.open)
  const wicamarades = agents.filter((a) => matchesTitle(a.name, search))
  const gathered = channels.filter((c) => matchesTitle(c.title, search))
  const questions = conversations.filter((c) => matchesTitle(c.title, search))
  const named = wicamarades.length + gathered.length + questions.length
  const said = useFoundMessages(search, props.open)
  const words = wordsOf(search)
  /** The words whose messages the person asked to see all of. */
  const [whole, setWhole] = useState('')
  const shown = whole === search ? said.messages : said.messages.slice(0, FOUND_AT_MOST)
  return (
    <Dialog title="Find a message or a room" open={props.open} onClose={props.onClose}>
      <WebView
        style={classes('wica-search')}
        onKeyDown={(event) => searchKey(event as unknown as Parameters<typeof searchKey>[0])}
      >
        {/* A plain field: a search field of the browser takes the first Escape to empty itself,
            and the person would press it twice to close. */}
        <TextInput
          label="Words, a name or a title"
          hint="Words from a message, whatever their accents, or the name of a room. Enter opens the first one found."
          value={search}
          ref={field}
          onChange={(e) => setSearch(e.target.value)}
        />
        {named === 0 ? null : (
          <WebView role="list" aria-label="Rooms found">
            {wicamarades.slice(0, FOUND_AT_MOST).map((agent) => (
              <WebView key={agent.id} role="listitem">
                <RoomRow to={{ page: 'agent', agentId: agent.id }} current={false}>
                  <Avatar id={agent.id} />
                  <WebText style={classes('wica-row-title')}>{agent.name}</WebText>
                </RoomRow>
              </WebView>
            ))}
            {[
              ...gathered.map((row) => ({ row, icon: 'users' as const })),
              ...questions.map((row) => ({ row, icon: 'chat-circle-dots' as const })),
            ]
              .slice(0, FOUND_AT_MOST)
              .map(({ row, icon }) => (
                <WebView key={row.id} role="listitem">
                  <RoomRow to={{ page: 'conversation', conversationId: row.id }} current={false}>
                    <Icon name={icon} size={20} />
                    <WebText style={classes('wica-row-title')}>{row.title || 'Untitled'}</WebText>
                  </RoomRow>
                </WebView>
              ))}
          </WebView>
        )}
        {shown.length === 0 ? null : (
          <>
            <WebText role="heading" aria-level={3} style={classes('wica-side-label')}>
              Messages
            </WebText>
            <WebView role="list" aria-label="Messages found">
              {shown.map((message) => (
                <MessageRow
                  key={`${message.journal}/${message.message}`}
                  message={message}
                  words={words}
                  onFollow={props.onClose}
                />
              ))}
            </WebView>
          </>
        )}
        {shown.length < said.messages.length ? (
          <Button onClick={() => setWhole(search)} label="Show more messages" />
        ) : null}
        <WebView role="status">
          {said.state === 'reading' ? (
            <Empty>Looking in your conversations…</Empty>
          ) : said.state === 'ready' && named + said.messages.length === 0 ? (
            <Empty>No message and no room has these words.</Empty>
          ) : said.state === 'partly' || said.state === 'failed' ? (
            <Empty>
              {said.state === 'failed'
                ? 'Wica could not look in your messages.'
                : 'Wica could not look in all your messages.'}
            </Empty>
          ) : null}
        </WebView>
        {said.state === 'partly' || said.state === 'failed' ? (
          <Button onClick={said.again} label="Try again" />
        ) : null}
      </WebView>
    </Dialog>
  )
}
