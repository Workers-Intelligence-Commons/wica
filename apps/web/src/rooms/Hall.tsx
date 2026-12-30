// The hall, Home (the wica-interface skill, "Wica is rooms you move through"): where the person
// arrives. While something waits for them, the hall holds only the pile of stories (Pile.tsx), which
// opens them over the whole screen (Stories.tsx), until the person puts it off for this visit. Then
// its one focal point is what waits, first a request of a Wicamarade, answered right here, then the
// newest reply they did not read, and when nothing waits, the composer of a quick question. Under
// it, one door per Wicamarade of the organization, each in its crab's ink,
// and a door for a new one; then the quick questions; and the month's cost, small. The tray of the
// person's tools opens beside the doors: a tool dropped on a door goes to its Wicamarade. On a
// phone the hall is the list of rooms, like a messaging app's list of conversations, under what
// waits.

import type {
  AgentRow,
  ConnectionStatus,
  ConnectorView,
  RequestView,
} from '@workers-intelligence-commons/wica-client'
import { Icon } from '@workers-intelligence-commons/icons'
import {
  useConnection,
  useConversations,
  useSheets,
  useModels,
  useResource,
} from '@workers-intelligence-commons/wica-react'
import { Button } from '@workers-intelligence-commons/components'
import { Pressable } from 'react-native'
import { useEffect, useRef, useState } from 'react'
import { say, useWords } from '../language/i18n.ts'
import { HallButtons } from '../buttons/OwnButtons.tsx'
import { MessageComposer, useChoice } from '../composer/MessageComposer.tsx'
import { NEW_DRAFT } from '../conversation/kept.ts'
import { failureWords } from '../conversation/failure-words.ts'
import { programAsks, ProgramSheet } from '../conversation/RequestSheet.tsx'
import { Link, LinkButton } from '../Link.tsx'
import { plainText } from '@workers-intelligence-commons/wica-client/said'
import { navigate, pathOf, type Route } from '../navigation.ts'
import { useAccountRequests } from '../people/account-requests.ts'
import { AccountRequestSheet } from '../people/AccountRequestSheet.tsx'
import { ContactSheet } from '../people/ContactSheet.tsx'
import { Mates, useMates } from '../people/Face.tsx'
import { useGiven } from '../people/given.ts'
import { matesWords } from '../people/mates.ts'
import { usePeople, useRooms } from '../people/people.ts'
import { creditAsks, useBanks } from '../spending/banks.ts'
import { CreditSheet } from '../spending/CreditSheet.tsx'
import { useVisit, VisitorAtDoor, visitWords } from '../people/Visitor.tsx'
import { RoomList } from '../shell/RoomList.tsx'
import { useLayout } from '../ui/useLayout.ts'
import { ToastSlot } from '../notices.tsx'
import { useStartConversation } from '../screens/ConversationScreen.tsx'
import { inOrganization, useOrganizationPlace } from '../shell/organization.tsx'
import { IconButton } from '../ui/IconButton.tsx'
import { movesByItself } from '../ui/keep-focus.ts'
import { writesByItself } from '../ui/write-into.ts'
import { lettersOf } from '../ui/word-width.ts'
import { classes, WebText, WebView } from '../ui/web.ts'
import { CostMeter, useMonthCost } from './Cost.tsx'
import { HouseCrab } from './HouseCrab.tsx'
import { LiveCrab } from './Avatar.tsx'
import { useInks } from './looks.tsx'
import { PRESENCE_WORDS } from './presence.ts'
import { useChannelsForMe } from './reads.ts'
import { giftPlace, HallTray } from './Tools.tsx'
import { usable } from './gift.ts'
import { Pile } from './Pile.tsx'
import { Stories } from './Stories.tsx'
import {
  agentOf,
  alsoWaiting,
  checkerOf,
  asksWords,
  keyOf,
  roomOf,
  seatOf,
  storiesOf,
  tellsWords,
  type Waiting,
  type Waits,
  waitingOf,
  withHeld,
  withSteps,
  withPeople,
} from './waiting.ts'
import { WaitingSheet } from './WaitingSheet.tsx'
import { useReplaced } from '../ui/replaced.ts'
import { type RoomState, useProgramRequests, useRoomStates } from './watch.tsx'
import { explains } from '../explain/explanations.ts'

/** How many quick questions the hall lists; the search finds the others. */
const QUESTIONS_SHOWN = 6

