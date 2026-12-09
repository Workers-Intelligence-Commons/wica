// The search across every room, from the rail: the Wicamarades and Wichilds by their names, and
// the quick questions by the words of their titles (ADR 0023), whatever organization they are in.

import { useAgents, useConversations } from '@workers-intelligence-commons/wica-react'
import { Icon } from '@workers-intelligence-commons/icons'
import { Dialog, TextInput } from '@workers-intelligence-commons/components'
import { useEffect, useRef, useState } from 'react'
import { useRoute } from '../navigation.ts'
import { Avatar } from '../rooms/Avatar.tsx'
import { matchesTitle } from '../screens/Sidebar.tsx'
import { useFocusWhenOpen } from '../ui/focus.ts'
import { Empty } from '../ui/kit.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { RoomRow } from './RoomList.tsx'

/** How many rooms the search shows at most. */
const FOUND_AT_MOST = 20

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
  const found = wicamarades.length + questions.length
  return (
    <Dialog title="Search everywhere" open={props.open} onClose={props.onClose}>
      <WebView style={classes('wica-search')}>
        <TextInput
          type="search"
          label="Find a room"
          hint="Your Wicamarades by their names, your quick questions by the words of their titles."
          value={search}
          ref={field}
          onChange={(e) => setSearch(e.target.value)}
        />
        {search.trim() === '' ? null : found === 0 ? (
          <Empty>No name or title has these words.</Empty>
        ) : (
          <WebView role="list" aria-label="Rooms found">
            {wicamarades.slice(0, FOUND_AT_MOST).map((agent) => (
              <WebView key={agent.id} role="listitem">
                <RoomRow to={{ page: 'agent', agentId: agent.id }} current={false}>
                  <Avatar id={agent.id} presence="idle" />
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
      </WebView>
    </Dialog>
  )
}
