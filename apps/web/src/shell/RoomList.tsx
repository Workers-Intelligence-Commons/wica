// The sidebar (the wica-interface skill, "Global things on the outermost layer"): only the rooms
// of the organization the person is in. Its Wicamarades first, each with its crab, the dot of its
// presence, what it does now and its unread replies, whoever made it (ADR 0057); then
// its quick questions (ADR 0023); and at the end, quietly, two rows: "New…", which opens the menu of
// what can be made (a Wicamarade, a channel, a Wiconseil, a folder), and a quick question. A tool dropped on a Wicamarade's row goes to it, as on its door. On a phone the
// list is the hall itself, and each row also says the start of the newest reply.

import type { AgentRow, ConversationRow } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import type { ChannelRow as ChannelIndexRow } from '@workers-intelligence-commons/wica-client'
import { useConversations, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { Popover, Skeleton } from '@workers-intelligence-commons/components'
import { Fragment, type ReactNode, useContext, useEffect, useRef, useState } from 'react'
import { Pressable } from 'react-native'
import { plainText } from '@workers-intelligence-commons/wica-client/said'
import { say, useWords } from '../language/i18n.ts'
import { arriveAt } from '../conversation/arrival.ts'
import { basePath, goTo, navigate, PathContext, pathOf, type Route } from '../navigation.ts'
import { Avatar } from '../rooms/Avatar.tsx'
import { useInks } from '../rooms/looks.tsx'
import { PRESENCE_WORDS } from '../rooms/presence.ts'
import { useChannelsForMe } from '../rooms/reads.ts'
import { usePauseActivity } from '../conversation/pause.ts'
import { giftPlace, type Receiver } from '../rooms/Tools.tsx'
import {
  type RoomState,
  unreadIn,
  useRoomState,
  useRoomStates,
  useWaitingChannels,
} from '../rooms/watch.tsx'
import { NewChannel } from '../screens/ChannelRoom.tsx'
import { NewWiconseil } from '../screens/Wiconseil.tsx'
import { FolderWindow } from './FolderWindow.tsx'
import { arrangedList, hiddenWords, type Listed } from './arranged.ts'
import { IconButton } from '../ui/IconButton.tsx'
import { MenuRow, MenuRows } from '../ui/Menu.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { inOrganization } from './organization.tsx'
import { Mates, useMates } from '../people/Face.tsx'
import { answeringWords, matesWords } from '../people/mates.ts'
import { useRooms } from '../people/people.ts'
import { useVisit, VisitorInRow, visitWords } from '../people/Visitor.tsx'
import { type ExplanationKey, explains } from '../explain/explanations.ts'

/** The row under the list that opens the menu of what can be made. */
function NewThings(props: {
  /** Whether the list holds something a folder could take. */
  readonly folder: boolean
  readonly onChannel: () => void
  readonly onWiconseil: () => void
  readonly onFolder: () => void
}) {
  const t = useWords()
  const row = useRef<unknown>(null)
  /** Closes the menu, then opens a window, which gives the focus back to the row as it closes. */
  const from = (close: () => void, open: () => void) => () => {
    close()
    ;(row.current as HTMLElement | null)?.focus()
    open()
  }
  return (
    <Popover
      label={t('shell:new')}
      side="above"
      trigger={(open, toggle) => (
        <Pressable
          ref={row as never}
          role="button"
          aria-expanded={open}
          {...explains('new-things')}
          style={classes('wica-row wica-row-quiet wic-focus')}
          onPress={toggle}
        >
          <Icon name="plus" size={20} />
          <WebText style={classes('wica-row-title')}>{t('shell:new')}</WebText>
        </Pressable>
      )}
    >
      {(close) => (
        <MenuRows>
          <MenuRow
            icon="user-circle"
            label={t('shell:newWicamarade')}
            onPress={() => {
              close()
              navigate({ page: 'new-wicamarade', conversationId: null })
            }}
          />
          <MenuRow
            icon="users"
            label={t('shell:newChannel')}
            onPress={from(close, props.onChannel)}
          />
          <MenuRow
            icon="lightbulb"
            label={t('wiconseil:start')}
            onPress={from(close, props.onWiconseil)}
          />
          {props.folder ? (
            <MenuRow
              icon="list"
              label={t('shell:newFolder')}
              onPress={from(close, props.onFolder)}
            />
          ) : null}
        </MenuRows>
      )}
    </Popover>
  )
}

/** How many quick questions the sidebar lists; the search of the rail finds the others. */
export const QUICK_QUESTIONS_SHOWN = 8

/** A row of the sidebar that changes the page without loading it again. */
export function RoomRow(props: {
  readonly to: Route
  readonly current: boolean
  /** The message of the room it leads to, and the words looked for in it. */
  readonly message?: { readonly at: string; readonly words: readonly string[] }
  /** Called as it is followed, such as to close the window it is in. */
  readonly onFollow?: () => void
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
  const shown = useContext(PathContext)
  const path = `${pathOf(props.to)}${props.message?.at ?? ''}`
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
      href={path}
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
        props.onFollow?.()
        if (props.message === undefined) navigate(props.to)
        else {
          const to = arriveAt(path, props.message.words)
          goTo(to, { replace: to === `${basePath()}${shown}` })
        }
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
  /** The title of the channel where the Wicamarade asks, when it waits only for that. */
  asksIn?: string,
): string {
  if (state?.doing) return state.doing
  if (presence === 'waiting' && asksIn !== undefined) return say('shell:asksIn', { name: asksIn })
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
  const t = useWords()
  const { agent } = props
  const inkOf = useInks()
  const state = useRoomState(agent.id)
  const presence = state?.presence ?? (agent.stopped ? 'stopped' : 'idle')
  // A Wicamarade that waits only for a request it made in a channel is answered there, not in its
  // own room, which says nothing of it.
  const channel = presence === 'waiting' ? state?.asksIn : undefined
  const mates = useMates(agent.id)
  const visitor = useVisit(agent.id)
  const visit = props.preview === true && presence === 'idle' ? visitor : null
  const sub =
    visit === null
      ? rowLine(state, presence, props.preview === true, channel?.title)
      : visitWords(visit)
  // What it does now is read whole; the start of its last reply is only the start.
  const says = props.preview !== true || presence !== 'idle'
  // On a break, its crab does in the list what it does at the shore of its room (ADR 0057).
  const pause = usePauseActivity(agent.id, presence === 'stopped')
  const unread = state?.unread ?? 0
  const words = [
    agent.name,
    matesWords(mates),
    sub,
    unread > 0 ? t('common:unread', { count: unread }) : '',
  ].filter(Boolean)
  return (
    <RoomRow
      to={
        channel === undefined
          ? { page: 'agent', agentId: agent.id }
          : channel.channel === null
            ? { page: 'home' }
            : { page: 'conversation', conversationId: channel.channel }
      }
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
        {...(presence === 'stopped' ? { pause } : {})}
      />
      <WebView style={classes('wica-row-text')}>
        <WebText style={classes('wica-row-title')}>{agent.name}</WebText>
        <WebView style={classes('wica-row-who')}>
          <Mates mates={mates} />
          {sub ? (
            <WebText style={classes(`wica-row-line${says ? ' wica-row-whole' : ''}`)}>
              {sub}
            </WebText>
          ) : null}
        </WebView>
      </WebView>
      {visit === null ? null : <VisitorInRow visit={visit} />}
      {unread > 0 ? (
        <WebText style={classes('wica-unread')} aria-hidden>
          {unread}
        </WebText>
      ) : null}
    </RoomRow>
  )
}

/**
 * A channel's row: who is in it is in its room; the row says when they wait for the person, and
 * counts the replies they have not read there.
 */
export function ChannelRow(props: {
  readonly channel: ChannelIndexRow
  readonly current: boolean
}) {
  const t = useWords()
  const { channel } = props
  const mates = useMates(channel.id, channel.members)
  const sub = useWaitingChannels().has(channel.id) ? PRESENCE_WORDS.waiting : answeringWords(mates)
  const unread = unreadIn(useRoomStates(), channel.id)
  return (
    <RoomRow
      to={{ page: 'conversation', conversationId: channel.id }}
      current={props.current}
      label={[
        channel.title,
        matesWords(mates),
        sub,
        unread > 0 ? t('common:unread', { count: unread }) : '',
      ]
        .filter(Boolean)
        .join(', ')}
    >
      <Icon name={channel.wiconseil === undefined ? 'users' : 'lightbulb'} size={20} />
      <WebView style={classes('wica-row-text')}>
        <WebText style={classes('wica-row-title')}>{channel.title || t('common:untitled')}</WebText>
        <WebView style={classes('wica-row-who')}>
          <Mates mates={mates} />
          {sub ? <WebText style={classes('wica-row-line wica-row-whole')}>{sub}</WebText> : null}
        </WebView>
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
  const t = useWords()
  const hall = props.look === 'hall'
  const mayStart = props.mayStart !== false
  const { agents, isLoading } = useRooms()
  const { conversations } = useConversations()
  const current =
    props.route.page === 'agent'
      ? props.route.agentId
      : props.route.page === 'conversation'
        ? props.route.conversationId
        : null
  const channels = useChannelsForMe()
  const states = useRoomStates()
  const channelsWaiting = useWaitingChannels()
  const [showHidden, setShowHidden] = useState(false)
  const [startingChannel, setStartingChannel] = useState(false)
  const [startingWiconseil, setStartingWiconseil] = useState(false)
  /** The folder whose window is open, `null` for a new one; `undefined` while it is closed. */
  const [folderOpen, setFolderOpen] = useState<string | null | undefined>(undefined)
  const client = useWicaClient()
  const questions = conversations
    .filter((c) => inOrganization(c, props.organizationId) && c.hidden !== true)
    .slice(0, QUICK_QUESTIONS_SHOWN)
  const listed = arrangedList(
    [
      ...agents.map((row) => ({ kind: 'agent' as const, row })),
      ...channels.map((row) => ({ kind: 'channel' as const, row })),
    ].filter(({ row }) => inOrganization(row, props.organizationId)),
    (id) => states.get(id)?.presence === 'waiting' || channelsWaiting.has(id),
  )

  const rows = (list: readonly Listed[]): React.ReactNode[] =>
    list.map((entry) => (
      <WebView key={entry.row.id} role="listitem" style={classes('wica-row-wrap')}>
        {entry.kind === 'agent' ? (
          <WicamaradeRow
            agent={entry.row}
            current={entry.row.id === current}
            depth={0}
            preview={hall}
          />
        ) : (
          <ChannelRow channel={entry.row} current={entry.row.id === current} />
        )}
      </WebView>
    ))
  /** Hides every room of a folder, which the person sees again from the count of hidden ones. */
  const hideFolder = (list: readonly Listed[]) =>
    Promise.all(list.map(({ row }) => client.arrange(row.id, { hidden: true })))

  // The room the person is in is whole in the list, however long the list is.
  const lists = useRef<HTMLElement | null>(null)
  useEffect(() => {
    lists.current
      ?.querySelector('[aria-current="page"]')
      ?.closest('[role="listitem"]')
      ?.scrollIntoView?.({ block: 'nearest' })
  }, [current, isLoading])
  // On a phone the bar stands beside the list and not in it: what sticks to the bottom of the
  // screen stays inside its parent, and a tall request over the list would push both off the screen.
  const adding = mayStart ? (
    <WebView style={classes('wica-side-end')}>
      <NewThings
        folder={listed.favorites.length + listed.folders.length + listed.rest.length > 0}
        onChannel={() => setStartingChannel(true)}
        onWiconseil={() => setStartingWiconseil(true)}
        onFolder={() => setFolderOpen(null)}
      />
      <RoomRow
        to={{ page: 'conversation', conversationId: null }}
        current={props.route.page === 'conversation' && props.route.conversationId === null}
        quiet
        explain="quick-question"
      >
        <Icon name="chat-circle-dots" size={20} />
        <WebText style={classes('wica-row-title')}>{t('shell:quickQuestion')}</WebText>
      </RoomRow>
    </WebView>
  ) : null
  return (
    <>
      <WebView
        role="navigation"
        aria-label={t('shell:roomsOf', { name: props.organizationName })}
        {...explains('rooms')}
        style={classes(hall ? 'wica-side wica-side-hall' : 'wica-side')}
      >
        <WebView style={classes('wica-side-top')}>
          <WebText role="heading" aria-level={2} style={classes('wica-side-head')}>
            {hall
              ? props.organizationId === null
                ? t('shell:yourWicamarades')
                : t('shell:wicamaradesOf', { name: props.organizationName })
              : props.organizationName}
          </WebText>
          {props.tools}
        </WebView>
        {props.under}
        <WebView ref={lists as never} style={classes('wica-side-lists')}>
          {isLoading ? (
            <Skeleton lines={4} label={t('shell:loadingWicamarades')} />
          ) : (
            <>
              {listed.favorites.length === 0 ? null : (
                <>
                  <WebText style={classes('wica-side-label')}>{t('shell:favorites')}</WebText>
                  <WebView role="list" aria-label={t('shell:favorites')}>
                    {rows(listed.favorites)}
                  </WebView>
                </>
              )}
              {listed.folders.map(([folder, list]) => (
                <Fragment key={folder}>
                  <WebView style={classes('wica-side-folder')}>
                    <WebText style={classes('wica-side-label')}>{folder}</WebText>
                    <IconButton
                      icon="pencil-simple"
                      size={16}
                      tip="left"
                      label={t('shell:changeFolder', { name: folder })}
                      onPress={() => setFolderOpen(folder)}
                    />
                    <IconButton
                      icon="eye-slash"
                      size={16}
                      tip="left"
                      label={t('shell:hideFolder', { name: folder })}
                      onPress={() => void hideFolder(list)}
                    />
                  </WebView>
                  <WebView role="list" aria-label={folder}>
                    {rows(list)}
                  </WebView>
                </Fragment>
              ))}
              {listed.favorites.length + listed.folders.length === 0 ||
              listed.rest.length === 0 ? null : (
                <WebText style={classes('wica-side-label')}>{t('shell:others')}</WebText>
              )}
              <WebView role="list" aria-label={t('shell:wicamarades')}>
                {rows(listed.rest)}
              </WebView>
              {listed.hidden.length === 0 ? null : (
                <>
                  <Pressable
                    role="button"
                    aria-expanded={showHidden}
                    style={classes('wica-row wica-row-quiet wic-focus')}
                    onPress={() => setShowHidden(!showHidden)}
                  >
                    <Icon name={showHidden ? 'eye' : 'eye-slash'} size={20} />
                    <WebText style={classes('wica-row-title')}>
                      {hiddenWords(listed.hidden.length, listed.hiddenWaiting)}
                    </WebText>
                  </Pressable>
                  {showHidden ? (
                    <WebView role="list" aria-label={t('shell:hidden')}>
                      {rows(listed.hidden)}
                    </WebView>
                  ) : null}
                </>
              )}
            </>
          )}
          {questions.length === 0 ? null : (
            <>
              <WebText style={classes('wica-side-label')}>{t('shell:quickQuestions')}</WebText>
              <WebView role="list" aria-label={t('shell:quickQuestions')}>
                {questions.map((c: ConversationRow) => (
                  <WebView key={c.id} role="listitem">
                    <RoomRow
                      to={{ page: 'conversation', conversationId: c.id }}
                      current={c.id === current}
                      explain="quick-question"
                    >
                      <Icon name="chat-circle-dots" size={20} />
                      <WebView style={classes('wica-row-text')}>
                        <WebText style={classes('wica-row-title')}>
                          {c.title || t('common:untitled')}
                        </WebText>
                      </WebView>
                    </RoomRow>
                  </WebView>
                ))}
              </WebView>
            </>
          )}
        </WebView>
        {hall ? null : adding}
      </WebView>
      {hall ? adding : null}
      <NewChannel
        key={`channel-${props.organizationId ?? ''}`}
        open={startingChannel}
        organizationId={props.organizationId}
        onClose={() => setStartingChannel(false)}
      />
      <NewWiconseil
        key={`wiconseil-${props.organizationId ?? ''}`}
        open={startingWiconseil}
        organizationId={props.organizationId}
        onClose={() => setStartingWiconseil(false)}
      />
      {folderOpen === undefined ? null : (
        <FolderWindow
          folder={folderOpen}
          organizationId={props.organizationId}
          onClose={() => setFolderOpen(undefined)}
        />
      )}
    </>
  )
}
