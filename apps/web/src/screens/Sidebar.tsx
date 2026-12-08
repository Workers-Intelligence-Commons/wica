// The person's agents, with the sub-agents each one started under it (ADR 0014), and the ways to a
// new agent, a conversation without agent and the settings.

import type { AgentRow } from '@workers-intelligence-commons/wica-client'
import { useAgents } from '@workers-intelligence-commons/wica-react'
import {
  Button,
  ConversationItem,
  ConversationList,
  Skeleton,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Link } from '../Link.tsx'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { Empty, WicaMark } from '../ui/kit.tsx'
import { color, space } from '../ui/theme.ts'
import { WebView } from '../ui/web.ts'
import { NewAgent } from './NewAgent.tsx'

export function Sidebar(props: {
  readonly route: Route
  readonly name: string
  readonly onSignOut: () => void
  /** On a narrow screen the agents sit above the page, at its full width. */
  readonly narrow: boolean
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
  const item = ([agent, depth]: [AgentRow, number]) => {
    const to: Route = { page: 'agent', agentId: agent.id }
    const title = agent.stopped ? `${agent.name} (stopped)` : agent.name
    return (
      <ConversationItem
        key={agent.id}
        title={title}
        current={agent.id === current}
        href={pathOf(to)}
        link={(p) => (
          <Link
            to={to}
            classNames={p.className ?? ''}
            current={p['aria-current'] === 'page'}
            style={{ paddingLeft: space[3] + Math.min(depth, 2) * space[6] }}
          >
            {p.children}
          </Link>
        )}
      />
    )
  }

  return (
    <WebView role="complementary" style={props.narrow ? styles.above : styles.beside}>
      <View style={styles.head}>
        <Link to={{ page: 'home' }} label="Home">
          <WicaMark height={32} />
        </Link>
        <Button variant="primary" onClick={() => setCreating(true)}>
          New agent
        </Button>
      </View>
      <View style={styles.list}>
        {isLoading ? (
          <Skeleton lines={4} label="Loading your agents" />
        ) : agents.length === 0 ? (
          <Empty>No agent yet.</Empty>
        ) : (
          <ConversationList label="Your agents">{rows(agents, 0).map(item)}</ConversationList>
        )}
      </View>
      <Link button="quiet" to={{ page: 'conversation', conversationId: null }}>
        Ask a quick question
      </Link>
      <WebView role="contentinfo" style={styles.foot}>
        <Link
          to={{ page: 'settings', place: { group: 'you', section: 'profile' } }}
          label={`Settings of ${props.name}`}
          style={styles.who}
        >
          {props.name}
        </Link>
        <Button variant="quiet" onClick={props.onSignOut}>
          Sign out
        </Button>
      </WebView>
      <NewAgent
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(agentId) => {
          setCreating(false)
          navigate({ page: 'agent', agentId })
        }}
      />
    </WebView>
  )
}

const styles = StyleSheet.create({
  beside: {
    width: 300,
    gap: space[3],
    paddingVertical: space[4],
    paddingHorizontal: space[3],
    borderRightWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
    overflow: 'scroll',
  },
  above: {
    gap: space[3],
    paddingVertical: space[4],
    paddingHorizontal: space[3],
    borderBottomWidth: 1,
    borderColor: color.line,
    backgroundColor: color.paper,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space[3],
  },
  list: { flexGrow: 1, flexShrink: 1, minHeight: 0 },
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
