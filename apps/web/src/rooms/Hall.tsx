// The hall, Home (the wica-interface skill, "Wica is rooms you move through"): where the person
// arrives. Its one focal point is what waits for them, first a request of a Wicamarade, answered
// right here, then the newest reply they did not read, and when nothing waits, the composer of a
// quick question. Under it, one door per Wicamarade of the organization, each in its crab's ink,
// and a door for a new one; then the quick questions; and the month's cost, small. The tray of the
// person's tools opens beside the doors: a tool dropped on a door goes to its Wicamarade. On a
// phone the hall is the list of rooms, like a messaging app's list of conversations, under what
// waits.

import type { AgentRow, ConnectorView } from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import {
  useAction,
  useAgents,
  useConversations,
  useModels,
  useResource,
  useWicaClient,
} from '@workers-intelligence-commons/wica-react'
import { Crab } from '@workers-intelligence-commons/wica-crab'
import { Button } from '@workers-intelligence-commons/components'
import { Pressable } from 'react-native'
import { useEffect, useState } from 'react'
import { MessageComposer, useChoice } from '../composer/MessageComposer.tsx'
import { failureWords } from '../conversation/failure-words.ts'
import { providerOf } from '../conversation/Conversation.tsx'
import { AskUser, Approval, ServerQuestionSheet } from '../conversation/Question.tsx'
import { Link } from '../Link.tsx'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { RoomList } from '../shell/RoomList.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { ToastSlot, useNotice } from '../notices.tsx'
import { describe } from '../failures.ts'
import { useStartConversation } from '../screens/ConversationScreen.tsx'
import { NewAgent } from '../screens/NewAgent.tsx'
import { inOrganization } from '../shell/organization.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { classes, WebText, WebView } from '../ui/web.ts'
import { CostMeter, useMonthCost } from './Cost.tsx'
import { HouseCrab } from './HouseCrab.tsx'
import { inkOf } from './Avatar.tsx'
import { PRESENCE_WORDS } from './presence.ts'
import { giftPlace, HallTray } from './Tools.tsx'
import { usable } from './gift.ts'
import { type Request, type RoomState, useRoomStates } from './watch.tsx'
import { explains } from '../explain/explanations.ts'

/** How many quick questions the hall lists; the search finds the others. */
const QUESTIONS_SHOWN = 6

/** What the house crab holds up in a hall with no Wicamarade yet. */
export const EMPTY_HALL = 'No Wicamarade here yet.'

/** How much of an unread reply the hall shows. */
const EXCERPT = 280

/** Something that waits for the person, in the order the hall shows it. */
export type Waiting =
  /** A Wicamarade stopped on a failure, such as a key its provider refused, until it resumes. */
  | { readonly kind: 'failure'; readonly agent: AgentRow; readonly failure: string }
  | { readonly kind: 'request'; readonly agent: AgentRow; readonly request: Request }
  | {
      readonly kind: 'result'
      readonly agent: AgentRow
      readonly unread: number
      readonly text: string
    }

/**
 * What waits for the person: every Wicamarade stopped on a failure first, since nothing goes on
 * there until they act, then every request, then every room with replies unread.
 */
export function waitingOf(
  agents: readonly AgentRow[],
  states: ReadonlyMap<string, RoomState>,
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
  return [...failures, ...requests, ...results]
}

/** What the hall lists under its focal point as waiting too: requests and failures, not replies. */
export const alsoWaiting = (rest: readonly Waiting[]) => rest.filter((w) => w.kind !== 'result')

/** The doors of the row: the Wicamarade already in front, as the focal door, is not there twice. */
export const doorsOf = (agents: readonly AgentRow[], focal: Waiting | undefined) =>
  agents.filter((a) => a.id !== focal?.agent.id)

