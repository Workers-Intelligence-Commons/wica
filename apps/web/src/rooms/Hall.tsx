// The hall, Home (the wica-interface skill, "Wica is rooms you move through"): where the person
// arrives. Its one focal point is what waits for them, first a request of a Wicamarade, answered
// right here, then the newest reply they did not read, and when nothing waits, the composer of a
// quick question. Under it, one door per Wicamarade of the organization, each in its crab's ink,
// and a door for a new one; then the quick questions; and the month's cost, small. The tray of the
// person's tools opens beside the doors: a tool dropped on a door goes to its Wicamarade. On a
// phone the hall is the list of rooms, like a messaging app's list of conversations, under what
// waits.

import type {
  AgentRow,
  ChannelRow,
  ConnectorView,
  RequestView,
} from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import {
  useAction,
  useAgents,
  useConnection,
  useConversations,
  useModels,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { Pressable } from 'react-native'
import { useEffect, useState } from 'react'
import { MessageComposer, useChoice } from '../composer/MessageComposer.tsx'
import { NEW_DRAFT } from '../conversation/kept.ts'
import { FailureSheet } from '../conversation/FailureSheet.tsx'
import { failureWords } from '../conversation/failure-words.ts'
import { programAsks, ProgramSheet, RequestSheet } from '../conversation/RequestSheet.tsx'
import { HeldSheet } from '../screens/Held.tsx'
import { Link, LinkButton } from '../Link.tsx'
import { plainText } from '../markdown/plain.ts'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { RoomList } from '../shell/RoomList.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { ToastSlot, useNotice } from '../notices.tsx'
import { describe } from '../failures.ts'
import { useStartConversation } from '../screens/ConversationScreen.tsx'
import { NewAgent } from '../screens/NewAgent.tsx'
import { inOrganization, useOrganizationPlace } from '../shell/organization.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { CostMeter, useMonthCost } from './Cost.tsx'
import { HouseCrab } from './HouseCrab.tsx'
import { inkOf, LiveCrab } from './Avatar.tsx'
import { PRESENCE_WORDS } from './presence.ts'
import { useChannelsForMe } from './reads.ts'
import { giftPlace, HallTray } from './Tools.tsx'
import { usable } from './gift.ts'
import type { Request } from '../conversation/view.ts'
import { type RoomState, useProgramRequests, useRoomStates } from './watch.tsx'
import { explains } from '../explain/explanations.ts'

/** How many quick questions the hall lists; the search finds the others. */
const QUESTIONS_SHOWN = 6

/** What the house crab holds up in a hall with no Wicamarade yet. */
export const EMPTY_HALL = 'No Wicamarade here yet.'

/** How many of the other things that wait the hall lists before the person asks for all. */
const OTHERS_SHOWN = 4

/** How much of an unread reply the hall shows. */
const EXCERPT = 280

/** Something that waits for the person, in the order the hall shows it. */
export type Waiting =
  /** A Wicamarade stopped on a failure, such as a key its provider refused, until it resumes. */
  | { readonly kind: 'failure'; readonly agent: AgentRow; readonly failure: string }
  | {
      readonly kind: 'request'
      readonly agent: AgentRow
      readonly request: Request
      /** Set when the Wicamarade asks in its seat of a channel, not in its own room. */
      readonly seat?: { readonly conversationId: string; readonly channel: ChannelRow }
    }
  | {
      readonly kind: 'result'
      readonly agent: AgentRow
      readonly unread: number
      readonly text: string
    }

/** The Wicamarades of a channel answered each other as often as Wica lets them without the person. */
export type Held = { readonly kind: 'held'; readonly channel: ChannelRow }

/** What waits, those that wait as a whole channel too. */
export type Waits = Waiting | Held

/**
 * Who asks, as the sheet and the line of the hall say it: where it asks too when that is a channel,
 * since its own room holds no request.
 */
export const asksWords = (waiting: Extract<Waiting, { kind: 'request' }>) =>
  waiting.seat === undefined
    ? `${waiting.agent.name} asks you`
    : `${waiting.agent.name} asks you in ${waiting.seat.channel.title || 'Untitled'}`

/** The Wicamarade a thing that waits is about; `undefined` for a channel that waits as a whole. */
export const agentOf = (waiting: Waits): AgentRow | undefined =>
  waiting.kind === 'held' ? undefined : waiting.agent

/** Where the person goes to answer what waits: the room of its Wicamarade, or its channel. */
export const roomOf = (waiting: Waits): Route =>
  waiting.kind === 'held'
    ? { page: 'conversation', conversationId: waiting.channel.id }
    : waiting.kind === 'request' && waiting.seat !== undefined
      ? { page: 'conversation', conversationId: waiting.seat.channel.id }
      : { page: 'agent', agentId: waiting.agent.id }

/**
 * What waits for the person: every Wicamarade stopped on a failure first, since nothing goes on
 * there until they act, then every request, those asked in a channel too, then every room with
 * replies unread.
 */
export function waitingOf(
  agents: readonly AgentRow[],
  states: ReadonlyMap<string, RoomState>,
  channels: readonly ChannelRow[] = [],
): Waiting[] {
  const failures: Waiting[] = []
  const requests: Waiting[] = []
  const results: Waiting[] = []
  for (const agent of agents) {
    const state = states.get(agent.id)
    if (state === undefined) continue
    if (state.failure !== null) failures.push({ kind: 'failure', agent, failure: state.failure })
    for (const request of state.requests) requests.push({ kind: 'request', agent, request })
    if (state.unread > 0 && state.lastReply)
      results.push({ kind: 'result', agent, unread: state.unread, text: state.lastReply.text })
  }
  for (const [conversationId, state] of states) {
    const agent = agents.find((a) => a.id === state.seat?.agent)
    const channel = channels.find((c) => c.id === state.seat?.channel)
    if (agent === undefined || channel === undefined) continue
    for (const request of state.requests)
      requests.push({ kind: 'request', agent, request, seat: { conversationId, channel } })
  }
  return [...failures, ...requests, ...results]
}

/**
 * What waits, with every channel whose Wicamarades wait to go on placed after the requests and
 * before the replies not read yet.
 */
export function withHeld(waiting: readonly Waiting[], channels: readonly ChannelRow[]): Waits[] {
  const held: Held[] = channels.filter((c) => c.held).map((channel) => ({ kind: 'held', channel }))
  const results = waiting.findIndex((w) => w.kind === 'result')
  return results === -1
    ? [...waiting, ...held]
    : [...waiting.slice(0, results), ...held, ...waiting.slice(results)]
}

/** What the hall lists under its focal point as waiting too: requests and failures, not replies. */
export const alsoWaiting = <W extends Waits>(rest: readonly W[]): W[] =>
  rest.filter((w) => w.kind !== 'result')

/** The doors of the row: every Wicamarade but the one the hall already shows above with its big door. */
export const doorsOf = (agents: readonly AgentRow[], above: readonly Waits[]) =>
  agents.filter((a) => !above.some((w) => agentOf(w)?.id === a.id))

/** The beginning of a reply in plain words, cut between two of them. */
const excerpt = (markdown: string) => {
  const words = plainText(markdown)
  return words.length <= EXCERPT ? words : `${words.slice(0, EXCERPT).replace(/\s+\S*$/u, '')}…`
}

/** Whether the hall offers to give a tool: only once the person has one that works. */
export const offersTools = (connectors: readonly ConnectorView[]) => connectors.some(usable)

/** The button that opens the tray of tools in the hall, and closes it. */
function ToolsButton(props: { readonly open: boolean; readonly onPress: () => void }) {
  return (
    <IconButton
      icon={props.open ? 'x' : 'plug'}
      word={props.open ? 'Close' : 'Give a tool'}
      explain="give-tool"
      tip="left"
      label={props.open ? 'Close your tools' : 'Give a tool to a Wicamarade'}
      expanded={props.open}
      onPress={props.onPress}
    />
  )
}

export function Hall(props: {
  readonly route: Route
  readonly organizationId: string | null
  readonly organizationName: string
  /** Whether the person may start something for this organization; a viewer only reads. */
  readonly mayStart?: boolean
}) {
  const mayStart = props.mayStart !== false
  const phone = useLayout() === 'phone'
  const [tools, setTools] = useState(false)
  const { agents, isLoading } = useAgents()
  const { conversations } = useConversations()
  const states = useRoomStates()
  const channels = useChannelsForMe()
  const connection = useConnection()
  const cost = useMonthCost(props.organizationId)
  const [creating, setCreating] = useState(false)
  const [everyOther, setEveryOther] = useState(false)
  const all = agents
  // What waits comes from every organization: it needs the person wherever it is.
  const waiting = withHeld(waitingOf(all, states, channels), channels)
  const [focal, ...rest] = waiting
  // A reply not read yet leads the hall when nothing else does, but it does not wait for the
  // person: its door counts it.
  const others = alsoWaiting(rest)
  // A program the person connected has no door: its request leads when no Wicamarade's does.
  const programs = useProgramRequests()
  const leads = focal === undefined || focal.kind === 'result' ? programs.waiting[0] : undefined
  const otherPrograms = programs.waiting.filter((request) => request !== leads)
  const first =
    leads !== undefined ? (
      <WebView style={classes('wica-focal')}>
        <ProgramSheet
          key={`${leads.caller}:${leads.callId}`}
          request={leads}
          onAnswered={programs.reload}
        />
      </WebView>
    ) : focal === undefined ? null : (
      <FocalWaiting waiting={focal} state={states.get(agentOf(focal)?.id ?? '')} />
    )
  /** The Wicamarade shown above the doors, which then has none of its own below. */
  const shownAbove = leads === undefined ? focal : undefined
  const here = agents.filter((a) => inOrganization(a, props.organizationId))
  const questions = conversations
    .filter((c) => inOrganization(c, props.organizationId))
    .slice(0, QUESTIONS_SHOWN)
  // A tool can only be given once the person has one: the offer waits until there is something
  // to drag, rather than opening a strip that only says to go and find a tool.
  const connectors = useResource((client) => client.connectors())
  const canGive = connectors.state === 'ready' ? offersTools(connectors.value.connectors) : false
  const toolsButton = canGive ? <ToolsButton open={tools} onPress={() => setTools(!tools)} /> : null
  const tray = tools && canGive ? <HallTray receivers={here} /> : null
  const othersWaiting =
    others.length + otherPrograms.length === 0 ? null : (
      <WebView style={classes('wica-hall-others')}>
        <WebText style={classes('wica-side-label')}>Also waiting for you</WebText>
        {(everyOther ? others : others.slice(0, OTHERS_SHOWN)).map((w) => (
          <OtherWaiting
            key={
              w.kind === 'request'
                ? `${w.seat?.conversationId ?? ''}${w.request.key}`
                : w.kind === 'held'
                  ? `held:${w.channel.id}`
                  : `${w.kind}:${w.agent.id}`
            }
            waiting={w}
          />
        ))}
        {otherPrograms.map((request) => (
          <OtherProgram
            key={`${request.caller}:${request.callId}`}
            request={request}
            onAnswered={programs.reload}
          />
        ))}
        {others.length > OTHERS_SHOWN && !everyOther ? (
          <WebView style={classes('wica-hall-more')}>
            <Button variant="quiet" onClick={() => setEveryOther(true)} label="Show them all" />
          </WebView>
        ) : null}
      </WebView>
    )
  const making = (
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
  )
  if (phone)
    return (
      <WebView {...explains('hall')} style={classes('wica-hall-frame')}>
        <WebText role="heading" aria-level={1} style={classes('wica-hidden')}>
          Home
        </WebText>
        <WebView style={classes('wica-hall-slot')}>
          <ToastSlot />
        </WebView>
        <WebView style={classes('wica-hall wica-hall-phone')}>
          {first}
          {othersWaiting}
          {mayStart ? null : <OnlyReads organizationName={props.organizationName} />}
          {here.length === 0 && !isLoading && mayStart ? (
            <WebView style={classes('wica-hall-first')}>
              <HouseCrab look="wica-hall-crab">{EMPTY_HALL}</HouseCrab>
              <Button
                variant="primary"
                onClick={() => setCreating(true)}
                label="Make your first Wicamarade"
              />
            </WebView>
          ) : null}
          <RoomList
            route={props.route}
            organizationId={props.organizationId}
            organizationName={props.organizationName}
            mayStart={mayStart}
            look="hall"
            tools={toolsButton}
            under={tray}
          />
        </WebView>
        {making}
      </WebView>
    )
  return (
    <WebView {...explains('hall')} style={classes('wica-hall-frame')}>
      <WebView style={classes('wica-hall-head')}>
        <WebText role="heading" aria-level={1} style={classes('wica-hall-title')}>
          Home
        </WebText>
        <WebView style={classes('wica-hall-slot')}>
          <ToastSlot />
        </WebView>
        {cost === null ? null : <CostMeter cost={cost} look="hall" side="below-end" />}
      </WebView>
      <WebView style={classes('wica-hall')}>
        {mayStart ? null : <OnlyReads organizationName={props.organizationName} />}
        {first ??
          (mayStart ? (
            <QuickQuestion
              organizationId={props.organizationId}
              calm={calmWords(!isLoading && all.every((a) => states.has(a.id)), connection)}
            />
          ) : null)}
        {othersWaiting}
        <WebView style={classes('wica-hall-doors-head')}>
          <WebText role="heading" aria-level={2} style={classes('wica-side-label')}>
            Your Wicamarades
          </WebText>
          {toolsButton}
        </WebView>
        {tray}
        <WebView role="list" style={classes('wica-doors')}>
          {/* An empty hall: the house crab stands where the doors would be. */}
          {here.length === 0 && !isLoading ? (
            <WebView role="listitem" style={classes('wica-hall-empty')}>
              <HouseCrab look="wica-hall-crab">{EMPTY_HALL}</HouseCrab>
            </WebView>
          ) : null}
          {/* A hall too narrow for the waiting door beside its request shows that door here. */}
          {shownAbove !== undefined &&
          agentOf(shownAbove) !== undefined &&
          here.some((a) => a.id === agentOf(shownAbove)?.id) ? (
            <Door agent={agentOf(shownAbove)!} state={states.get(agentOf(shownAbove)!.id)} twin />
          ) : null}
          {/* Every other Wicamarade keeps its door, those that wait too: their line only adds the request. */}
          {doorsOf(here, shownAbove === undefined ? [] : [shownAbove]).map((agent) => (
            <Door key={agent.id} agent={agent} state={states.get(agent.id)} />
          ))}
          {mayStart ? (
            <WebView role="listitem">
              <Pressable
                role="button"
                {...explains('new-wicamarade')}
                onPress={() => setCreating(true)}
                style={classes('wica-door wica-door-new wic-focus')}
              >
                <Icon name="plus" size={24} />
                <WebText style={classes('wica-door-doing')}>New Wicamarade</WebText>
              </Pressable>
            </WebView>
          ) : null}
        </WebView>
        {questions.length === 0 ? null : (
          <>
            <WebText role="heading" aria-level={2} style={classes('wica-side-label')}>
              Quick questions
            </WebText>
            <WebView role="list" style={classes('wica-hall-questions')}>
              {questions.map((c) => (
                <WebView key={c.id} role="listitem">
                  <Link
                    to={{ page: 'conversation', conversationId: c.id }}
                    classNames="wica-row wic-focus"
                  >
                    <Icon name="chat-circle-dots" size={20} />
                    <WebText style={classes('wica-row-title')}>{c.title || 'Untitled'}</WebText>
                  </Link>
                </WebView>
              ))}
            </WebView>
          </>
        )}
      </WebView>
      {making}
    </WebView>
  )
}

/** A Wicamarade's door: its crab in its ink, its name on a plate, what it does, its unread replies. */
function Door(props: {
  readonly agent: AgentRow
  readonly state: RoomState | undefined
  /** The waiting door again, shown only where the hall hides it beside its request. */
  readonly twin?: boolean
}) {
  const { agent, state } = props
  const presence = state?.presence ?? (agent.stopped ? 'stopped' : 'idle')
  const unread = state?.unread ?? 0
  const doing = state?.doing ?? doorWords(presence, unread, state?.lastReply?.text ?? null)
  const to: Route = { page: 'agent', agentId: agent.id }
  return (
    <WebView role="listitem" style={classes(props.twin ? 'wica-door-twin' : '')}>
      <WebText
        role="link"
        href={pathOf(to)}
        aria-label={[agent.name, doing, unread > 0 ? `${unread} unread` : '']
          .filter(Boolean)
          .join(', ')}
        {...{ dataSet: { explain: 'wicamarade', ...giftPlace(agent).dataSet } }}
        style={classes(`wica-door wica-door-${inkOf(agent.id)} wic-focus`)}
        onPress={(event) => {
          const click = event as unknown as {
            metaKey?: boolean
            ctrlKey?: boolean
            preventDefault(): void
          }
          if (click.metaKey || click.ctrlKey) return
          click.preventDefault()
          navigate(to)
        }}
      >
        <WebText style={classes('wica-door-plate')} aria-hidden>
          {agent.name}
        </WebText>
        {unread > 0 ? (
          <WebText style={classes('wica-unread wica-door-unread')} aria-hidden>
            {unread}
          </WebText>
        ) : null}
        <WebView style={classes('wica-door-crab')}>
          <LiveCrab id={agent.id} size={56} />
        </WebView>
        <WebText style={classes('wica-door-doing')} aria-hidden>
          {doing}
        </WebText>
      </WebText>
    </WebView>
  )
}

/** What a door says its Wicamarade does, in the words of the sidebar's rows. */
export function doorWords(
  presence: RoomState['presence'],
  unread: number,
  lastReply: string | null = null,
): string {
  if (presence !== 'idle') return PRESENCE_WORDS[presence]
  // Two lines fit under the crab; the rest of the reply is in the room.
  if (lastReply !== null && lastReply.trim() !== '') return plainText(lastReply).slice(0, 120)
  return unread > 0 ? 'Answered' : 'Nothing said yet'
}

/**
 * What a hall where nothing waits says: that nothing does, once every room was read. Before that,
 * or while Wica is out of reach, it says only what it knows.
 */
export function calmWords(known: boolean, connection: 'ok' | 'lost'): string {
  if (connection === 'lost')
    return known ? 'Nothing waited for you when Wica last answered.' : 'Wica cannot say what waits.'
  return known ? 'Nothing waits for you.' : 'Looking at what waits for you…'
}

/** The first thing that waits: the Wicamarade's door, big, with its request or its reply beside it. */
function FocalWaiting(props: { readonly waiting: Waits; readonly state: RoomState | undefined }) {
  const { waiting } = props
  if (waiting.kind === 'held')
    return (
      <WebView style={classes('wica-focal-door')}>
        <WebView style={classes('wica-focal')}>
          <HeldSheet id={waiting.channel.id} members={waiting.channel.members} />
          <LinkButton
            look="quiet"
            to={roomOf(waiting)}
            label={`Go into ${waiting.channel.title}`}
          />
        </WebView>
      </WebView>
    )
  const { agent } = waiting
  // The crab moves only to say something true: here, that its Wicamarade works.
  return (
    <WebView style={classes('wica-focal-door')} {...giftPlace(agent)}>
      <Link
        to={roomOf(waiting)}
        classNames={`wica-door wica-door-big wica-door-${inkOf(agent.id)} wic-focus`}
        label={
          waiting.kind === 'request' && waiting.seat !== undefined
            ? `Go into ${waiting.seat.channel.title}`
            : `Go into the room of ${agent.name}`
        }
      >
        <WebText style={classes('wica-door-plate')} aria-hidden>
          {agent.name}
        </WebText>
        <WebView style={classes('wica-door-crab')}>
          <LiveCrab id={agent.id} size={96} />
        </WebView>
        <WebText style={classes('wica-door-doing')} aria-hidden>
          {waiting.kind === 'result' ? doorWords('idle', 1) : PRESENCE_WORDS.waiting}
        </WebText>
      </Link>
      <WebView
        style={classes('wica-focal')}
        {...(waiting.kind === 'request' ? explains('request') : {})}
      >
        {waiting.kind === 'request' ? (
          <RequestSheet
            conversationId={waiting.seat?.conversationId ?? agent.id}
            from={asksWords(waiting)}
            request={waiting.request}
          />
        ) : waiting.kind === 'failure' ? (
          <StoppedAgent agent={agent} failure={waiting.failure} />
        ) : (
          <ResultSheet agent={agent} text={waiting.text} unread={waiting.unread} />
        )}
      </WebView>
    </WebView>
  )
}

/**
 * A Wicamarade stopped on a failure: what happened in daily words, and the one action that fixes
 * it, such as fixing a refused key in Settings, which resuming alone cannot.
 */
function StoppedAgent(props: { readonly agent: AgentRow; readonly failure: string }) {
  const client = useWicaClient()
  const resume = useAction(client.resume)
  const notice = useNotice()
  const models = useModels(props.agent.organizationId ?? undefined)
  useEffect(() => {
    if (resume.failure) notice({ text: describe(resume.failure), warn: true })
  }, [resume.failure, notice])
  const { agent } = props
  return (
    <FailureSheet
      who={agent.name}
      failure={props.failure}
      models={models.state === 'ready' ? models.value : null}
      model={agent.model}
      organizationId={agent.organizationId}
      busy={resume.pending > 0}
      onResume={() => void resume.run(agent.id)}
    >
      <LinkButton look="quiet" to={{ page: 'agent', agentId: agent.id }} label="Go into its room" />
    </FailureSheet>
  )
}

/** A reply the person did not read, with the way into its room. */
function ResultSheet(props: {
  readonly agent: AgentRow
  readonly text: string
  readonly unread: number
}) {
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>
        {props.unread === 1
          ? `${props.agent.name} answered`
          : `${props.agent.name} answered ${props.unread} times`}
      </WebText>
      <WebText style={classes('wica-result-text')}>{excerpt(props.text)}</WebText>
      <LinkButton look="primary" to={{ page: 'agent', agentId: props.agent.id }} label="Read it" />
    </WebView>
  )
}

