import type {
  Part,
  SendBody,
  AgentRow,
  BranchRecord,
  AgentView,
  ChannelRow,
  ConversationRow,
  ConversationView,
  Item,
  NewAgentBody,
  CheckRow,
  SheetRow,
  TimerRow,
  ReasoningLevel,
  SeenRow,
  ThingView,
} from '@workers-intelligence-commons/wica-client'
import { isPassing } from '@workers-intelligence-commons/wica-client'
import { useLiveQuery } from '@tanstack/react-db'
import { useCallback, useMemo, useSyncExternalStore } from 'react'
import { type ActionState, useAction } from './action.ts'
import { useAround } from './around.ts'
import { useWicaClient } from './context.ts'
import { useSession } from './session.ts'
import { type StreamSnapshot, streamStore } from './stream.ts'

/** Whose index the hooks read, a person's or a guest's, once the session is known. */
function usePerson(): string | null {
  const session = useSession()
  return session.state === 'ready' ? session.session.personId : null
}

export type AgentsState = {
  /** The person's agents, oldest first, whoever made them (ADR 0057). */
  readonly agents: readonly AgentRow[]
  /** The name of an agent of the person, by its identifier. */
  readonly nameOf: (id: string) => string | undefined
  readonly isLoading: boolean
}

const byCreation = (a: AgentRow, b: AgentRow) => a.createdAt.localeCompare(b.createdAt)

/** Whether the row is out of the trash: the index keeps the trash's rows until they are erased. */
const kept = (row: { readonly deletedAt?: string | null }) => (row.deletedAt ?? null) === null

/** The person's agents out of the trash, kept current from their index stream. */
export function useAgents(): AgentsState {
  const client = useWicaClient()
  const person = usePerson()
  // The hook follows the collection the function returns, which the client keeps one of per
  // stream, so a new person or client gives it a new one.
  const query = useLiveQuery(() => (person === null ? undefined : client.agents(person)))
  const rows = query.data
  return useMemo(() => {
    const agents = [...(rows ?? [])].filter(kept).toSorted(byCreation)
    const names = new Map(agents.map((row) => [row.id, row.name]))
    return {
      nameOf: (id) => names.get(id),
      agents,
      isLoading: person === null || query.isLoading,
    }
  }, [rows, person, query.isLoading])
}

export type ChannelsState = {
  /** The person's channels out of the trash, oldest first, conversations of two agents included. */
  readonly channels: readonly ChannelRow[]
  readonly isLoading: boolean
}

/** The person's channels (ADR 0057), kept current from their index stream. */
export function useChannels(): ChannelsState {
  const client = useWicaClient()
  const person = usePerson()
  const query = useLiveQuery(() => (person === null ? undefined : client.channels(person)))
  const rows = query.data
  return useMemo(
    () => ({
      channels: [...(rows ?? [])]
        .filter(kept)
        .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
      isLoading: person === null || query.isLoading,
    }),
    [rows, person, query.isLoading],
  )
}

/**
 * The channels of other people, unknown to the person, where Wicamarades of theirs sit: what these
 * ask there waits for the person all the same (ADR 0086).
 */
export function useSeatsElsewhere(): readonly {
  readonly channel: string
  readonly agent: string
}[] {
  const client = useWicaClient()
  const person = usePerson()
  const { around } = useAround()
  const seats = useLiveQuery(() => (person === null ? undefined : client.seats(person)))
  const own = useLiveQuery(() => (person === null ? undefined : client.channels(person)))
  const agents = useLiveQuery(() => (person === null ? undefined : client.agents(person)))
  return useMemo(() => {
    // Before Wica said which channels the person has, none is known to be another's.
    if (around === null || own.isLoading) return []
    const known = new Set([
      ...[...(own.data ?? [])].map(({ id }) => id),
      ...around.rooms.map(({ id }) => id),
    ])
    const mine = [...(agents.data ?? [])].filter(kept).map(({ id }) => id)
    return [...(seats.data ?? [])].flatMap(({ id }) => {
      const agent = mine.find((it) => id.endsWith(`:${it}`))
      const channel = agent === undefined ? '' : id.slice(0, -agent.length - 1)
      return agent === undefined || known.has(channel) ? [] : [{ channel, agent }]
    })
  }, [seats.data, own.data, own.isLoading, agents.data, around])
}

