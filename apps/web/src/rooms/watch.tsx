// What happens in every room, for the places that show it without being in the room: the presence
// dot and the live sentence of the sidebar, the doors and the requests of the hall, the count of
// the rail. One watcher follows each Wicamarade's conversation, through the client's shared
// streams, and reports what it sees.

import { say, useWords } from '../language/i18n.ts'
import { isWaiting } from './steps.ts'
import type { AgentRow, RequestView, SheetRow } from '@workers-intelligence-commons/wica-client'
import { journalOf, seatId } from '@workers-intelligence-commons/wica-client'
import {
  useAgents,
  useChecksWaiting,
  useConversation,
  useResource,
  useSeatsElsewhere,
  useSheets,
} from '@workers-intelligence-commons/wica-react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  useRef,
} from 'react'
import { isSeen } from '@workers-intelligence-commons/wica-client/api'
import { awaitingWords } from '../conversation/another.ts'
import { conversationView, isRequest, type Request } from '../conversation/view.ts'
import { crabStateOf, type State } from './crab-state.ts'
import { useAccountRequests } from '../people/account-requests.ts'
import { creditAsks, useBanks } from '../spending/banks.ts'
import { usePeople, useRooms } from '../people/people.ts'
import { type Presence, presenceOf } from './presence.ts'
import { useChannelsForMe, useReadOnlyOrganizations } from './reads.ts'
import type { ConversationState } from '@workers-intelligence-commons/wica-react'
import {
  type News,
  newsOf,
  placeOfCount,
  placesOfWaits,
  saidByOthers,
  saidIn,
  seenAtFirst,
  seenWithoutGap,
} from './news.ts'
import { countOfBefore, forgetCountOfBefore } from './seen.ts'
import { SeenContext, useAccountSeen, useInSight, useSeen, useSeenOf } from './use-seen.ts'

export type RoomState = {
  readonly presence: Presence
  /** What its crab does, the same wherever it shows. */
  readonly crab: State
  /**
   * What the Wicamarade does now, as the live line says it, or whom it waits for; `null` while
   * neither holds, and while it waits for the person.
   */
  readonly doing: string | null
  readonly unread: number
  readonly requests: readonly Request[]
  /** The newest reply, for the hall to show when it was not read. */
  readonly lastReply: { readonly key: string; readonly text: string } | null
  /** What it chose to say to the person and they did not read, each room's a story of the hall. */
  readonly news: readonly News[]
  /** The journal `news` is of; left out, the first of the conversation. */
  readonly journal?: string
  /** The failure the Wicamarade stopped on until the person resumes it, as the model wrote it. */
  readonly failure: string | null
  /** The places in the journal of what waits: each request by its key, and `failure`. */
  readonly places?: Readonly<Record<string, number>>
  /** The names of the tools it called or asks to call, which a permission can name. */
  readonly tools: readonly string[]
  /**
   * Set when this is not a Wicamarade's room but its seat in a channel (ADR 0057): what it asks
   * there waits for the person in the channel, and shows in the hall, the count and its rows.
   */
  readonly seat?: { readonly channel: string; readonly agent: string }
  /**
   * Set on a Wicamarade's own room when it waits only because of a request it made in a channel:
   * the channel where the person answers, and where its row leads; `null` for one of someone
   * else's that they are not in, whose request only the hall shows.
   */
  readonly asksIn?: AsksIn
}

type AsksIn = { readonly channel: string | null; readonly title: string }

type Rooms = {
  readonly states: ReadonlyMap<string, RoomState>
  /** The channels whose Wicamarades wait for the person to let them go on. */
  readonly held: readonly string[]
  readonly report: (id: string, state: RoomState | null) => void
  readonly programs: ProgramRequests
  /** The sheets of long errands, whose steps may wait for the person (ADR 0102). */
  readonly sheets: readonly SheetRow[]
}

