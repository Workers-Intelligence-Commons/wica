// The conversations of a store with what each one's Wicamarade is given (ADR 0084): the store keeps
// the conversation, and the grants keep what it has.

import type { AgentStore, Conversation, ConversationChange } from '../agents/port.ts'
import { EVERY_GRANT, type Grants, NO_GRANT } from '../authz/port.ts'
import { ok, type Result } from '../result.ts'
import type { GrantFailure, GrantStore } from './port.ts'

/** Whose grants a conversation uses: its own Wicamarade's, or for a seat the one that sits there. */
const holderOf = ({ id, agent, place }: Conversation): string | null =>
  place?.kind === 'seat' ? place.agent : agent === 'channel' ? null : id

/**
 * `store`, whose conversations say what their Wicamarade has. A conversation without one has
 * everything its person may use, unless who started it has less, and a channel, which runs nothing
 * itself, has nothing.
 */
export function withGrants(store: AgentStore, grants: GrantStore): AgentStore {
  async function given<C extends readonly Conversation[]>(
    conversations: C,
  ): Promise<Result<C, GrantFailure>> {
    const holders = [...new Set(conversations.flatMap((it) => holderOf(it) ?? []))]
    const held = holders.length === 0 ? ok(new Map<string, Grants>()) : await grants.of(holders)
    if (!held.ok) return held
    return ok(
      conversations.map((it) => {
        const holder = holderOf(it)
        const has = holder === null ? undefined : held.value.get(holder)
        return { ...it, grants: has ?? (it.agent === null ? EVERY_GRANT : NO_GRANT) }
      }) as unknown as C,
    )
  }
  const all = async <F extends { readonly _tag: string }>(
    found: Result<readonly Conversation[], F>,
  ) => (found.ok ? given(found.value) : found)
  const one = async <F extends { readonly _tag: string }>(
    found: Result<Conversation, F>,
  ): Promise<Result<Conversation, F | GrantFailure>> => {
    if (!found.ok) return found
    const [has] = [await given([found.value] as const)]
    return has.ok ? ok(has.value[0]) : has
  }
  const maybe = async <F extends { readonly _tag: string }>(
    found: Result<Conversation | null, F>,
  ): Promise<Result<Conversation | null, F | GrantFailure>> =>
    found.ok && found.value !== null ? one(ok(found.value)) : found
  const keep = async (
    id: string,
    wanted: Grants,
    accepts?: ConversationChange['accepts'],
  ): Promise<Result<void, GrantFailure>> => {
    const kept = await grants.set(id, wanted, accepts)
    return kept.ok || kept.failure._tag === 'StorageUnavailable'
      ? (kept as Result<void, GrantFailure>)
      : { ok: false, failure: { _tag: 'StorageUnavailable', cause: 'what is given is gone' } }
  }

  return {
    ...store,
    async createConversation(conversation, first) {
      const { id, owner, agent, grants: wanted } = conversation
      if (agent !== 'agent' && (agent !== null || wanted === EVERY_GRANT))
        return one(await store.createConversation(conversation, first))
      // What it has is there before it is, so that it never acts with more.
      const room = await store.openRoom(id, owner)
      if (!room.ok) return room
      const kept = await keep(id, wanted)
      if (!kept.ok) return kept
      return one(await store.createConversation(conversation, first))
    },
    conversation: async (id) => maybe(await store.conversation(id)),
    agentsOf: async (...args) => all(await store.agentsOf(...args)),
    seatsOf: async (...args) => all(await store.seatsOf(...args)),
    channelsWith: async (...args) => all(await store.channelsWith(...args)),
    async updateConversation(id, { grants: wanted, accepts, ...change }) {
      if (wanted !== undefined) {
        const kept = await keep(id, wanted, accepts)
        if (!kept.ok) return kept
      }
      return one(await store.updateConversation(id, change))
    },
    agentByWebhook: async (token) => maybe(await store.agentByWebhook(token)),
    searchConversations: async (...args) => all(await store.searchConversations(...args)),
    trash: async (...args) => one(await store.trash(...args)),
    trashedBefore: async (...args) => all(await store.trashedBefore(...args)),
  }
}