/** What the person has seen on whichever device (ADR 0075), kept current from their index. */
export function useSeenRows(): {
  /** Whose rows they are; `null` before the session is known. */
  readonly person: string | null
  readonly rows: readonly SeenRow[]
  readonly isLoading: boolean
} {
  const client = useWicaClient()
  const person = usePerson()
  const query = useLiveQuery(() => (person === null ? undefined : client.seen(person)))
  const rows = query.data
  return useMemo(
    () => ({ person, rows: [...(rows ?? [])], isLoading: person === null || query.isLoading }),
    [rows, person, query.isLoading],
  )
}

const NOTHING: readonly never[] = []

/** What `rows` holds of an agent, in the order of `by`; the same empty list when there is nothing. */
const useOwn = <Row extends { readonly agentId: string; readonly id: string }>(
  rows: Iterable<Row> | undefined,
  agentId: string,
  by: (row: Row) => string,
): readonly Row[] =>
  useMemo(() => {
    const own = [...(rows ?? [])].filter((row) => row.agentId === agentId)
    return own.length === 0
      ? NOTHING
      : own.toSorted((a, b) => by(a).localeCompare(by(b)) || a.id.localeCompare(b.id))
  }, [rows, agentId, by])

const moment = (row: TimerRow) => row.nextAt
const words = (row: CheckRow) => row.note

/**
 * The timers of an agent that wait, in its conversations and in its channels, the next one first,
 * kept current from the person's index stream.
 */
export function usePlanned(agentId: string): readonly TimerRow[] {
  const client = useWicaClient()
  const person = usePerson()
  const query = useLiveQuery(() => (person === null ? undefined : client.planned(person)))
  return useOwn<TimerRow>(query.data, agentId, moment)
}

/** What an agent watches for with a script (ADR 0076), in the same places and kept current alike. */
export function useWatching(agentId: string): readonly CheckRow[] {
  const client = useWicaClient()
  const person = usePerson()
  const query = useLiveQuery(() => (person === null ? undefined : client.watching(person)))
  return useOwn<CheckRow>(query.data, agentId, words)
}

/** The sheet of a long errand on the wall of each of the person's rooms (ADR 0102), kept current. */
export function useSheets(): readonly SheetRow[] {
  const client = useWicaClient()
  const person = usePerson()
  const query = useLiveQuery(() => (person === null ? undefined : client.sheets(person)))
  return query.data ?? NO_SHEETS
}
const NO_SHEETS: readonly SheetRow[] = []

/**
 * The checks of every agent that wait for the person, by name in one text, which changes as soon as
 * one starts or stops waiting.
 */
export function useChecksWaiting(): string {
  const client = useWicaClient()
  const person = usePerson()
  const query = useLiveQuery(() => (person === null ? undefined : client.watching(person)))
  return useMemo(
    () =>
      [...(query.data ?? [])]
        .flatMap((row) => (row.state === 'waiting' ? [`${row.conversationId}/${row.id}`] : []))
        .toSorted()
        .join(),
    [query.data],
  )
}

export type ConversationState = StreamSnapshot & {
  /** The journal the items are of. */
  readonly journal: string
  /** The conversation's items, in journal order. */
  readonly items: readonly Item[]
  readonly isLoading: boolean
}

/**
 * The journal a conversation shows now, as its person's index names it: a rewrite by the person
 * (ADR 0033) moves it to a new one, which the hooks follow without a change of page.
 */
export function useJournal(conversationId: string): string {
  return useThread(conversationId).journal
}

export type ThreadState = {
  /** The journal the conversation shows now. */
  readonly journal: string
  /** The journals of the earlier conversations of its thread, oldest first (ADR 0057). */
  readonly earlier: readonly string[]
  /** The branches of the conversation it shows now (ADR 0061). */
  readonly branches: readonly BranchRecord[]
}

