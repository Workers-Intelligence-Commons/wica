import type {
  AgentRow,
  AgentView,
  ClientFailure,
  ConversationRow,
  ConversationView,
  Item,
  NewAgentBody,
  ReasoningLevel,
  Session,
} from '@workers-intelligence-commons/wica-client'
import { useLiveQuery } from '@tanstack/react-db'
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { type ActionState, useAction } from './action.ts'
import { useWicaClient } from './context.ts'
import { type StreamSnapshot, streamStore } from './stream.ts'

export type SessionState =
  | { readonly state: 'loading' }
  | { readonly state: 'ready'; readonly session: Session }
  | { readonly state: 'failed'; readonly failure: ClientFailure }

/** Who the interface acts as, asked once per client. */
export function useSession(): SessionState {
  const client = useWicaClient()
  const [state, setState] = useState<SessionState>({ state: 'loading' })
  useEffect(() => {
    let current = true
    void client.session().then((result) => {
      if (!current) return
      setState(
        result.ok
          ? { state: 'ready', session: result.value }
          : { state: 'failed', failure: result.failure },
      )
    })
    return () => {
      current = false
    }
  }, [client])
  return state
}

/** The person whose index the hooks read, once the session is known. */
function usePerson(): string | null {
  const session = useSession()
  return session.state === 'ready' && session.session.kind === 'person'
    ? session.session.personId
    : null
}

export type AgentsState = {
  /** The person's agents, oldest first, without the sub-agents. */
  readonly agents: readonly AgentRow[]
  /** The sub-agents each agent started, by the identifier of their parent. */
  readonly children: ReadonlyMap<string, readonly AgentRow[]>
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
    const all = [...(rows ?? [])].filter(kept).toSorted(byCreation)
    const children = new Map<string, AgentRow[]>()
    for (const row of all) {
      if (row.parentId === null) continue
      children.set(row.parentId, [...(children.get(row.parentId) ?? []), row])
    }
    return {
      agents: all.filter((row) => row.kind === 'agent'),
      children,
      isLoading: person === null || query.isLoading,
    }
  }, [rows, person, query.isLoading])
}

export type ConversationState = StreamSnapshot & {
  /** The conversation's items, in journal order. */
  readonly items: readonly Item[]
  readonly isLoading: boolean
}

/**
 * The journal a conversation shows now, as its person's index names it: a rewrite by the person
 * (ADR 0033) moves it to a new one, which the hooks follow without a change of page.
 */
export function useJournal(conversationId: string): string {
  const client = useWicaClient()
  const owner = useOwner()
  const agents = useLiveQuery(() => (owner === null ? undefined : client.agents(owner)))
  const others = useLiveQuery(() => (owner === null ? undefined : client.conversations(owner)))
  const rows: readonly { readonly id: string; readonly journal?: string }[] = [
    ...(agents.data ?? []),
    ...(others.data ?? []),
  ]
  return rows.find((row) => row.id === conversationId)?.journal ?? conversationId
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
  return { ...stream, items, isLoading: query.isLoading }
}

/**
 * Sends the person's messages to a conversation, with an agent or none: text, with the reasoning
 * level and the model the person chose in the composer; without a model, the conversation keeps
 * the one it has.
 */
export function useSend(
  agentId: string,
): ActionState<
  { readonly id: string },
  [text: string, reasoning?: ReasoningLevel, model?: string]
> {
  const client = useWicaClient()
  const send = useCallback(
    (text: string, reasoning?: ReasoningLevel, model?: string) =>
      client.send(agentId, {
        parts: [{ type: 'text', text }],
        ...(reasoning === undefined ? {} : { reasoning }),
        ...(model === undefined ? {} : { model }),
      }),
    [client, agentId],
  )
  return useAction(send)
}

/**
 * Whose index the conversations hook reads: a person's, or a guest's, whose conversations live
 * under an owner id of its own.
 */
function useOwner(): string | null {
  const session = useSession()
  if (session.state !== 'ready') return null
  const { session: who } = session
  return who.kind === 'person' ? who.personId : `guest:${who.guestId}`
}

export type ConversationsState = {
  /** The conversations without agent out of the trash, newest first. */

  readonly conversations: readonly ConversationRow[]
  readonly isLoading: boolean
}

/** The conversations without agent of the person or the guest, kept current from their index. */
export function useConversations(): ConversationsState {
  const client = useWicaClient()
  const owner = useOwner()
  const query = useLiveQuery(() => (owner === null ? undefined : client.conversations(owner)))
  const rows = query.data
  return useMemo(
    () => ({
      conversations: [...(rows ?? [])]
        .filter(kept)
        .toSorted((a, b) => b.createdAt.localeCompare(a.createdAt)),
      isLoading: owner === null || query.isLoading,
    }),
    [rows, owner, query.isLoading],
  )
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
  [itemId: string, text: string, model?: string, reasoning?: ReasoningLevel]
> {
  const client = useWicaClient()
  const edit = useCallback(
    (itemId: string, text: string, model?: string, reasoning?: ReasoningLevel) =>
      client.edit(conversationId, {
        itemId,
        parts: [{ type: 'text', text }],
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
