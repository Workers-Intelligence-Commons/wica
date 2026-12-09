// The sidebar (the wica-interface skill, "Global things on the outermost layer"): only the rooms
// of the organization the person is in. Its Wicamarades first, each with its crab, the dot of its
// presence, what it does now and its unread replies, its Wichilds folded under it (ADR 0014); then
// its quick questions (ADR 0023); and at the end, quietly, the ways to a new Wicamarade and to a
// quick question.

import type { AgentRow, ConversationRow } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import { useAgents, useConversations } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { useState } from 'react'
import { Pressable } from 'react-native'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { Avatar } from '../rooms/Avatar.tsx'
import { PRESENCE_WORDS } from '../rooms/presence.ts'
import { useRoomState } from '../rooms/watch.tsx'
import { NewAgent } from '../screens/NewAgent.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { inOrganization } from './organization.tsx'
import { type ExplanationKey, explains } from '../explain/explanations.ts'

/** How many quick questions the sidebar lists; the search of the rail finds the others. */
export const QUICK_QUESTIONS_SHOWN = 8

/** A row of the sidebar that changes the page without loading it again. */
export function RoomRow(props: {
  readonly to: Route
  readonly current: boolean
  readonly children: React.ReactNode
  readonly label?: string
  readonly depth?: number
  readonly quiet?: boolean
  readonly explain?: ExplanationKey
}) {
  const look = [
    'wica-row',
    'wic-focus',
    props.current ? 'wica-row-current' : '',
    props.depth ? 'wica-row-sub' : '',
    props.quiet ? 'wica-row-quiet' : '',
  ]
  return (
    <WebText
      role="link"
      href={pathOf(props.to)}
      {...(props.label ? { 'aria-label': props.label } : {})}
      {...(props.current ? { 'aria-current': 'page' as const } : {})}
      {...(props.explain ? { dataSet: { explain: props.explain } } : {})}
      style={classes(look.filter(Boolean).join(' '))}
      onPress={(event) => {
        const click = event as unknown as {
          metaKey?: boolean
          ctrlKey?: boolean
          shiftKey?: boolean
          preventDefault(): void
        }
        if (click.metaKey || click.ctrlKey || click.shiftKey) return
        click.preventDefault()
        navigate(props.to)
      }}
    >
      {props.children}
    </WebText>
  )
}

/** A Wicamarade's row: its crab and presence, its name, what it does now, its unread replies. */
export function WicamaradeRow(props: {
  readonly agent: Pick<AgentRow, 'id' | 'name' | 'stopped'>
  readonly current: boolean
  readonly depth: number
}) {
  const { agent } = props
  const state = useRoomState(agent.id)
  const presence = state?.presence ?? (agent.stopped ? 'stopped' : 'idle')
  const sub =
    state?.doing ??
    (presence === 'waiting' || presence === 'stopped' ? PRESENCE_WORDS[presence] : '')
  const unread = state?.unread ?? 0
  const words = [agent.name, sub, unread > 0 ? `${unread} unread` : ''].filter(Boolean)
  return (
    <RoomRow
      to={{ page: 'agent', agentId: agent.id }}
      current={props.current}
      depth={props.depth}
      label={words.join(', ')}
      explain="wicamarade"
    >
      <Avatar
        id={agent.id}
        presence={presence}
        size={props.depth > 0 ? 24 : 28}
        scrap={props.current}
      />
      <WebView style={classes('wica-row-text')}>
        <WebText style={classes('wica-row-title')}>{agent.name}</WebText>
        {sub ? <WebText style={classes('wica-row-line')}>{sub}</WebText> : null}
      </WebView>
      {unread > 0 ? (
        <WebText style={classes('wica-unread')} aria-hidden>
          {unread}
        </WebText>
      ) : null}
    </RoomRow>
  )
}

