// The person's agents, with the sub-agents each one started under it (ADR 0014); the search that
// finds their conversations without agent, which no list shows (ADR 0023); and the ways to a new
// agent, a quick question, the trash and the settings.

import type { AgentRow, ConversationRow } from '@workers-intelligence-commons/wica-client'
import { useAgents, useConversations } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  ConversationItem,
  ConversationList,
  Skeleton,
  TextInput,
} from '@workers-intelligence-commons/components'
import { Crab } from '@workers-intelligence-commons/wica-crab'
import { type ReactNode, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Link } from '../Link.tsx'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { Aside, Empty, WicaMark } from '../ui/kit.tsx'
import { color, space } from '../ui/theme.ts'
import { WebView } from '../ui/web.ts'
import { NewAgent } from './NewAgent.tsx'

/** How many conversations the search shows at most. */
const FOUND_AT_MOST = 20

/** Whether every word of `search` is in `title`, whatever their case. */
export function matchesTitle(title: string, search: string): boolean {
  const words = search.toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  const text = title.toLocaleLowerCase()
  return words.length > 0 && words.every((word) => text.includes(word))
}

/** The height of an agent's crab in the list, the smallest the crab is drawn at. */
const CRAB_HEIGHT = 24

/** An item of the list that changes the page without loading it again. */
function Item(props: {
  readonly to: Route
  readonly title: string
  readonly current: boolean
  readonly depth?: number
  /** Draws the crab of this agent's id before the title. */
  readonly crab?: string
}) {
  return (
    <ConversationItem
      title={props.title}
      current={props.current}
      href={pathOf(props.to)}
      link={(p) => (
        <Link
          to={props.to}
          classNames={p.className ?? ''}
          current={p['aria-current'] === 'page'}
          style={{
            paddingLeft: space[3] + Math.min(props.depth ?? 0, 2) * space[6],
            // Inline, so that it wins over the design system's class, which spreads the line.
            ...(props.crab === undefined ? {} : { justifyContent: 'flex-start' }),
          }}
        >
          {props.crab === undefined ? null : <Crab seed={props.crab} size={CRAB_HEIGHT} scrap />}
          {p.children}
        </Link>
      )}
    />
  )
}

/** An agent in the list, its crab before its name, a step further in for each parent agent. */
export function AgentItem(props: {
  readonly agent: Pick<AgentRow, 'id' | 'name' | 'stopped'>
  readonly current: boolean
  readonly depth: number
}) {
  const { agent } = props
  return (
    <Item
      to={{ page: 'agent', agentId: agent.id }}
      title={agent.stopped ? `${agent.name} (stopped)` : agent.name}
      current={props.current}
      depth={props.depth}
      crab={agent.id}
    />
  )
}

/** The frame of a sidebar: Wica's mark and a main action, the lists, and the foot. */
export function SidebarFrame(props: {
  readonly action: ReactNode
  readonly children: ReactNode
  readonly foot: ReactNode
}) {
  return (
    <WebView role="navigation" aria-label="Wica" style={styles.frame}>
      <View style={styles.head}>
        <Link to={{ page: 'home' }} label="Home">
          <WicaMark height={32} />
        </Link>
        {props.action}
      </View>
      <View style={styles.lists}>{props.children}</View>
      <WebView role="contentinfo" style={styles.foot}>
        {props.foot}
      </WebView>
    </WebView>
  )
}

