// The sidebar (the wica-interface skill, "Global things on the outermost layer"): only the rooms
// of the organization the person is in. Its Wicamarades first, each with its crab, the dot of its
// presence, what it does now and its unread replies, its Wichilds folded under it (ADR 0014); then
// its quick questions (ADR 0023); and at the end, quietly, the ways to a new Wicamarade and to a
// quick question. A tool dropped on a Wicamarade's row goes to it, as on its door. On a phone the
// list is the hall itself, and each row also says the start of the newest reply.

import type { AgentRow, ConversationRow } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import { useAgents, useConversations } from '@workers-intelligence-commons/wica-react'
import { Skeleton } from '@workers-intelligence-commons/components'
import { type ReactNode, useEffect, useRef, useState } from 'react'
import { Pressable } from 'react-native'
import { plainText } from '../markdown/plain.ts'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { Avatar, inkOf } from '../rooms/Avatar.tsx'
import { PRESENCE_WORDS } from '../rooms/presence.ts'
import { giftPlace, type Receiver } from '../rooms/Tools.tsx'
import { type RoomState, useRoomState } from '../rooms/watch.tsx'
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
  /** The Wicamarade a tool dropped on the row goes to. */
  readonly receiver?: Receiver
  /** The ink of the row's Wicamarade, which the hall of a phone shows on the row's edge. */
  readonly ink?: 'red' | 'ochre'
}) {
  const look = [
    'wica-row',
    'wic-focus',
    props.ink ? `wica-row-${props.ink}` : '',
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
      {...((props.explain ?? props.receiver)
        ? {
            dataSet: {
              ...(props.explain ? { explain: props.explain } : {}),
              ...(props.receiver ? giftPlace(props.receiver).dataSet : {}),
            },
          }
        : {})}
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

/**
 * The line under a Wicamarade's name: what it does now, else whether it waits or is stopped; with
 * `preview`, else the start of its newest reply.
 */
export function rowLine(
  state: RoomState | undefined,
  presence: RoomState['presence'],
  preview: boolean,
): string {
  if (state?.doing) return state.doing
  if (presence === 'waiting' || presence === 'stopped') return PRESENCE_WORDS[presence]
  return preview && state?.lastReply ? plainText(state.lastReply.text) : ''
}

/** A Wicamarade's row: its crab and presence, its name, what it does now, its unread replies. */
export function WicamaradeRow(props: {
  readonly agent: Pick<AgentRow, 'id' | 'name' | 'stopped'>
  readonly current: boolean
  readonly depth: number
  /** Whether the row says the start of the newest reply when nothing else happens. */
  readonly preview?: boolean
}) {
  const { agent } = props
  const state = useRoomState(agent.id)
  const presence = state?.presence ?? (agent.stopped ? 'stopped' : 'idle')
  const sub = rowLine(state, presence, props.preview === true)
  const unread = state?.unread ?? 0
  const words = [agent.name, sub, unread > 0 ? `${unread} unread` : ''].filter(Boolean)
  return (
    <RoomRow
      to={{ page: 'agent', agentId: agent.id }}
      current={props.current}
      depth={props.depth}
      label={words.join(', ')}
      explain="wicamarade"
      receiver={{ id: agent.id, name: agent.name }}
      ink={inkOf(agent.id)}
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
  /** Whether the person may start something for this organization; a viewer only reads. */
  readonly mayStart?: boolean
  /** `hall`: the list is the hall of a phone, with the start of each newest reply. */
  readonly look?: 'side' | 'hall'
  /** Beside the list's heading, such as the button of the tray of tools. */
  readonly tools?: ReactNode
  /** Under the list's heading, such as the tray of tools. */
  readonly under?: ReactNode
}) {
  const hall = props.look === 'hall'
  const mayStart = props.mayStart !== false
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
          <WicamaradeRow
            agent={agent}
            current={agent.id === current}
            depth={depth}
            preview={hall}
          />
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

  // The room the person is in is whole in the list, however long the list is.
  const lists = useRef<HTMLElement | null>(null)
  useEffect(() => {
    lists.current
      ?.querySelector('[aria-current="page"]')
      ?.closest('[role="listitem"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [current, isLoading])
  return (
    <WebView
      role="navigation"
      aria-label={`Rooms of ${props.organizationName}`}
      {...explains('rooms')}
      style={classes(hall ? 'wica-side wica-side-hall' : 'wica-side')}
    >
      <WebView style={classes('wica-side-top')}>
        <WebText role="heading" aria-level={2} style={classes('wica-side-head')}>
          {hall
            ? props.organizationId === null
              ? 'Your Wicamarades'
              : `Wicamarades of ${props.organizationName}`
            : props.organizationName}
        </WebText>
        {props.tools}
      </WebView>
      {props.under}
      <WebView ref={lists as never} style={classes('wica-side-lists')}>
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
      </WebView>
      {mayStart ? (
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
      ) : null}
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