const excerpt = (text: string) =>
  text.length <= EXCERPT ? text : `${text.slice(0, EXCERPT).trimEnd()}…`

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
}) {
  const phone = useLayout() === 'phone'
  const [tools, setTools] = useState(false)
  const { agents, children, isLoading } = useAgents()
  const { conversations } = useConversations()
  const states = useRoomStates()
  const cost = useMonthCost(props.organizationId)
  const [creating, setCreating] = useState(false)
  const all = [...agents, ...[...children.values()].flat()]
  // What waits comes from every organization: it needs the person wherever it is.
  const waiting = waitingOf(all, states)
  const [focal, ...rest] = waiting
  // A reply not read yet leads the hall when nothing else does, but it does not wait for the
  // person: its door counts it.
  const others = alsoWaiting(rest)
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
    others.length === 0 ? null : (
      <WebView style={classes('wica-hall-others')}>
        <WebText style={classes('wica-side-label')}>Also waiting for you</WebText>
        {others.map((w) => (
          <OtherWaiting
            key={w.kind === 'request' ? w.request.key : `${w.kind}:${w.agent.id}`}
            waiting={w}
          />
        ))}
      </WebView>
    )
  if (phone)
    return (
      <WebView {...explains('hall')} style={classes('wica-hall wica-hall-phone')}>
        <WebText role="heading" aria-level={1} style={classes('wica-hidden')}>
          Home
        </WebText>
        <WebView style={classes('wica-hall-slot')}>
          <ToastSlot />
        </WebView>
        {focal === undefined ? null : (
          <FocalWaiting waiting={focal} state={states.get(focal.agent.id)} />
        )}
        {othersWaiting}
        {here.length === 0 && !isLoading ? (
          <HouseCrab size={220} look="wica-hall-crab">
            {EMPTY_HALL}
          </HouseCrab>
        ) : null}
        <RoomList
          route={props.route}
          organizationId={props.organizationId}
          organizationName={props.organizationName}
          look="hall"
          tools={toolsButton}
          under={tray}
        />
      </WebView>
    )
  return (
    <WebView {...explains('hall')} style={classes('wica-hall')}>
      <WebView style={classes('wica-hall-head')}>
        <WebText role="heading" aria-level={1} style={classes('wica-hall-title')}>
          Home
        </WebText>
        <WebView style={classes('wica-hall-slot')}>
          <ToastSlot />
        </WebView>
        {cost === null ? null : <CostMeter cost={cost} look="hall" side="below-end" />}
      </WebView>
      {focal === undefined ? (
        <QuickQuestion organizationId={props.organizationId} />
      ) : (
        <FocalWaiting waiting={focal} state={states.get(focal.agent.id)} />
      )}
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
            <HouseCrab size={220} look="wica-hall-crab">
              {EMPTY_HALL}
            </HouseCrab>
          </WebView>
        ) : null}
        {/* A hall too narrow for the waiting door beside its request shows that door here. */}
        {focal !== undefined && here.some((a) => a.id === focal.agent.id) ? (
          <Door agent={focal.agent} state={states.get(focal.agent.id)} twin />
        ) : null}
        {doorsOf(here, focal).map((agent) => (
          <Door key={agent.id} agent={agent} state={states.get(agent.id)} />
        ))}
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
  const doing = state?.doing ?? doorWords(presence, unread)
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
        <WebView
          style={classes(presence === 'working' ? 'wica-door-crab wica-working' : 'wica-door-crab')}
        >
          <Crab seed={agent.id} size={56} />
        </WebView>
        <WebText style={classes('wica-door-doing')} aria-hidden>
          {doing}
        </WebText>
      </WebText>
    </WebView>
  )
}

/** What a door says its Wicamarade does, in the words of the sidebar's rows. */
export function doorWords(presence: RoomState['presence'], unread: number): string {
  if (presence !== 'idle') return PRESENCE_WORDS[presence]
  return unread > 0 ? 'Answered' : 'Resting'
}

/** The request of a Wicamarade, answered where it shows. */
function RequestSheet(props: { readonly agent: AgentRow; readonly request: Request }) {
  const client = useWicaClient()
  const decide = useAction(client.decide)
  const answer = useAction(client.answer)
  const answerTool = useAction(client.answerTool)
  const notice = useNotice()
  const failure = decide.failure ?? answer.failure ?? answerTool.failure
  // An answer that did not reach Wica says so; the sheet stays, to answer again.
  useEffect(() => {
    if (failure) notice({ text: describe(failure), warn: true })
  }, [failure, notice])
  const { agent, request } = props
  const from = `${agent.name} asks you`
  switch (request.type) {
    case 'approval':
      return (
        <Approval
          from={from}
          tool={request.tool}
          input={request.input}
          onDecide={(decision) => decide.run(agent.id, { callId: request.callId, decision })}
        />
      )
    case 'question':
      return (
        <AskUser
          from={from}
          input={request.input}
          onAnswer={(given) => answer.run(agent.id, { callId: request.callId, answer: given })}
        />
      )
    case 'server-question':
      return (
        <ServerQuestionSheet
          from={from}
          question={request.question}
          onAnswer={(given) => answerTool.run(agent.id, { callId: request.callId, answer: given })}
        />
      )
  }
}