/** What the house crab holds up in a hall with no Wicamarade yet. */
export const emptyHall = (): string => say('hall:empty')

/** How many of the other things that wait the hall lists before the person asks for all. */
const OTHERS_SHOWN = 4

/** How much of an unread reply the hall shows. */
const EXCERPT = 280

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

/** How many people wait for credit on the banks of the person. */
const asksOf = (banks: ReturnType<typeof useBanks>) =>
  banks.state === 'ready' ? creditAsks(banks.value).length : 0

/** The button that opens the tray of tools in the hall, and closes it. */
function ToolsButton(props: { readonly open: boolean; readonly onPress: () => void }) {
  const t = useWords()
  return (
    <IconButton
      icon={props.open ? 'x' : 'plug'}
      word={props.open ? t('common:close') : t('hall:giveTool')}
      explain="give-tool"
      tip="left"
      label={props.open ? t('hall:closeTools') : t('hall:giveToolTo')}
      expanded={props.open}
      onPress={props.onPress}
    />
  )
}

/** Where a new Wicamarade is made. */
const NEW_WICAMARADE: Route = { page: 'new-wicamarade', conversationId: null }

export function Hall(props: {
  readonly route: Route
  readonly organizationId: string | null
  readonly organizationName: string
  /** Whether the person may start something for this organization; a viewer only reads. */
  readonly mayStart?: boolean
}) {
  const t = useWords()
  const mayStart = props.mayStart !== false
  const phone = useLayout() === 'phone'
  const [tools, setTools] = useState(false)
  const { agents, channels: everyChannel, isLoading } = useRooms()
  const people = usePeople()
  const justGiven = useGiven()
  const { conversations } = useConversations()
  const states = useRoomStates()
  const channels = useChannelsForMe()
  const connection = useConnection()
  const cost = useMonthCost(props.organizationId)
  const [everyOther, setEveryOther] = useState(false)
  /** The story the person opened first, `null` while none is open. */
  const [opened, setOpened] = useState<string | null>(null)
  /** The person put off what waits: the hall is whole again until they come back to it. */
  const [later, setLater] = useState(false)
  /** The person writes a quick question: what begins to wait does not take its field away. */
  const [asking, setAsking] = useState(false)
  const all = agents
  // What waits comes from every organization: it needs the person wherever it is.
  const sheets = useSheets()
  const waits = withSteps(
    withHeld(waitingOf(all, states, channels), channels),
    sheets,
    all,
    channels,
    people.me?.id ?? null,
  )
  const programs = useProgramRequests()
  const waiting = asking ? [] : waits
  const programsWaiting = asking ? [] : programs.waiting
  const contacts = asking ? [] : people.asks
  const given = (asking ? [] : justGiven).flatMap((it) => {
    const agent = agents.find(({ id }) => id === it.room.id)
    const name = agent?.name ?? everyChannel.find(({ id }) => id === it.room.id)?.title
    return name === undefined
      ? []
      : [{ kind: 'given' as const, given: it, name, ...(agent ? { agent } : {}) }]
  })
  const banks = useBanks()
  const credit = asking || banks.state !== 'ready' ? [] : creditAsks(banks.value)
  const { requests } = useAccountRequests()
  const accounts = asking ? [] : requests
  const [focal, ...rest] = waiting
  // A reply not read yet leads the hall when nothing else does, but it does not wait for the
  // person: its door counts it.
  const others = alsoWaiting(rest)
  // A program the person connected has no door: its request leads when no Wicamarade's does.
  const leads = focal === undefined || focal.kind === 'result' ? programsWaiting[0] : undefined
  const stories = withPeople(
    storiesOf(waiting, programsWaiting, agents),
    contacts,
    given,
    credit,
    accounts,
  )
  const piled = stories.length > 0 && !later
  // What the hall leads with: a press meant for one is not for the next one, nor for the doors.
  const frame = useRef<unknown>(null)
  const led =
    leads !== undefined ? keyOf({ kind: 'program', request: leads }) : focal && keyOf(focal)
  useReplaced(piled ? 'pile' : `whole ${led ?? ''}`, () => frame.current as Element | null)
  const otherPrograms = programsWaiting.filter((request) => request !== leads)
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
        <WebText style={classes('wica-side-label')}>{t('hall:alsoWaiting')}</WebText>
        {(everyOther ? others : others.slice(0, OTHERS_SHOWN)).map((w) => (
          <OtherWaiting key={keyOf(w)} waiting={w} />
        ))}
        {otherPrograms.map((request) => (
          <OtherProgram
            key={`${request.caller}:${request.callId}`}
            request={request}
            agent={checkerOf(request, all)}
            onAnswered={programs.reload}
          />
        ))}
        {others.length > OTHERS_SHOWN && !everyOther ? (
          <WebView style={classes('wica-hall-more')}>
            <Button variant="quiet" onClick={() => setEveryOther(true)} label={t('hall:showAll')} />
          </WebView>
        ) : null}
      </WebView>
    )
  const contactsWaiting =
    contacts.length === 0 ? null : (
      <WebView style={classes('wica-hall-contacts')}>
        {contacts.slice(0, 1).map((person) => (
          <ContactSheet key={person.id} person={person} others={contacts.length - 1} second />
        ))}
      </WebView>
    )
  const creditWaiting =
    credit.length === 0 ? null : (
      <WebView style={classes('wica-hall-contacts')}>
        {credit.map((asked) => (
          <CreditSheet
            key={`${asked.bank.id}:${asked.ask.person}`}
            asked={asked}
            second
            onDone={banks.reload}
          />
        ))}
      </WebView>
    )
  const accountsWaiting =
    accounts.length === 0 ? null : (
      <WebView style={classes('wica-hall-contacts')}>
        {accounts.slice(0, 1).map((request) => (
          <AccountRequestSheet key={request.email} request={request} second />
        ))}
      </WebView>
    )
  // The stories hold the slot of the toasts while they cover the hall: what fails there is told there.
  const slot = opened === null ? <ToastSlot /> : null
  /** No story waits, put off or not: the person's own buttons have the hall. */
  const calm = stories.length === 0
  const whole = phone ? (
    <WebView style={classes('wica-hall wica-hall-phone')}>
      {first}
      {othersWaiting}
      {contactsWaiting}
      {creditWaiting}
      {accountsWaiting}
      {calm ? <HallButtons /> : null}
      {mayStart ? null : <OnlyReads organizationName={props.organizationName} />}
      {here.length === 0 && !isLoading && mayStart ? (
        <WebView style={classes('wica-hall-first')}>
          <HouseCrab look="wica-hall-crab">{emptyHall()}</HouseCrab>
          <Button
            variant="primary"
            onClick={() => navigate(NEW_WICAMARADE)}
            label={t('hall:makeFirst')}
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
  ) : (
    <WebView style={classes('wica-hall')}>
      {mayStart ? null : <OnlyReads organizationName={props.organizationName} />}
      {first ??
        (mayStart ? (
          <QuickQuestion
            organizationId={props.organizationId}
            calm={
              asking &&
              waits.length +
                programs.waiting.length +
                people.asks.length +
                asksOf(banks) +
                requests.length >
                0
                ? t('hall:waitsBehind')
                : contacts.length > 0
                  ? t('hall:contactAsks')
                  : calmWords(!isLoading && all.every((a) => states.has(a.id)), connection)
            }
            onAsking={setAsking}
          />
        ) : null)}
      {calm ? <HallButtons /> : null}
      {othersWaiting}
      {contactsWaiting}
      {creditWaiting}
      {accountsWaiting}
      <WebView style={classes('wica-hall-doors-head')}>
        <WebText role="heading" aria-level={2} style={classes('wica-side-label')}>
          {t('hall:yours')}
        </WebText>
        {toolsButton}
      </WebView>
      {tray}
      <WebView role="list" style={classes('wica-doors')}>
        {/* An empty hall: the house crab stands where the doors would be. */}
        {here.length === 0 && !isLoading ? (
          <WebView role="listitem" style={classes('wica-hall-empty')}>
            <HouseCrab look="wica-hall-crab">{emptyHall()}</HouseCrab>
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
              onPress={() => navigate(NEW_WICAMARADE)}
              style={classes('wica-door wica-door-new wic-focus')}
            >
              <Icon name="plus" size={24} />
              <WebText style={classes('wica-door-doing')}>{t('hall:new')}</WebText>
            </Pressable>
          </WebView>
        ) : null}
      </WebView>
      {questions.length === 0 ? null : (
        <>
          <WebText role="heading" aria-level={2} style={classes('wica-side-label')}>
            {t('hall:quickQuestions')}
          </WebText>
          <WebView role="list" style={classes('wica-hall-questions')}>
            {questions.map((c) => (
              <WebView key={c.id} role="listitem">
                <Link
                  to={{ page: 'conversation', conversationId: c.id }}
                  classNames="wica-row wic-focus"
                >
                  <Icon name="note-pencil" size={20} />
                  <WebText style={classes('wica-row-title')}>
                    {c.title || t('common:untitled')}
                  </WebText>
                </Link>
              </WebView>
            ))}
          </WebView>
        </>
      )}
    </WebView>
  )
  // One frame for the hall whole or piled: a window open over it, such as the one that
  // opens everything a month cost, stays when something begins to wait.
  return (
    <WebView {...explains('hall')} ref={frame} style={classes('wica-hall-frame')}>
      {phone ? (
        <WebText role="heading" aria-level={1} style={classes('wica-hidden')}>
          {t('hall:home')}
        </WebText>
      ) : null}
      {phone ? (
        <WebView style={classes('wica-hall-slot')}>{slot}</WebView>
      ) : (
        <WebView style={classes('wica-hall-head')}>
          <WebText role="heading" aria-level={1} style={classes('wica-hall-title')}>
            {t('hall:home')}
          </WebText>
          <WebView style={classes('wica-hall-slot')}>{slot}</WebView>
          {cost === null ? null : <CostMeter cost={cost} look="hall" />}
        </WebView>
      )}
      {piled ? (
        <WebView style={classes('wica-hall wica-hall-piled')}>
          <Pile
            stories={stories}
            covered={opened !== null}
            onOpen={setOpened}
            onLater={() => setLater(true)}
          />
        </WebView>
      ) : (
        whole
      )}
      {opened === null ? null : (
        <Stories stories={stories} agents={agents} from={opened} onClose={() => setOpened(null)} />
      )}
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
  const inkOf = useInks()
  const t = useWords()
  const { agent, state } = props
  const presence = state?.presence ?? (agent.stopped ? 'stopped' : 'idle')
  const unread = state?.unread ?? 0
  const mates = useMates(agent.id)
  const visit = useVisit(agent.id)
  const doing =
    state?.doing ??
    (visit !== null && presence === 'idle'
      ? visitWords(visit)
      : doorWords(presence, unread, state?.lastReply?.text ?? null))
  const to: Route = { page: 'agent', agentId: agent.id }
  return (
    <WebView
      role="listitem"
      style={classes(`wica-door-place${props.twin ? ' wica-door-twin' : ''}`)}
    >
      <WebText
        role="link"
        href={pathOf(to)}
        aria-label={[
          agent.name,
          matesWords(mates),
          doing,
          unread > 0 ? t('hall:unread', { count: unread }) : '',
        ]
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
        <WebText ref={lettersOf(agent.name)} style={classes('wica-door-plate')} aria-hidden>
          {agent.name}
        </WebText>
        {unread > 0 ? (
          <WebText style={classes('wica-unread wica-door-unread')} aria-hidden>
            {unread}
          </WebText>
        ) : null}
        <WebView style={classes('wica-door-mates')}>
          <Mates mates={mates} size={20} tip="up" />
        </WebView>
        <WebView style={classes('wica-door-crab')}>
          <LiveCrab id={agent.id} size={56} />
        </WebView>
        <WebText style={classes('wica-door-doing')} aria-hidden>
          {doing}
        </WebText>
      </WebText>
      {visit === null ? null : <VisitorAtDoor visit={visit} />}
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
  return unread > 0 ? say('hall:answered') : say('hall:nothingSaid')
}

/**
 * What a hall where nothing waits says: that nothing does, once every room was read. Before that,
 * or while Wica is out of reach, it says only what it knows.
 */
export function calmWords(known: boolean, connection: ConnectionStatus): string {
  if (connection === 'lost') return known ? say('hall:nothingWaited') : say('hall:cannotSay')
  return known ? say('hall:nothingWaits') : say('hall:looking')
}

/** The first thing that waits: the Wicamarade's door, big, with its request or its reply beside it. */
function FocalWaiting(props: { readonly waiting: Waits; readonly state: RoomState | undefined }) {
  const inkOf = useInks()
  const t = useWords()
  const { waiting } = props
  if (waiting.kind === 'held')
    return (
      <WebView style={classes('wica-focal-door')}>
        <WebView style={classes('wica-focal')}>
          <WaitingSheet waiting={waiting} />
          <LinkButton
            look="quiet"
            to={roomOf(waiting)}
            label={t('hall:goInto', { place: waiting.channel.title })}
          />
        </WebView>
      </WebView>
    )
  if (waiting.kind === 'step' && waiting.writer !== null)
    return (
      <WebView style={classes('wica-focal-door')}>
        <WebView style={classes('wica-focal')}>
          <WaitingSheet waiting={waiting} />
          <LinkButton look="quiet" to={roomOf(waiting)} label={t('hall:goIntoItsRoom')} />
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
          seatOf(waiting) === undefined
            ? t('hall:goIntoRoom', { name: agent.name })
            : seatOf(waiting)!.channel === null
              ? t('hall:goIntoRoom', { name: agent.name })
              : t('hall:goInto', { place: seatOf(waiting)!.channel!.title })
        }
      >
        <WebText ref={lettersOf(agent.name)} style={classes('wica-door-plate')} aria-hidden>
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
        {waiting.kind === 'result' ? (
          <ResultSheet waiting={waiting} />
        ) : (
          <WaitingSheet waiting={waiting} />
        )}
      </WebView>
    </WebView>
  )
}

/** What a Wicamarade says by itself and the person did not read, with the way to where it says it. */
function ResultSheet({ waiting }: { readonly waiting: Extract<Waiting, { kind: 'result' }> }) {
  const t = useWords()
  return (
    <WebView style={classes('wica-result')}>
      <WebText style={classes('wica-tape')}>{tellsWords(waiting)}</WebText>
      <WebText style={classes('wica-result-text')}>
        {excerpt(waiting.news.map(({ text }) => text).join('\n\n'))}
      </WebText>
      <LinkButton look="primary" to={roomOf(waiting)} label={t('hall:readIt')} />
    </WebView>
  )
}

const lowerFirst = (words: string) => words.charAt(0).toLowerCase() + words.slice(1)

/** Another thing that waits, folded to one line until the person answers it here. */
function OtherWaiting(props: { readonly waiting: Waits }) {
  const t = useWords()
  const { waiting } = props
  const [open, setOpen] = useState(false)
  if (waiting.kind === 'held')
    return (
      <WebView style={classes('wica-other')}>
        <WebView style={classes('wica-other-line')}>
          <Link to={roomOf(waiting)} classNames="wica-other-link wic-focus">
            <Icon name="users" size={24} />
            <WebText>{t('hall:channelWaits', { channel: waiting.channel.title })}</WebText>
          </Link>
          <IconButton
            explain="answer-here"
            icon={open ? 'caret-down' : 'caret-right'}
            word={open ? t('hall:fold') : t('hall:answerHere')}
            label={open ? t('hall:foldIt') : t('hall:answerHere')}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        </WebView>
        {open ? <WaitingSheet waiting={waiting} /> : null}
      </WebView>
    )
  const way = waiting.kind === 'failure' ? t('hall:startAgain') : t('hall:answerHere')
  const line =
    waiting.kind === 'request'
      ? asksWords(waiting)
      : waiting.kind === 'step'
        ? waiting.writer === null
          ? t('hall:stepOf', { title: waiting.title, step: waiting.step.name })
          : t('hall:stepBy', {
              name: waiting.writer.name,
              title: waiting.title,
              step: waiting.step.name,
            })
        : waiting.kind === 'failure'
          ? t('hall:stoppedOn', {
              name: waiting.agent.name,
              why: lowerFirst(failureWords(waiting.failure).text),
            })
          : t('hall:hasAnswered', { name: waiting.agent.name })
  return (
    <WebView style={classes('wica-other')} {...giftPlace(waiting.agent)}>
      <WebView style={classes('wica-other-line')}>
        <Link to={roomOf(waiting)} classNames="wica-other-link wic-focus">
          {waiting.kind === 'step' && waiting.writer !== null ? (
            <Icon name="users" size={24} />
          ) : (
            <LiveCrab id={waiting.agent.id} size={28} />
          )}
          <WebText>{line}</WebText>
        </Link>
        {waiting.kind === 'result' ? null : (
          <IconButton
            explain="answer-here"
            icon={open ? 'caret-down' : 'caret-right'}
            word={open ? t('hall:fold') : way}
            label={open ? t('hall:foldIt') : way}
            expanded={open}
            onPress={() => setOpen(!open)}
          />
        )}
      </WebView>
      {open && waiting.kind !== 'result' ? <WaitingSheet waiting={waiting} /> : null}
    </WebView>
  )
}

/**
 * What a viewer of an organization reads instead of the ways to start something for it, which Wica
 * would refuse: why, who can change it, and the place where they may start something.
 */
function OnlyReads(props: { readonly organizationName: string }) {
  const t = useWords()
  const place = useOrganizationPlace()
  return (
    <WebView style={classes('wica-hall-reads')}>
      <WebText style={classes('wica-hall-calm')}>
        {t('hall:onlyReads', { organization: props.organizationName })}
      </WebText>
      <Button variant="primary" onClick={() => place.set(null)} label={t('hall:goToJustMe')} />
    </WebView>
  )
}

/** The request of a program or of a check, folded to one line like those of the Wicamarades. */
function OtherProgram(props: {
  readonly request: RequestView
  /** The Wicamarade that set the check. */
  readonly agent: AgentRow | undefined
  readonly onAnswered: () => void
}) {
  const t = useWords()
  const [open, setOpen] = useState(false)
  return (
    <WebView style={classes('wica-other')}>
      <WebView style={classes('wica-other-line')}>
        <WebView style={classes('wica-other-link')}>
          {props.agent === undefined ? (
            <Icon name="plug" size={24} />
          ) : (
            <LiveCrab id={props.agent.id} size={28} />
          )}
          <WebText>{programAsks(props.request)}</WebText>
        </WebView>
        <IconButton
          icon={open ? 'caret-down' : 'caret-right'}
          word={open ? t('hall:fold') : t('hall:answerHere')}
          label={open ? t('hall:foldIt') : t('hall:answerHere')}
          expanded={open}
          onPress={() => setOpen(!open)}
        />
      </WebView>
      {open ? <ProgramSheet request={props.request} onAnswered={props.onAnswered} /> : null}
    </WebView>
  )
}

/** What the person does in the field of the quick question. */
const ACTS = ['pointerdown', 'keydown', 'input'] as const

/** When nothing waits: the composer of a quick question, which opens once it is sent. */
function QuickQuestion(props: {
  readonly organizationId: string | null
  readonly calm: string
  /**
   * Called with whether the person went into the field and still is there, even before a word: a
   * dictation starts empty. A focus the page put there says nothing of them.
   */
  readonly onAsking: (asking: boolean) => void
}) {
  const t = useWords()
  const { onAsking } = props
  const sheet = useRef<unknown>(null)
  useEffect(() => {
    const element = sheet.current as HTMLElement
    // Read once the focus is where it goes. Choosing the model stays in the sheet, and so does
    // leaving the window for a moment.
    let pressed = false
    let entered = false
    const look = () =>
      setTimeout(() => {
        // A press elsewhere, such as on a door, ends on what it began on before the pile comes.
        if (pressed) return
        const inside = element.contains(document.activeElement)
        if (!inside) entered = false
        onAsking(inside && entered)
      })
    /** The window itself lost the focus, and gives it back to the field without the person. */
    let away = false
    const came = () => {
      if (!movesByItself() && !away) entered = true
      away = false
      look()
    }
    const went = () => {
      away = element.contains(document.activeElement)
      look()
    }
    /** What the person does in a field that had the focus by itself makes it theirs. */
    const acts = (event: Event) => {
      if (event instanceof KeyboardEvent && (event.repeat || event.key === 'Tab')) return
      if (entered || writesByItself()) return
      entered = true
      look()
    }
    const down = () => (pressed = true)
    const up = () => {
      pressed = false
      look()
    }
    element.addEventListener('focusin', came)
    for (const kind of ACTS) element.addEventListener(kind, acts)
    element.addEventListener('focusout', went)
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
      element.removeEventListener('focusin', came)
      for (const kind of ACTS) element.removeEventListener(kind, acts)
      element.removeEventListener('focusout', went)
      onAsking(false)
    }
  }, [onAsking])
  const models = useModels(props.organizationId ?? undefined)
  const value = models.state === 'ready' ? models.value : null
  const choice = useChoice(value, { model: null, reasoning: null })
  const start = useStartConversation(props.organizationId)
  return (
    <WebView ref={sheet} style={classes('wica-focal wica-hall-ask')}>
      <WebText style={classes('wica-hall-calm')}>{props.calm}</WebText>
      <MessageComposer
        label={t('hall:quickQuestion')}
        placeholder={t('hall:askQuickQuestion')}
        models={models}
        choice={choice}
        draft={NEW_DRAFT}
        attaches
        speaks={{ room: null, organizationId: props.organizationId }}
        onSend={(text, files) => start(text, choice, files)}
      />
    </WebView>
  )
}