export function Sidebar(props: {
  readonly route: Route
  readonly name: string
  /** `null` where no one signs out, on a Wica that runs for one person. */
  readonly onSignOut: (() => void) | null
}) {
  const { agents, children, isLoading } = useAgents()
  const [creating, setCreating] = useState(false)
  const current = props.route.page === 'agent' ? props.route.agentId : null

  // Each agent, then the sub-agents it started, a step further in.
  const rows = (list: readonly AgentRow[], depth: number): [AgentRow, number][] =>
    list.flatMap((agent) => [
      [agent, depth] as [AgentRow, number],
      ...rows(children.get(agent.id) ?? [], depth + 1),
    ])

  return (
    <SidebarFrame
      action={
        <Button variant="primary" onClick={() => setCreating(true)}>
          New agent
        </Button>
      }
      foot={
        <>
          <Aside style={styles.who}>{props.name}</Aside>
          <Link
            button="quiet"
            to={{ page: 'settings', place: { group: 'you', section: 'profile' }, menu: true }}
          >
            Settings
          </Link>
          <Link button="quiet" to={{ page: 'trash' }} current={props.route.page === 'trash'}>
            Trash
          </Link>
          {props.onSignOut === null ? null : (
            <Button variant="quiet" onClick={props.onSignOut}>
              Sign out
            </Button>
          )}
        </>
      }
    >
      {isLoading ? (
        <Skeleton lines={4} label="Loading your agents" />
      ) : agents.length === 0 ? (
        <Empty>No agent yet. Make one for each part of your life you want help with.</Empty>
      ) : (
        <ConversationList label="Your agents">
          {rows(agents, 0).map(([agent, depth]) => (
            <AgentItem key={agent.id} agent={agent} current={agent.id === current} depth={depth} />
          ))}
        </ConversationList>
      )}
      <Link button="quiet" to={{ page: 'conversation', conversationId: null }}>
        Ask a quick question
      </Link>
      <Search route={props.route} />
      <NewAgent
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(agentId) => {
          setCreating(false)
          navigate({ page: 'agent', agentId })
        }}
      />
    </SidebarFrame>
  )
}

/** The search of the person's conversations without agent, by the words of their titles. */
function Search(props: { readonly route: Route }) {
  const { conversations, isLoading } = useConversations()
  const [search, setSearch] = useState('')
  const current = props.route.page === 'conversation' ? props.route.conversationId : null
  const found =
    search.trim() === '' ? [] : conversations.filter((c) => matchesTitle(c.title, search))
  return (
    <View style={styles.search}>
      <TextInput
        type="search"
        label="Find a quick question"
        hint="Your conversations without agent, by the words of their titles."
        value={search}
        onChange={(e) => setSearch(e.target.value)}
      />
      {search.trim() === '' ? null : isLoading ? (
        <Skeleton lines={2} label="Searching" />
      ) : found.length === 0 ? (
        <Empty>No title has these words.</Empty>
      ) : (
        <ConversationList label="Conversations found">
          {found.slice(0, FOUND_AT_MOST).map((c) => (
            <Item
              key={c.id}
              to={{ page: 'conversation', conversationId: c.id }}
              title={c.title || 'Untitled'}
              current={c.id === current}
            />
          ))}
        </ConversationList>
      )}
    </View>
  )
}

/** A guest's sidebar: their conversations, all without agent, and the way to an account. */
export function GuestSidebar(props: { readonly route: Route }) {
  const { conversations, isLoading } = useConversations()
  const current = props.route.page === 'conversation' ? props.route.conversationId : null
  return (
    <SidebarFrame
      action={
        <Link button="primary" to={{ page: 'conversation', conversationId: null }}>
          New conversation
        </Link>
      }
      foot={
        <>
          <Aside style={styles.who}>Guest</Aside>
          <Link button="quiet" to={{ page: 'sign-in', error: null }}>
            Sign in or create an account
          </Link>
        </>
      }
    >
      {isLoading ? (
        <Skeleton lines={3} label="Loading your conversations" />
      ) : conversations.length === 0 ? (
        <Empty>Your conversations appear here.</Empty>
      ) : (
        <ConversationList label="Your conversations">
          {conversations.map((c: ConversationRow) => (
            <Item
              key={c.id}
              to={{ page: 'conversation', conversationId: c.id }}
              title={c.title || 'Untitled'}
              current={c.id === current}
            />
          ))}
        </ConversationList>
      )}
    </SidebarFrame>
  )
}

const styles = StyleSheet.create({
  frame: {
    flex: 1,
    minHeight: 0,
    gap: space[3],
    paddingVertical: space[4],
    paddingHorizontal: space[3],
    backgroundColor: color.paper,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  lists: { flexGrow: 1, flexShrink: 1, minHeight: 0, gap: space[3], overflow: 'scroll' },
  search: { gap: space[2], paddingTop: space[3], borderTopWidth: 1, borderColor: color.line },
  foot: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    gap: space[2],
    paddingTop: space[3],
    borderTopWidth: 1,
    borderColor: color.line,
  },
  who: { flexBasis: '100%', paddingHorizontal: space[2] },
})