/** The first thing that waits: the Wicamarade's door, big, with its request or its reply beside it. */
function FocalWaiting(props: { readonly waiting: Waiting; readonly state: RoomState | undefined }) {
  const { waiting } = props
  const { agent } = waiting
  // The crab moves only to say something true: here, that its Wicamarade works.
  const working = props.state?.presence === 'working'
  return (
    <WebView style={classes('wica-focal-door')} {...giftPlace(agent)}>
      <Link
        to={{ page: 'agent', agentId: agent.id }}
        classNames={`wica-door wica-door-big wica-door-${inkOf(agent.id)} wic-focus`}
        label={`Go into the room of ${agent.name}`}
      >
        <WebText style={classes('wica-door-plate')} aria-hidden>
          {agent.name}
        </WebText>
        <WebView style={classes(working ? 'wica-door-crab wica-working' : 'wica-door-crab')}>
          <Crab seed={agent.id} size={96} />
        </WebView>
        <WebText style={classes('wica-door-doing')} aria-hidden>
          {waiting.kind === 'failure'
            ? PRESENCE_WORDS.stopped
            : waiting.kind === 'request'
              ? PRESENCE_WORDS.waiting
              : doorWords('idle', 1)}
        </WebText>
      </Link>
      <WebView style={classes('wica-focal')}>
        {waiting.kind === 'request' ? (
          <RequestSheet agent={agent} request={waiting.request} />
        ) : waiting.kind === 'failure' ? (
          <FailureSheet agent={agent} failure={waiting.failure} />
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
function FailureSheet(props: { readonly agent: AgentRow; readonly failure: string }) {
  const client = useWicaClient()
  const resume = useAction(client.resume)
  const notice = useNotice()
  const models = useModels(props.agent.organizationId ?? undefined)
  useEffect(() => {
    if (resume.failure) notice({ text: describe(resume.failure), warn: true })
  }, [resume.failure, notice])
  const words = failureWords(
    props.failure,
    providerOf(models.state === 'ready' ? models.value : null, props.agent.model),
  )
  const settings = words.fix === 'settings'
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{`${props.agent.name} stopped`}</WebText>
      <WebText style={classes('wica-result-text')}>{`${words.text} ${words.todo}`}</WebText>
      <WebView style={classes('wica-result-actions')}>
        {settings ? (
          <Button
            variant="primary"
            onClick={() =>
              navigate({ page: 'settings', place: { group: 'you', section: 'models' } })
            }
          >
            Open Settings
          </Button>
        ) : null}
        {words.fix === 'none' ? null : (
          <Button
            variant={settings ? 'ink' : 'primary'}
            disabled={resume.pending > 0}
            onClick={() => void resume.run(props.agent.id)}
          >
            Resume
          </Button>
        )}
        <Link to={{ page: 'agent', agentId: props.agent.id }}>Go into its room</Link>
      </WebView>
    </WebView>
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
      <Link button="primary" to={{ page: 'agent', agentId: props.agent.id }}>
        Read it
      </Link>
    </WebView>
  )
}

/** Another thing that waits, folded to one line until the person answers it here. */
function OtherWaiting(props: { readonly waiting: Waiting }) {
  const { waiting } = props
  const [open, setOpen] = useState(false)
  const line =
    waiting.kind === 'request'
      ? `${waiting.agent.name} asks you`
      : waiting.kind === 'failure'
        ? `${waiting.agent.name} stopped`
        : `${waiting.agent.name} answered`
  return (
    <WebView style={classes('wica-other')}>
      <WebView style={classes('wica-other-line')}>
        <Link
          to={{ page: 'agent', agentId: waiting.agent.id }}
          classNames="wica-other-link wic-focus"
        >
          <Crab seed={waiting.agent.id} size={28} />
          <WebText>{line}</WebText>
        </Link>
        {waiting.kind === 'request' ? (
          <IconButton
            icon={open ? 'caret-down' : 'caret-right'}
            word={open ? 'Fold' : 'Answer here'}
            label={open ? 'Fold it' : 'Answer here'}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        ) : null}
      </WebView>
      {open && waiting.kind === 'request' ? (
        <RequestSheet agent={waiting.agent} request={waiting.request} />
      ) : null}
    </WebView>
  )
}

/** When nothing waits: the composer of a quick question, which opens once it is sent. */
function QuickQuestion(props: { readonly organizationId: string | null }) {
  const models = useModels(props.organizationId ?? undefined)
  const value = models.state === 'ready' ? models.value : null
  const choice = useChoice(value, { model: null, reasoning: null })
  const start = useStartConversation(props.organizationId)
  return (
    <WebView style={classes('wica-focal wica-hall-ask')}>
      <WebText style={classes('wica-hall-calm')}>Nothing waits for you.</WebText>
      <MessageComposer
        label="A quick question"
        placeholder="Ask a quick question"
        models={models}
        choice={choice}
        onSend={(text) => start(text, choice)}
      />
    </WebView>
  )
}