const lowerFirst = (words: string) => words.charAt(0).toLowerCase() + words.slice(1)

/** Another thing that waits, folded to one line until the person answers it here. */
function OtherWaiting(props: { readonly waiting: Waits }) {
  const { waiting } = props
  const [open, setOpen] = useState(false)
  if (waiting.kind === 'held')
    return (
      <WebView style={classes('wica-other')}>
        <WebView style={classes('wica-other-line')}>
          <Link to={roomOf(waiting)} classNames="wica-other-link wic-focus">
            <Icon name="users" size={24} />
            <WebText>{`${waiting.channel.title} waits for you`}</WebText>
          </Link>
          <IconButton
            explain="answer-here"
            icon={open ? 'caret-down' : 'caret-right'}
            word={open ? 'Fold' : 'Answer here'}
            label={open ? 'Fold it' : 'Answer here'}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        </WebView>
        {open ? <HeldSheet id={waiting.channel.id} members={waiting.channel.members} /> : null}
      </WebView>
    )
  const way = waiting.kind === 'failure' ? 'Start it again' : 'Answer here'
  const line =
    waiting.kind === 'request'
      ? asksWords(waiting)
      : waiting.kind === 'failure'
        ? `${waiting.agent.name} stopped: ${lowerFirst(failureWords(waiting.failure).text)}`
        : `${waiting.agent.name} answered`
  return (
    <WebView style={classes('wica-other')} {...giftPlace(waiting.agent)}>
      <WebView style={classes('wica-other-line')}>
        <Link to={roomOf(waiting)} classNames="wica-other-link wic-focus">
          <LiveCrab id={waiting.agent.id} size={28} />
          <WebText>{line}</WebText>
        </Link>
        {waiting.kind === 'result' ? null : (
          <IconButton
            explain="answer-here"
            icon={open ? 'caret-down' : 'caret-right'}
            word={open ? 'Fold' : way}
            label={open ? 'Fold it' : way}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        )}
      </WebView>
      {open && waiting.kind === 'request' ? (
        <RequestSheet
          conversationId={waiting.seat?.conversationId ?? waiting.agent.id}
          from={asksWords(waiting)}
          request={waiting.request}
        />
      ) : null}
      {open && waiting.kind === 'failure' ? (
        <StoppedAgent agent={waiting.agent} failure={waiting.failure} />
      ) : null}
    </WebView>
  )
}

