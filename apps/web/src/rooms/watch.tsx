// What happens in every room, for the places that show it without being in the room: the presence
// dot and the live sentence of the sidebar, the doors and the requests of the hall, the count of
// the rail. One watcher follows each Wicamarade's conversation, through the client's shared
// streams, and reports what it sees.

import type { AgentRow, RequestView } from '@workers-intelligence-commons/wica-client'
import { useAgents, useConversation, useResource } from '@workers-intelligence-commons/wica-react'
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
import { awaitingWords } from '../conversation/another.ts'
import { conversationView, isRequest, type Request } from '../conversation/view.ts'
import { crabStateOf, type State } from './crab-state.ts'
import { type Presence, presenceOf } from './presence.ts'
import { markSeen, seenReplies, unreadOf } from './unread.ts'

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
  /** The failure the Wicamarade stopped on until the person resumes it, as the model wrote it. */
  readonly failure: string | null
  /** The names of the tools it called or asks to call, which a rule of the approvals can name. */
  readonly tools: readonly string[]
}

type Rooms = {
  readonly states: ReadonlyMap<string, RoomState>
  readonly report: (id: string, state: RoomState | null) => void
  readonly programs: ProgramRequests
}

/** What the programs the person connected wait for, which no room shows. */
export type ProgramRequests = {
  readonly waiting: readonly RequestView[]
  readonly reload: () => void
}

const NO_PROGRAM: ProgramRequests = { waiting: [], reload: () => {} }

/** How often Wica is asked what the programs wait for: no stream tells it. */
const PROGRAMS_MS = 15_000

const RoomsContext = createContext<Rooms>({
  states: new Map(),
  report: () => {},
  programs: NO_PROGRAM,
})

/** What the rooms show from one conversation, with `seen` replies read. */
export function roomStateOf(
  view: ReturnType<typeof conversationView>,
  stopped: boolean,
  seen: number | null,
): RoomState & { readonly replies: number } {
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
    unread: unreadOf(replies.length, seen),
    requests: view.entries.filter(isRequest),
    lastReply: last && last.type === 'assistant' ? { key: last.key, text: last.text } : null,
    failure: failed?.type === 'failure' ? failed.text : null,
    tools: [
      ...new Set(
        view.entries.flatMap((e) => (e.type === 'tool' || e.type === 'approval' ? [e.tool] : [])),
      ),
    ],
    replies: replies.length,
  }
}

function Watcher(props: {
  readonly agent: AgentRow
  readonly current: boolean
  readonly report: Rooms['report']
}) {
  const { agent, current, report } = props
  const conversation = useConversation(agent.id)
  const view = useMemo(
    () => conversationView(conversation.items, conversation.live),
    [conversation.items, conversation.live],
  )
  const ready = !conversation.isLoading
  const { replies, ...state } = roomStateOf(view, agent.stopped, seenReplies(agent.id))
  // The person reads the replies of the room they are in; a room never counted starts read.
  useEffect(() => {
    if (ready && (current || seenReplies(agent.id) === null)) markSeen(agent.id, replies)
  }, [ready, current, agent.id, replies])
  const unread = current ? 0 : state.unread
  const key = JSON.stringify([
    state.presence,
    state.crab,
    state.doing,
    unread,
    state.requests,
    state.lastReply,
    state.failure,
    state.tools,
  ])
  useEffect(() => {
    if (!ready) return
    report(agent.id, { ...state, unread })
    // `key` holds every value of the state.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, report, agent.id])
  useEffect(() => () => report(agent.id, null), [report, agent.id])
  return null
}

/** What the programs wait for, read again while the page is in sight and as it comes back. */
function useProgramsWaiting(): ProgramRequests {
  const requests = useResource((client) => client.requests())
  const { reload } = requests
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
      waiting: (all ?? []).filter(({ caller }) => caller.startsWith('program:')),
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
  const { agents, children } = useAgents()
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
  const all = [...agents, ...[...children.values()].flat()].toSorted(
    (a, b) => Number(b.id === props.currentRoom) - Number(a.id === props.currentRoom),
  )
  const programs = useProgramsWaiting()
  const value = useMemo(() => ({ states, report, programs }), [states, report, programs])
  return (
    <RoomsContext value={value}>
      {all.map((agent) => (
        <Watcher
          key={agent.id}
          agent={agent}
          current={agent.id === props.currentRoom}
          report={report}
        />
      ))}
      {props.children}
    </RoomsContext>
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

/** What waits for the person in every room but `roomId`, the one they are in. */
export const waitingElsewhere = (states: ReadonlyMap<string, RoomState>, roomId: string | null) =>
  waitingCount(new Map([...states].filter(([id]) => id !== roomId)))

/** What waits from the programs the person connected. */
export const useProgramRequests = (): ProgramRequests => useContext(RoomsContext).programs

/** How many things wait for the person anywhere but in `roomId`, the room they are in. */
export function useWaitingCount(roomId: string | null = null): number {
  const { states, programs } = useContext(RoomsContext)
  return waitingElsewhere(states, roomId) + programs.waiting.length
}