/** Where a conversation's thread stands, as its person's index says, kept current. */
export function useThread(conversationId: string): ThreadState {
  const client = useWicaClient()
  const { around } = useAround()
  const owner = usePerson()
  const agents = useLiveQuery(() => (owner === null ? undefined : client.agents(owner)))
  const others = useLiveQuery(() => (owner === null ? undefined : client.conversations(owner)))
  const channels = useLiveQuery(() => (owner === null ? undefined : client.channels(owner)))
  const seats = useLiveQuery(() => (owner === null ? undefined : client.seats(owner)))
  const row: ThreadRow | undefined = [
    ...(agents.data ?? []),
    ...(others.data ?? []),
    ...(channels.data ?? []),
    ...(seats.data ?? []),
    // What someone shares with the person is in no list of theirs.
    ...(around?.rooms.flatMap(({ room }) => room ?? []) ?? []),
  ].find((found) => found.id === conversationId)
  const journal = row?.journal ?? conversationId
  const earlier = row?.earlier
  const branches = row?.branches
  return useMemo(
    () => ({ journal, earlier: earlier ?? [], branches: branches ?? [] }),
    [journal, earlier, branches],
  )
}

type ThreadRow = {
  readonly id: string
  readonly journal?: string
  readonly earlier?: readonly string[]
  readonly branches?: readonly BranchRecord[]
}

/** The items of one journal, such as an earlier conversation of a thread, in journal order. */
export function useJournalItems(journal: string): {
  readonly items: readonly Item[]
  readonly isLoading: boolean
} {
  const client = useWicaClient()
  const query = useLiveQuery(() => client.conversation(journal))
  const rows = query.data
  const items = useMemo(
    () => [...(rows ?? [])].toSorted((a, b) => a.seq - b.seq).map((row) => row.item),
    [rows],
  )
  return { items, isLoading: query.isLoading }
}

/**
 * A conversation, kept current, with the text the model writes as it writes it: the items of the
 * journal it shows now.
 */
export function useConversation(conversationId: string): ConversationState {
  const client = useWicaClient()
  const journal = useJournal(conversationId)
  const query = useLiveQuery(() => client.conversation(journal))
  const store = useMemo(() => streamStore(client.conversationStream(journal)), [client, journal])
  const stream = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const rows = query.data
  const items = useMemo(
    () => [...(rows ?? [])].toSorted((a, b) => a.seq - b.seq).map((row) => row.item),
    [rows],
  )
  return { ...stream, journal, items, isLoading: query.isLoading }
}

/**
 * Sends the person's messages to a conversation, with an agent or none: text, with the reasoning
 * level and the model the person chose in the composer; without a model, the conversation keeps
 * the one it has.
 */
/** The parts of a message: its files, then its words when there are any. */
export const messageParts = (text: string, files: readonly Part[]): Part[] => [
  ...files,
  ...(text.trim() === '' ? [] : [{ type: 'text' as const, text }]),
]

/**
 * How a message is known before it leaves: under which identifier and as whose, and what keeps it
 * when Wica does not say that it took it (ADR 0105). `keep` says whether it did, and the message
 * then waits.
 */
export type KeptMessage = {
  readonly id: string
  /** It was sent under `id` before, and may have arrived. */
  readonly again?: true
  readonly as: string
  /** The last items on the screen as it was written, for a try that comes later. */
  readonly seen: readonly string[]
  readonly keep: () => boolean
}

export function useSend(
  agentId: string,
): ActionState<
  { readonly id: string; readonly waits?: true },
  [
    text: string,
    reasoning?: ReasoningLevel,
    model?: string,
    answers?: SendBody['answers'],
    files?: readonly Part[],
    known?: KeptMessage,
  ]
> {
  const client = useWicaClient()
  const send = useCallback(
    async (
      text: string,
      reasoning?: ReasoningLevel,
      model?: string,
      answers?: SendBody['answers'],
      files: readonly Part[] = [],
      known?: KeptMessage,
    ) => {
      const sent = await client.send(
        agentId,
        {
          parts: messageParts(text, files),
          ...(reasoning === undefined ? {} : { reasoning }),
          ...(model === undefined ? {} : { model }),
          ...(answers === undefined ? {} : { answers }),
          ...(known === undefined ? {} : { id: known.id, as: known.as }),
          ...(known?.again ? { again: known.again } : {}),
        },
        known?.seen,
      )
      return known !== undefined && !sent.ok && isPassing(sent.failure) && known.keep()
        ? { ok: true as const, value: { id: known.id, waits: true as const } }
        : sent
    },
    [client, agentId],
  )
  return useAction(send)
}