export function RoomList(props: {
  readonly route: Route
  readonly organizationId: string | null
  readonly organizationName: string
}) {
  const { agents, children, isLoading } = useAgents()
  const { conversations } = useConversations()
  const [creating, setCreating] = useState(false)
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set())
  const current =
    props.route.page === 'agent'
      ? props.route.agentId
      : props.route.page === 'conversation'
        ? props.route.conversationId
        : null
  const here = agents.filter((a) => inOrganization(a, props.organizationId))
  const questions = conversations
    .filter((c) => inOrganization(c, props.organizationId))
    .slice(0, QUICK_QUESTIONS_SHOWN)

  /** Whether the room `id` or one of the Wichilds under it is open. */
  const holdsCurrent = (id: string): boolean =>
    id === current || (children.get(id) ?? []).some((child) => holdsCurrent(child.id))

  const rows = (list: readonly AgentRow[], depth: number): React.ReactNode[] =>
    list.flatMap((agent) => {
      const under = children.get(agent.id) ?? []
      const open = unfolded.has(agent.id) || holdsCurrent(agent.id)
      return [
        <WebView key={agent.id} role="listitem" style={classes('wica-row-wrap')}>
          <WicamaradeRow agent={agent} current={agent.id === current} depth={depth} />
          {under.length === 0 ? null : (
            <IconButton
              icon={open ? 'caret-down' : 'caret-right'}
              size={16}
              tip="left"
              label={
                open
                  ? `Fold the Wichilds of ${agent.name}`
                  : `Show the ${under.length === 1 ? 'Wichild' : `${under.length} Wichilds`} of ${agent.name}`
              }
              expanded={open}
              look="wica-row-fold"
              onPress={() => {
                const next = new Set(unfolded)
                if (open) next.delete(agent.id)
                else next.add(agent.id)
                setUnfolded(next)
              }}
            />
          )}
        </WebView>,
        ...(open ? rows(under, depth + 1) : []),
      ]
    })

  return (
    <WebView
      role="navigation"
      aria-label={`Rooms of ${props.organizationName}`}
      {...explains('rooms')}
      style={classes('wica-side')}
    >
      <WebText role="heading" aria-level={2} style={classes('wica-side-head')}>
        {props.organizationName}
      </WebText>
      <WebView style={classes('wica-side-lists')}>
        {isLoading ? (
          <Skeleton lines={4} label="Loading your Wicamarades" />
        ) : (
          <WebView role="list" aria-label="Wicamarades">
            {rows(here, 0)}
          </WebView>
        )}
        {questions.length === 0 ? null : (
          <>
            <WebText style={classes('wica-side-label')}>Quick questions</WebText>
            <WebView role="list" aria-label="Quick questions">
              {questions.map((c: ConversationRow) => (
                <WebView key={c.id} role="listitem">
                  <RoomRow
                    to={{ page: 'conversation', conversationId: c.id }}
                    current={c.id === current}
                    explain="quick-question"
                  >
                    <Icon name="chat-circle-dots" size={20} />
                    <WebView style={classes('wica-row-text')}>
                      <WebText style={classes('wica-row-title')}>{c.title || 'Untitled'}</WebText>
                    </WebView>
                  </RoomRow>
                </WebView>
              ))}
            </WebView>
          </>
        )}
        <WebView style={classes('wica-side-end')}>
          <Pressable
            role="button"
            {...explains('new-wicamarade')}
            style={classes('wica-row wica-row-quiet wic-focus')}
            onPress={() => setCreating(true)}
          >
            <Icon name="plus" size={20} />
            <WebText style={classes('wica-row-title')}>New Wicamarade</WebText>
          </Pressable>
          <RoomRow
            to={{ page: 'conversation', conversationId: null }}
            current={props.route.page === 'conversation' && props.route.conversationId === null}
            quiet
            explain="quick-question"
          >
            <Icon name="chat-circle-dots" size={20} />
            <WebText style={classes('wica-row-title')}>Quick question</WebText>
          </RoomRow>
        </WebView>
      </WebView>
      <NewAgent
        key={props.organizationId ?? ''}
        open={creating}
        organizationId={props.organizationId}
        onClose={() => setCreating(false)}
        onCreated={(agentId) => {
          setCreating(false)
          navigate({ page: 'agent', agentId })
        }}
      />
    </WebView>
  )
}