/** What programs and the checks of Wicamarades (ADR 0076) wait for, which no room shows. */
export type ProgramRequests = {
  readonly waiting: readonly RequestView[]
  /** Whether Wica said what they wait for. */
  readonly known: boolean
  readonly reload: () => void
}

const NO_PROGRAM: ProgramRequests = { waiting: [], known: false, reload: () => {} }

/** How often Wica is asked what the programs wait for: no stream tells it. */
const PROGRAMS_MS = 15_000

const RoomsContext = createContext<Rooms>({
  states: new Map(),
  held: [],
  report: () => {},
  programs: NO_PROGRAM,
  sheets: [],
})

/** What the rooms show from one conversation, with `unread` replies and `news` to tell. */
export function roomStateOf(
  view: ReturnType<typeof conversationView>,
  stopped: boolean,
  unread = 0,
  news: readonly News[] = [],
): RoomState {
  const replies = view.entries.filter((e) => e.type === 'assistant' && !e.streaming)
  const last = replies.at(-1)
  const failed = view.resumable ? view.entries.findLast((e) => e.type === 'failure') : undefined
  return {
    // A Wicamarade stopped on a failure waits for the person to resume it.
    presence: presenceOf({
      waiting: view.waiting || failed !== undefined,
      working: view.working,
      stopped,
    }),
    crab: crabStateOf(view, stopped),
    doing:
      // What waits for the person comes before what goes on meanwhile.
      view.waiting || failed !== undefined || stopped
        ? null
        : (view.doing ?? awaitingWords(view.awaited)),
    unread,
    requests: view.entries.filter(isRequest),
    lastReply: last && last.type === 'assistant' ? { key: last.key, text: last.text } : null,
    news,
    failure: failed?.type === 'failure' ? failed.text : null,
    tools: [
      ...new Set(
        view.entries.flatMap((e) => (e.type === 'tool' || e.type === 'approval' ? [e.tool] : [])),
      ),
    ],
  }
}

/**
 * What the rooms show of a room the person only reads, as a Viewer does: its requests are for an
 * admin to answer and what stopped it is for an admin to fix, so nothing waits for the person
 * there, in the hall, the count of Home or the rows. A Wicamarade that waits only for that is idle
 * for them.
 */
export function forReader(state: RoomState): RoomState {
  if (state.requests.length === 0 && state.failure === null) return state
  return {
    ...state,
    requests: [],
    failure: null,
    presence: state.presence === 'waiting' ? 'idle' : state.presence,
    crab: state.crab === 'waiting' ? 'rest' : state.crab,
  }
}

/**
 * What the person has not seen of one conversation, and what of it is news. It also counts as seen
 * what they read in it while it is `current`.
 */
function useNewsOf(
  conversationId: string,
  { items, journal, isLoading }: ConversationState,
  view: ReturnType<typeof conversationView>,
  current: boolean,
) {
  const account = useSeen()
  /** Whether what this browser counted by itself, before the account did, is in the account. */
  const [counted, setCounted] = useState(() => countOfBefore(conversationId) === null)
  // Nothing is new, and nothing is seen, before Wica said what the person has seen.
  const loaded = !isLoading && account !== null
  const ready = loaded && counted
  const seen = useSeenOf(journal)
  const news = useMemo(() => newsOf(items, view, seen), [items, view, seen])
  const said = useMemo(() => saidIn(items), [items])
  const missedOf = (places: readonly number[]) =>
    seen === null ? 0 : places.filter((place) => !isSeen(seen, place)).length
  const last = said.all.at(-1) ?? 0
  const upTo = (place: number) => account?.mark({ journal, upTo: place, alone: [] })
  useEffect(() => {
    if (!loaded) return
    const before = countOfBefore(conversationId)
    if (before !== null) {
      upTo(placeOfCount(said, before))
      forgetCountOfBefore(conversationId)
      setCounted(true)
    } else if (seen === null)
      // A rewrite copies what the person had before them, so none of it is new.
      if (journalOf(journal).rewrites > 0) upTo(last)
      else account?.mark({ journal, ...seenAtFirst(said) })
    else {
      const further = seenWithoutGap(said.all, seen)
      if (further !== null) upTo(further)
    }
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded, conversationId, journal, said, seen])
  // The person reads what is said in the room they are in, once it stayed in sight.
  useInSight(ready && current && missedOf(said.all) > 0, last, () => upTo(last))
  // A question or a stop in front of them is seen too, and still waits: only its notification leaves.
  const end = items.length
  useInSight(ready && current && missedOf([end]) > 0, end, () => upTo(end))
  // Until a rewritten journal is counted, just after it begins, nothing of it is told again.
  const again = seen === null && journalOf(journal).rewrites > 0
  return { ready: ready && !again, news, missed: missedOf(said.replies) }
}

