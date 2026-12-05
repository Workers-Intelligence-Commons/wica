// The person's agents, with the sub-agents each one started under it (ADR 0014), and the ways to a
// new agent, a loose thread and the settings.

import type { AgentRow } from '@workers-intelligence-commons/wica-hub-client'
import { useAgents } from '@workers-intelligence-commons/wica-hub-react'
import {
  Button,
  ConversationItem,
  ConversationList,
  Mark,
  Skeleton,
} from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Link } from '../Link.tsx'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { NewAgent } from './NewAgent.tsx'

export function Sidebar(props: {
  readonly route: Route
  readonly name: string
  readonly onSignOut: () => void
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
          <Link {...p} className={`${p.className ?? ''} depth-${Math.min(depth, 3)}`} to={to} />
        )}
      />
    )
  }

  return (
    <aside className="sidebar">
      <div className="sidebar-head">
        <Link to={{ page: 'home' }} aria-label="Home">
          <Mark name="hub" height={32} label="WIC hub" />
        </Link>
        <Button variant="primary" onClick={() => setCreating(true)}>
          New agent
        </Button>
      </div>
      {isLoading ? (
        <Skeleton lines={4} label="Loading your agents" />
      ) : agents.length === 0 ? (
        <p className="empty">No agent yet.</p>
      ) : (
        <ConversationList label="Your agents">{rows(agents, 0).map(item)}</ConversationList>
      )}
      <Link className="wic-btn wic-focus wic-btn-quiet" to={{ page: 'thread', threadId: null }}>
        Ask a quick question
      </Link>
      <footer className="sidebar-foot">
        <span className="who">{props.name}</span>
        <Link
          className="wic-btn wic-focus wic-btn-quiet"
          to={{ page: 'settings', section: 'account' }}
        >
          Settings
        </Link>
        <Button variant="quiet" onClick={props.onSignOut}>
          Sign out
        </Button>
      </footer>
      <NewAgent
        open={creating}
        onClose={() => setCreating(false)}
        onCreated={(agentId) => {
          setCreating(false)
          navigate({ page: 'agent', agentId })
        }}
      />
    </aside>
  )
}