/**
 * What a viewer of an organization reads instead of the ways to start something for it, which Wica
 * would refuse: why, who can change it, and the place where they may start something.
 */
function OnlyReads(props: { readonly organizationName: string }) {
  const place = useOrganizationPlace()
  return (
    <WebView style={classes('wica-hall-reads')}>
      <WebText style={classes('wica-hall-calm')}>
        {`Your role in ${props.organizationName} lets you read, not start anything. One of its admins can change that.`}
      </WebText>
      <Button variant="primary" onClick={() => place.set(null)} label="Go to Just me" />
    </WebView>
  )
}

/** A program's request, folded to one line like those of the Wicamarades. */
function OtherProgram(props: { readonly request: RequestView; readonly onAnswered: () => void }) {
  const [open, setOpen] = useState(false)
  return (
    <WebView style={classes('wica-other')}>
      <WebView style={classes('wica-other-line')}>
        <WebView style={classes('wica-other-link')}>
          <Icon name="plug" size={24} />
          <WebText>{programAsks(props.request)}</WebText>
        </WebView>
        <IconButton
          icon={open ? 'caret-down' : 'caret-right'}
          word={open ? 'Fold' : 'Answer here'}
          label={open ? 'Fold it' : 'Answer here'}
          expanded={open}
          onPress={() => setOpen(!open)}
        />
      </WebView>
      {open ? <ProgramSheet request={props.request} onAnswered={props.onAnswered} /> : null}
    </WebView>
  )
}

/** When nothing waits: the composer of a quick question, which opens once it is sent. */
function QuickQuestion(props: { readonly organizationId: string | null; readonly calm: string }) {
  const models = useModels(props.organizationId ?? undefined)
  const value = models.state === 'ready' ? models.value : null
  const choice = useChoice(value, { model: null, reasoning: null })
  const start = useStartConversation(props.organizationId)
  return (
    <WebView style={classes('wica-focal wica-hall-ask')}>
      <WebText style={classes('wica-hall-calm')}>{props.calm}</WebText>
      <MessageComposer
        label="A quick question"
        placeholder="Ask a quick question"
        models={models}
        choice={choice}
        draft={NEW_DRAFT}
        onSend={(text) => start(text, choice)}
      />
    </WebView>
  )
}