function Watcher(props: {
  readonly agent: AgentRow
  readonly current: boolean
  /** Whether the person only reads this room. */
  readonly reads: boolean
  readonly report: Rooms['report']
}) {
  const { agent, current, report } = props
  const conversation = useConversation(agent.id)
  const view = useMemo(
    () => conversationView(conversation.items, conversation.live),
    [conversation.items, conversation.live],
  )
  const { journal } = conversation
  const { ready, news, missed } = useNewsOf(agent.id, conversation, view, current)
  const whole = roomStateOf(view, agent.stopped, missed, news)
  const state = props.reads ? forReader(whole) : whole
  const unread = current ? 0 : state.unread
  const key = JSON.stringify([
    state.presence,
    state.crab,
    state.doing,
    unread,
    state.requests,
    state.lastReply,
    current ? [] : state.news,
    state.failure,
    state.tools,
    journal,
  ])
  useEffect(() => {
    if (!ready) return
    const places = placesOfWaits(conversation.items, state)
    report(agent.id, { ...state, journal, places, unread, news: current ? [] : state.news })
    // `key` holds every value of the state.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, report, agent.id])
  useEffect(() => () => report(agent.id, null), [report, agent.id])
  return null
}

/**
 * Follows one seat of a channel: what the Wicamarade asks there and says by itself, which no room of
 * it shows, and what it does there, which its row and its door say as they do for its own room.
 */
function SeatWatcher(props: {
  readonly channel: string
  readonly agent: string
  /** Whether the person is in the channel. */
  readonly current: boolean
  /** Whether the person only reads the channel. */
  readonly reads: boolean
  readonly report: Rooms['report']
}) {
  const { channel, agent, current, report } = props
  const id = seatId(channel, agent)
  const conversation = useConversation(id)
  const view = useMemo(
    () => conversationView(conversation.items, conversation.live),
    [conversation.items, conversation.live],
  )
  // What the person may not answer is not asked of them.
  const requests = useMemo(
    () => (props.reads ? [] : view.entries.filter(isRequest)),
    [view.entries, props.reads],
  )
  const { journal } = conversation
  const { ready, news: told, missed } = useNewsOf(id, conversation, view, current)
  const news = current ? [] : told
  const unread = current ? 0 : missed
  const waits = requests.length > 0
  const doing = waits ? null : view.doing
  const key = JSON.stringify([requests, doing, view.working, unread, news, journal])
  useEffect(() => {
    if (!ready) return
    report(id, {
      presence: waits ? 'waiting' : view.working ? 'working' : 'idle',
      crab: waits ? 'waiting' : crabStateOf(view, false),
      doing,
      unread,
      requests,
      places: placesOfWaits(conversation.items, { requests }),
      lastReply: null,
      news,
      journal,
      failure: null,
      tools: [],
      seat: { channel, agent },
    })
    // `key` holds every value of the state.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, report, id, channel, agent])
  useEffect(() => () => report(id, null), [report, id])
  return null
}

/**
 * Follows a channel where others speak, whose work no seat the person may read tells: what they
 * wrote there and the person has not read.
 */
function ChannelWatcher(props: {
  readonly channel: string
  /** The Wicamarades of the person, whose own seats are counted. */
  readonly own: ReadonlySet<string>
  readonly me: string | null
  /** Whether the channel is the person's. */
  readonly mine: boolean
  readonly current: boolean
  readonly report: Rooms['report']
}) {
  const { channel, own, me, mine, current, report } = props
  const { items, journal, isLoading } = useConversation(channel)
  const account = useSeen()
  const seen = useSeenOf(journal)
  const said = useMemo(() => saidByOthers(items, { own, me, mine }), [items, own, me, mine])
  const ready = !isLoading && account !== null && me !== null
  const last = said.at(-1) ?? 0
  const missed = seen === null ? 0 : said.filter((place) => !isSeen(seen, place)).length
  const upTo = (place: number) => account?.mark({ journal, upTo: place, alone: [] })
  useEffect(() => {
    // What was said before the person came is no news.
    if (ready && seen === null) upTo(last)
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, seen, journal])
  useInSight(ready && current && missed > 0, last, () => upTo(last))
  const unread = current ? 0 : missed
  const id = `${channel}:others`
  useEffect(() => {
    if (!ready) return
    report(id, {
      presence: 'idle',
      crab: 'rest',
      doing: null,
      unread,
      requests: [],
      lastReply: null,
      news: [],
      journal,
      failure: null,
      tools: [],
      seat: { channel, agent: '' },
    })
  }, [ready, report, id, channel, unread, journal])
  useEffect(() => () => report(id, null), [report, id])
  return null
}

/** What programs and checks wait for, read again while the page is in sight and as it comes back. */
function useProgramsWaiting(): ProgramRequests {
  const requests = useResource((client) => client.requests())
  const { reload } = requests
  // What a check waits for shows at once, so that its person finds it as they come to answer.
  const checks = useChecksWaiting()
  useEffect(() => {
    if (checks !== '') void reload()
  }, [reload, checks])
  useEffect(() => {
    const read = () => {
      if (document.visibilityState === 'visible') void reload()
    }
    const timer = setInterval(read, PROGRAMS_MS)
    document.addEventListener('visibilitychange', read)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', read)
    }
  }, [reload])
  const all = requests.state === 'ready' ? requests.value.requests : undefined
  return useMemo(
    () => ({
      waiting: (all ?? []).filter(
        ({ caller }) => caller.startsWith('program:') || caller.startsWith('check:'),
      ),
      known: all !== undefined,
      reload: () => void reload(),
    }),
    [all, reload],
  )
}

/**
 * Follows every Wicamarade of the person. `currentRoom`: the conversation the person is in, whose
 * replies count as read.
 */
export function RoomsProvider(props: {
  readonly currentRoom: string | null
  readonly children: ReactNode
}) {
  const { agents } = useRooms()
  const { agents: ownAgents } = useAgents()
  const people = usePeople()
  const elsewhere = useSeatsElsewhere()
  const sheets = useSheets()
  const [states, setStates] = useState<ReadonlyMap<string, RoomState>>(new Map())
  // The rooms report together: with many Wicamarades, one drawing for each report that arrives at
  // the same time would make React give up after fifty.
  const reports = useRef(new Map<string, RoomState | null>())
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const report = useCallback((id: string, state: RoomState | null) => {
    reports.current.set(id, state)
    timer.current ??= setTimeout(() => {
      timer.current = null
      const arrived = reports.current
      reports.current = new Map()
      setStates((now) => {
        const next = new Map(now)
        for (const [room, said] of arrived)
          if (said === null) next.delete(room)
          else next.set(room, said)
        return next
      })
    })
  }, [])
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current)
      timer.current = null
    },
    [],
  )
  // The room the person is in follows first. A browser connects its streams to one server one after
  // the other, and the room shows nothing but a skeleton until its own stream answers, so with the
  // room last in the list, every other Wicamarade's stream would come before it.
  const all = [...agents].toSorted(
    (a, b) => Number(b.id === props.currentRoom) - Number(a.id === props.currentRoom),
  )
  const programs = useProgramsWaiting()
  const account = useAccountSeen()
  const channels = useChannelsForMe()
  const reading = useReadOnlyOrganizations()
  const reads = (organizationId: string | null | undefined) =>
    organizationId != null && reading.has(organizationId)
  // Someone who may not decide in a room of another person's is asked nothing there.
  const readsRoom = (id: string, organizationId: string | null | undefined) => {
    const level = people.rooms.get(id)?.level ?? null
    return level === null ? reads(organizationId) : level !== 'manage'
  }
  const own = useMemo(() => new Set(ownAgents.map(({ id }) => id)), [ownAgents])
  const held = useMemo(() => channels.filter((c) => c.held).map((c) => c.id), [channels])
  // What a Wicamarade asks in a channel makes it wait wherever its row, door or dot shows.
  // `t` changes with the language, in which it names where they ask.
  const t = useWords()
  const seen = useMemo(() => withSeatsWaiting(states, channels), [states, channels, t])
  const value = useMemo(
    () => ({ states: seen, held, report, programs, sheets }),
    [seen, held, report, programs, sheets],
  )
  return (
    <SeenContext value={account}>
      <RoomsContext value={value}>
        {all.map((agent) => (
          <Watcher
            key={agent.id}
            agent={agent}
            current={agent.id === props.currentRoom}
            reads={readsRoom(agent.id, agent.organizationId)}
            report={report}
          />
        ))}
        {channels.flatMap((channel) =>
          // The seat of someone else's Wicamarade is theirs to read.
          (channel.members ?? [])
            .filter((agent) => own.has(agent))
            .map((agent) => (
              <SeatWatcher
                key={seatId(channel.id, agent)}
                channel={channel.id}
                agent={agent}
                current={channel.id === props.currentRoom}
                // What a Wicamarade of the person asks is theirs to answer, whoever's the channel.
                reads={!people.rooms.get(channel.id)?.level && reads(channel.organizationId)}
                report={report}
              />
            )),
        )}
        {elsewhere.map(({ channel, agent }) => (
          <SeatWatcher
            key={seatId(channel, agent)}
            channel={channel}
            agent={agent}
            current={false}
            reads={false}
            report={report}
          />
        ))}
        {channels.map((channel) =>
          people.rooms.has(channel.id) ? (
            <ChannelWatcher
              key={channel.id}
              channel={channel.id}
              own={own}
              me={people.me?.id ?? null}
              mine={people.rooms.get(channel.id)?.level == null}
              current={channel.id === props.currentRoom}
              report={report}
            />
          ) : null,
        )}
        {props.children}
      </RoomsContext>
    </SeenContext>
  )
}