export type ConversationsState = {
  /**
   * The conversations without agent out of the trash, newest first, but those led by a crab of
   * Wica, which their own pages show.
   */
  readonly conversations: readonly ConversationRow[]
  /** The conversation in which the house crab sets Wica up with the person, once it began. */
  readonly house: ConversationRow | null
  /** Those in which the person makes a new agent (ADR 0074), which their own page alone shows. */
  readonly newcomers: readonly ConversationRow[]
  readonly isLoading: boolean
}

/** The conversations without agent of the person or the guest, kept current from their index. */
export function useConversations(): ConversationsState {
  const client = useWicaClient()
  const owner = usePerson()
  const query = useLiveQuery(() => (owner === null ? undefined : client.conversations(owner)))
  const rows = query.data
  return useMemo(() => {
    const live = [...(rows ?? [])].filter(kept)
    return {
      conversations: live
        .filter((row) => row.house !== true && row.newcomer === undefined)
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)),
      house: live.find((row) => row.house === true) ?? null,
      newcomers: live.filter((row) => row.newcomer !== undefined),
      isLoading: owner === null || query.isLoading,
    }
  }, [rows, owner, query.isLoading])
}

/**
 * Edits an earlier message of the person in a conversation (ADR 0033): the conversation goes on
 * from the edited message, answered by the model chosen in the composer, and `useConversation`
 * shows it once Wica rewrote it.
 */
export function useEdit(
  conversationId: string,
): ActionState<
  ConversationView,
  [
    itemId: string,
    text: string,
    model?: string,
    reasoning?: ReasoningLevel,
    files?: readonly Part[],
  ]
> {
  const client = useWicaClient()
  const edit = useCallback(
    (
      itemId: string,
      text: string,
      model?: string,
      reasoning?: ReasoningLevel,
      files: readonly Part[] = [],
    ) =>
      client.edit(conversationId, {
        itemId,
        parts: messageParts(text, files),
        ...(model === undefined ? {} : { model }),
        ...(reasoning === undefined ? {} : { reasoning }),
      }),
    [client, conversationId],
  )
  return useAction(edit)
}

/**
 * Makes a reply of a conversation again (ADR 0033): the conversation goes on from the message the
 * reply answers, which is answered again.
 */
export function useRegenerate(
  conversationId: string,
): ActionState<ConversationView, [itemId: string, model?: string, reasoning?: ReasoningLevel]> {
  const client = useWicaClient()
  const regenerate = useCallback(
    (itemId: string, model?: string, reasoning?: ReasoningLevel) =>
      client.regenerate(conversationId, {
        itemId,
        ...(model === undefined ? {} : { model }),
        ...(reasoning === undefined ? {} : { reasoning }),
      }),
    [client, conversationId],
  )
  return useAction(regenerate)
}

export type ShelfState = {
  /** What is on the shelf, the oldest first. */
  readonly things: readonly ThingView[]
  /** What was taken off and can be put back, the latest first. */
  readonly taken: readonly ThingView[]
  readonly isLoading: boolean
}

/** The shelf of a room (ADR 0073), kept current; `null` reads none. */
export function useShelf(room: string | null): ShelfState {
  const client = useWicaClient()
  const query = useLiveQuery(() => (room === null ? undefined : client.shelf(room)))
  const rows = query.data
  return useMemo(() => {
    const all = [...(rows ?? [])]
    return {
      things: all
        .filter(({ takenAt }) => takenAt === null)
        .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
      taken: all
        .filter(({ takenAt }) => takenAt !== null)
        .toSorted((a, b) => (b.takenAt ?? '').localeCompare(a.takenAt ?? '')),
      isLoading: room !== null && query.isLoading,
    }
  }, [rows, room, query.isLoading])
}

/** Gives a conversation without agent an agent, whose own conversation goes on from it. */
export function useGiveAgent(
  conversationId: string,
): ActionState<AgentView, [agent: NewAgentBody]> {
  const client = useWicaClient()
  const give = useCallback(
    (agent: NewAgentBody) => client.giveAgent(conversationId, agent),
    [client, conversationId],
  )
  return useAction(give)
}
