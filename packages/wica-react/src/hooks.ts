import type {
  AgentRow,
  ClientFailure,
  Item,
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

/** The person's agents, kept current from their index stream. */
export function useAgents(): AgentsState {
  const client = useWicaClient()
  const person = usePerson()
  // The hook follows the collection the function returns, which the client keeps one of per
  // stream, so a new person or client gives it a new one.
  const query = useLiveQuery(() => (person === null ? undefined : client.agents(person)))
  const rows = query.data
  return useMemo(() => {
    const all = [...(rows ?? [])].toSorted(byCreation)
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

/** An agent's conversation, kept current, with the text the model writes as it writes it. */
export function useConversation(agentId: string): ConversationState {
  const client = useWicaClient()
  const query = useLiveQuery(() => client.conversation(agentId))
  const store = useMemo(() => streamStore(client.conversationStream(agentId)), [client, agentId])
  const stream = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot)
  const rows = query.data
  const items = useMemo(
    () => [...(rows ?? [])].toSorted((a, b) => a.seq - b.seq).map((row) => row.item),
    [rows],
  )
  return { ...stream, items, isLoading: query.isLoading }
}

/**
 * Sends the person's messages to an agent: text, with the reasoning level and the model the person
 * chose in the composer; without a model, the agent keeps the one it has.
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
