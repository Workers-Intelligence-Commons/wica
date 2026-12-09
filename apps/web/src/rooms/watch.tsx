// What happens in every room, for the places that show it without being in the room: the presence
// dot and the live sentence of the sidebar, the doors and the requests of the hall, the count of
// the rail. One watcher follows each Wicamarade's conversation, through the client's shared
// streams, and reports what it sees.

import type { AgentRow } from '@workers-intelligence-commons/wica-client'
import { useAgents, useConversation } from '@workers-intelligence-commons/wica-react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react'
import { conversationView, type Entry } from '../conversation/view.ts'
import { type Presence, presenceOf } from './presence.ts'
import { markSeen, seenReplies, unreadOf } from './unread.ts'

/** An entry that waits for the person: a permission to give, or a question to answer. */
export type Request = Extract<Entry, { type: 'approval' | 'question' | 'server-question' }>

export type RoomState = {
  readonly presence: Presence
  /** What the Wicamarade does now, as the live line says it; `null` while it does not work. */
  readonly doing: string | null
  readonly unread: number
  readonly requests: readonly Request[]
  /** The newest reply, for the hall to show when it was not read. */
  readonly lastReply: { readonly key: string; readonly text: string } | null
  /** The failure the Wicamarade stopped on until the person resumes it, as the model wrote it. */
  readonly failure: string | null
}

type Rooms = {
  readonly states: ReadonlyMap<string, RoomState>
  readonly report: (id: string, state: RoomState | null) => void
}

const RoomsContext = createContext<Rooms>({ states: new Map(), report: () => {} })

const isRequest = (entry: Entry): entry is Request =>
  entry.type === 'approval' || entry.type === 'question' || entry.type === 'server-question'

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
    doing: view.doing,
    unread: unreadOf(replies.length, seen),
    requests: view.entries.filter(isRequest),
    lastReply: last && last.type === 'assistant' ? { key: last.key, text: last.text } : null,
    failure: failed?.type === 'failure' ? failed.text : null,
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
  const key = JSON.stringify([state.presence, state.doing, unread, state.requests, state.lastReply])
  useEffect(() => {
    if (!ready) return
    report(agent.id, { ...state, unread })
    // `key` holds every value of the state.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ready, report, agent.id])
  useEffect(() => () => report(agent.id, null), [report, agent.id])
  return null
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
  const report = useCallback((id: string, state: RoomState | null) => {
    setStates((now) => {
      const next = new Map(now)
      if (state === null) next.delete(id)
      else next.set(id, state)
      return next
    })
  }, [])
  const all = [...agents, ...[...children.values()].flat()]
  const value = useMemo(() => ({ states, report }), [states, report])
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

/** What waits for the person in every room but `roomId`, the one they are in. */
export const waitingElsewhere = (states: ReadonlyMap<string, RoomState>, roomId: string | null) =>
  waitingCount(new Map([...states].filter(([id]) => id !== roomId)))