/** The channel as a row calls it. */
const asksIn = (channel: { readonly id: string; readonly title: string } | undefined): AsksIn =>
  channel === undefined
    ? { channel: null, title: say('rooms:otherChannel') }
    : { channel: channel.id, title: channel.title || say('common:untitled') }

/**
 * The states, where a Wicamarade that asks in a channel waits as it does for its own room, and one
 * that works in a channel works there too: its row and its door say what it does, wherever.
 */
export function withSeatsWaiting(
  states: ReadonlyMap<string, RoomState>,
  channels: readonly { readonly id: string; readonly title: string }[] = [],
): ReadonlyMap<string, RoomState> {
  /** The channel where each Wicamarade asks, the first one when it asks in several. */
  const asking = new Map<string, AsksIn>()
  /** What each Wicamarade does in a channel, the first one when it works in several. */
  const working = new Map<string, RoomState>()
  for (const state of states.values()) {
    if (state.seat === undefined) continue
    const { agent, channel } = state.seat
    if (state.requests.length > 0 && !asking.has(agent))
      asking.set(agent, asksIn(channels.find((c) => c.id === channel)))
    else if (state.presence === 'working' && !working.has(agent)) working.set(agent, state)
  }
  if (asking.size === 0 && working.size === 0) return states
  return new Map(
    [...states].map(([id, state]): [string, RoomState] => {
      if (state.seat !== undefined) return [id, state]
      const channel = asking.get(id)
      if (channel !== undefined && state.presence !== 'waiting')
        return [
          id,
          { ...state, presence: 'waiting', crab: 'waiting', doing: null, asksIn: channel },
        ]
      const there = working.get(id)
      // What it asks or does in its own room comes before what it does in a channel.
      return there !== undefined && state.presence === 'idle'
        ? [id, { ...state, presence: 'working', crab: there.crab, doing: there.doing }]
        : [id, state]
    }),
  )
}

