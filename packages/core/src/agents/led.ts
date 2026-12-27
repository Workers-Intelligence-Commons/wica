// What a conversation led by a crab of Wica needs before any model speaks there: the conversation of
// setup (`house.ts`) and the one that makes a new agent (`newcomer.ts`). Wica makes the
// conversation, opens its journal, and says there, once each, the words it wrote in advance. Every
// step done again, or by two pages at once, keeps what is there.

import type { Item, Meta, PromiseJournal } from '@workers-intelligence-commons/harness'
import { fail, ok, type Result } from '../result.ts'
import { type AgentFailure, type AgentStore, type Conversation, currentJournal } from './port.ts'

export type LedDeps = {
  readonly store: Pick<AgentStore, 'conversation' | 'createConversation'>
  readonly journal: Pick<PromiseJournal, 'read' | 'append'>
  /**
   * Opens the conversation's journal with its instructions and tools and `note`, for the model
   * alone; done again, it keeps what is there.
   */
  readonly open: (conversation: Conversation, note: string) => Promise<void>
  /** Whether a model that may answer the conversation answers it now. */
  readonly talks: (conversation: Conversation) => Promise<boolean>
  /** Makes the conversation work and spend for `organizationId`, or for the person. */
  readonly workFor: (
    conversation: Conversation,
    organizationId: string | null,
  ) => Promise<Result<Conversation, AgentFailure>>
  readonly now: () => Date
  readonly newId: () => string
}

/** Words Wica wrote in advance, and the meta that tells them from any other text. */
export type Written = { readonly text: string; readonly meta: Meta }

export type Led = {
  /** The items of the conversation's journal, none before it is opened. */
  readonly read: (conversation: Conversation) => Promise<Result<readonly Item[], AgentFailure>>
  /** The conversation `conversation` describes, made when it is not there yet. */
  readonly made: (conversation: Conversation) => Promise<Result<Conversation, AgentFailure>>
  /** The items of its journal, opened with `note` when it was empty. */
  readonly opened: (
    conversation: Conversation,
    note: string,
  ) => Promise<Result<readonly Item[], AgentFailure>>
  /** Adds `words` after `items`, unless `isSaid` finds them there. */
  readonly say: (
    conversation: Conversation,
    items: readonly Item[],
    words: Written,
    isSaid: (item: Item) => boolean,
  ) => Promise<Result<readonly Item[], AgentFailure>>
}

export function ledConversations(deps: LedDeps): Led {
  const read = async (journal: string): Promise<Result<readonly Item[], AgentFailure>> => {
    const items = await deps.journal.read(journal).catch((cause: unknown) => cause)
    return Array.isArray(items)
      ? ok(items as readonly Item[])
      : fail({ _tag: 'StorageUnavailable', cause: items })
  }
  return {
    read: (conversation) => read(currentJournal(conversation)),
    async made(conversation) {
      const { id } = conversation
      const found = await deps.store.conversation(id)
      if (!found.ok) return found
      if (found.value !== null) return ok(found.value)
      const created = await deps.store.createConversation(conversation)
      if (created.ok) return created
      // Another page may have made it first.
      const again = await deps.store.conversation(id)
      if (!again.ok) return again
      return again.value === null ? created : ok(again.value)
    },
    async opened(conversation, note) {
      const journal = currentJournal(conversation)
      const items = await read(journal)
      if (!items.ok || items.value.length > 0) return items
      await deps.open(conversation, note)
      const after = await read(journal)
      if (!after.ok || after.value.length > 0) return after
      return fail({ _tag: 'StorageUnavailable', cause: 'the conversation was not opened' })
    },
    async say(conversation, items, { text, meta }, isSaid) {
      if (items.some(isSaid)) return ok(items)
      const journal = currentJournal(conversation)
      const item = {
        id: deps.newId(),
        at: deps.now().toISOString(),
        kind: 'text',
        text,
        meta,
      } as Item
      const failed = await deps.journal
        .append(journal, items.at(-1)?.id ?? null, [item])
        .then(() => null)
        .catch((cause: unknown) => cause)
      // Another page may have said it first: what counts is that it is there.
      const after = await read(journal)
      if (!after.ok || after.value.some(isSaid)) return after
      return fail({ _tag: 'StorageUnavailable', cause: failed })
    },
  }
}
