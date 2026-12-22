// The search across every room, from the rail: the Wicamarades and Wichilds by their names, and
// the quick questions by the words of their titles (ADR 0023), whatever organization they are in;
// then the rooms where the words were said, with the newest message that holds them.

import {
  useAgents,
  useConversation,
  useConversations,
} from '@workers-intelligence-commons/wica-react'
import { Icon } from '@workers-intelligence-commons/icons'
import { Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { type Said, saidIn } from './said.ts'
import { type Route, useRoute } from '../navigation.ts'
import { Avatar } from '../rooms/Avatar.tsx'
import { matchesTitle } from '../screens/Sidebar.tsx'
import { useFocusWhenOpen } from '../ui/focus.ts'
import { Empty } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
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

/** How many rooms the search shows at most. */
const FOUND_AT_MOST = 20

/** How many quick questions, the newest first, are searched for words said in them. */
const READ_AT_MOST = 30
/** From how many characters the messages are searched: one letter is in all of them. */
const SAID_FROM = 2

/** The row of a room where the words were said; nothing when they were not. */
function SaidRow(props: {
  readonly id: string
  readonly to: Route
  readonly title: string
  readonly icon: React.ReactNode
  readonly search: string
  readonly onSaid: (id: string, said: boolean) => void
}) {
  const { id, search, onSaid } = props
  const { items } = useConversation(id)
  const said: Said | null = useMemo(() => saidIn(items, search), [items, search])
  const found = said !== null
  useEffect(() => {
    onSaid(id, found)
    return () => onSaid(id, false)
  }, [id, found, onSaid])
  if (said === null) return null
  return (
    <WebView role="listitem">
      <RoomRow to={props.to} current={false}>
        {props.icon}
        <WebView style={classes('wica-row-text')}>
          <WebText style={classes('wica-row-title')}>{props.title}</WebText>
          <WebText style={classes('wica-said')}>
            {said.before}
            <WebText style={classes('wica-said-word')}>{said.word}</WebText>
            {said.after}
          </WebText>
        </WebView>
      </RoomRow>
    </WebView>
  )
}

export function SearchDialog(props: { readonly open: boolean; readonly onClose: () => void }) {
  const { agents, children } = useAgents()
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
  const all = [...agents, ...[...children.values()].flat()]
  const wicamarades = all.filter((a) => matchesTitle(a.name, search))
  const questions = conversations.filter((c) => matchesTitle(c.title, search))
  const named = wicamarades.length + questions.length
  const [saidWhere, setSaidWhere] = useState<ReadonlySet<string>>(new Set())
  const onSaid = useCallback((id: string, said: boolean) => {
    setSaidWhere((before) => {
      if (before.has(id) === said) return before
      const next = new Set(before)
      if (said) next.add(id)
      else next.delete(id)
      return next
    })
  }, [])
  const reads = props.open && search.trim().length >= SAID_FROM
  const found = named + saidWhere.size
  return (
    <Dialog title="Find a room" open={props.open} onClose={props.onClose}>
      <WebView
        style={classes('wica-search')}
        onKeyDown={(event) => searchKey(event as unknown as Parameters<typeof searchKey>[0])}
      >
        {/* A plain field: a search field of the browser takes the first Escape to empty itself,
            and the person would press it twice to close. */}
        <TextInput
          label="Name, title or words"
          hint="The name of a Wicamarade, the title of a quick question, or words from a conversation. Enter opens the first room."
          value={search}
          ref={field}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search.trim() === '' || found > 0 ? null : (
          <Empty>No room has these words, in its name or in what was said.</Empty>
        )}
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
            {questions.slice(0, FOUND_AT_MOST).map((c) => (
              <WebView key={c.id} role="listitem">
                <RoomRow to={{ page: 'conversation', conversationId: c.id }} current={false}>
                  <Icon name="chat-circle-dots" size={20} />
                  <WebText style={classes('wica-row-title')}>{c.title || 'Untitled'}</WebText>
                </RoomRow>
              </WebView>
            ))}
          </WebView>
        )}
        {reads ? (
          <WebView style={classes(saidWhere.size === 0 ? 'wica-hidden' : '')}>
            <WebText role="heading" aria-level={3} style={classes('wica-side-label')}>
              Said in
            </WebText>
            <WebView role="list" aria-label="Rooms where it was said">
              {all.map((agent) => (
                <SaidRow
                  key={agent.id}
                  id={agent.id}
                  to={{ page: 'agent', agentId: agent.id }}
                  title={agent.name}
                  icon={<Avatar id={agent.id} />}
                  search={search}
                  onSaid={onSaid}
                />
              ))}
              {conversations.slice(0, READ_AT_MOST).map((c) => (
                <SaidRow
                  key={c.id}
                  id={c.id}
                  to={{ page: 'conversation', conversationId: c.id }}
                  title={c.title || 'Untitled'}
                  icon={<Icon name="chat-circle-dots" size={20} />}
                  search={search}
                  onSaid={onSaid}
                />
              ))}
            </WebView>
          </WebView>
        ) : null}
      </WebView>
    </Dialog>
  )
}