/** What happens in the room of `id`, once its watcher saw it. */
export const useRoomState = (id: string): RoomState | undefined =>
  useContext(RoomsContext).states.get(id)

/** What happens in every room, by conversation. */
export const useRoomStates = (): ReadonlyMap<string, RoomState> => useContext(RoomsContext).states

/**
 * What waits for the person across every room: each request, and each Wicamarade stopped on a
 * failure. A reply not read yet does not wait for them: its room's row and door count it.
 */
export const waitingCount = (states: ReadonlyMap<string, RoomState>) =>
  [...states.values()].reduce(
    (sum, state) => sum + state.requests.length + (state.failure === null ? 0 : 1),
    0,
  )

/** The names of the tools used or asked for in any room. */
export const useToolsUsed = (): ReadonlySet<string> => {
  const states = useRoomStates()
  return useMemo(() => new Set([...states.values()].flatMap((state) => state.tools)), [states])
}

/**
 * What waits for the person in every room but `roomId`, the one they are in, which shows what its
 * own seats ask. `held`: the channels whose Wicamarades wait for the person to let them go on.
 */
export const waitingElsewhere = (
  states: ReadonlyMap<string, RoomState>,
  roomId: string | null,
  held: readonly string[] = [],
) =>
  waitingCount(
    new Map([...states].filter(([id, state]) => id !== roomId && state.seat?.channel !== roomId)),
  ) + held.filter((id) => id !== roomId).length

/** What waits from the programs the person connected. */
export const useProgramRequests = (): ProgramRequests => useContext(RoomsContext).programs

/** How many things wait for the person anywhere but in `roomId`, the room they are in. */
export function useWaitingCount(roomId: string | null = null): number {
  const { states, held, programs, sheets } = useContext(RoomsContext)
  const { asks } = usePeople()
  const banks = useBanks()
  const credit = banks.state === 'ready' ? creditAsks(banks.value).length : 0
  const accounts = useAccountRequests().requests.length
  const steps = sheets
    .filter(({ conversationId }) => conversationId !== roomId)
    .reduce((sum, { sheet }) => sum + sheet.steps.filter(isWaiting).length, 0)
  return (
    waitingElsewhere(states, roomId, held) +
    programs.waiting.length +
    asks.length +
    credit +
    accounts +
    steps
  )
}

/** How many replies the person has not read in a channel, whoever wrote them there. */
export const unreadIn = (states: ReadonlyMap<string, RoomState>, channelId: string): number =>
  [...states.values()].reduce(
    (sum, state) => sum + (state.seat?.channel === channelId ? state.unread : 0),
    0,
  )

/** The channels that wait for the person: a Wicamarade of one asks, or they all wait to go on. */
export function useWaitingChannels(): ReadonlySet<string> {
  const { states, held } = useContext(RoomsContext)
  return useMemo(
    () =>
      new Set([
        ...held,
        ...[...states.values()].flatMap((state) =>
          state.seat !== undefined && state.requests.length > 0 ? [state.seat.channel] : [],
        ),
      ]),
    [states, held],
  )
}
