// The conversation in which Wica's house crab sets Wica up with its person (the wica-interface
// skill, "The house crab"): one per person, without agent, its place `house`. Until a model of the
// person's own answers, the crab speaks with the texts written here; once one does, that model
// goes on in the same conversation, reads what was said before, and follows the crab's
// instructions. Wica never lends the instance's model for it: the person connects and pays for
// their own, which the models module holds when it chooses the conversation's model.

import type { Item, PromiseJournal } from '@workers-intelligence-commons/harness'
import { fail, ok, type Result } from '../result.ts'
import {
  type AgentFailure,
  type AgentStore,
  type Conversation,
  currentJournal,
  type HouseOpened,
} from './port.ts'

/** The title of the house crab's conversation. */
export const HOUSE_TITLE = 'Setting up Wica'

/** The meta of a text the crab says before a model answers, naming which one it is. */
export const HOUSE_META = 'house'

/** What the crab says first, above the providers of models the person may connect. */
export const WELCOME =
  "Welcome to Wica! Let's set everything up so you get the best experience. To begin, we need a provider of artificial intelligence models."

/** What the crab says once a model of the person's own answers, before the model takes over. */
export const ASK_ABOUT_DAYS =
  'To be able to help you day to day, I need to know a little of what your life is made of. Tell me a bit about your days, as much as you like.'

/** The note that opens the conversation, for the model alone. */
const OPENING =
  'The person has just made their account on Wica. Before a model of theirs was connected, you said what follows to them.'

/** The instructions of the house crab's model, after Wica's own. */
export const HOUSE_INSTRUCTIONS = `You are Wica's house crab, and in this conversation you set Wica up with the person who has just made their account. Before a model of theirs was connected, you greeted them and asked about their days: those are the messages at the start.

Talk with the person as a person would. Ask about how their days go and what they do, a question or two at a time, in plain words. Without necessarily saying so, look for what Wicamarades could take on for them. A Wicamarade is a helper that works for the person in Wica, each in its own room; call them Wicamarades, never agents. A Wicamarade has no access to the physical world, but everything virtual it can do saves a lot of time. The services the person connected tell you about them too: one being connected probably says something about their days. Never promise that a Wicamarade will take a task off them before you know it can.

From what you learn, propose which Wicamarades to make, what each should know, and which services to connect. The person accepts or corrects, then you make them with Wica's tools: find_wica_tools finds create_agent, which makes a Wicamarade, save_note, which writes what it should know in its general note (agent/<its id>/general.md), and connect_service, which connects a service.`

/** Which text of the crab an item is, as its meta names it. */
type Said = 'welcome' | 'ask'

const said = (items: readonly Item[], text: Said) =>
  items.some((item) => item.meta?.[HOUSE_META] === text)

export type HouseDeps = {
  readonly store: Pick<AgentStore, 'conversation' | 'createConversation'>
  readonly journal: Pick<PromiseJournal, 'read' | 'append'>
  /** The house crab's conversation as it is made, under its identifier. */
  readonly made: () => Conversation
  /**
   * Opens the conversation's journal with its instructions and tools and `note`, for the model
   * alone; done again, it keeps what is there.
   */
  readonly open: (conversation: Conversation, note: string) => Promise<void>
  /** Whether a model of the person's own answers the conversation now. */
  readonly talks: (conversation: Conversation) => Promise<boolean>
  readonly now: () => Date
  readonly newId: () => string
}

/**
 * Opens the house crab's conversation of `id`, making it the first time, with the crab's welcome;
 * once a model of the person's own answers, the crab asks about their days, once. Done again, or
 * by two pages at once, it keeps what is there.
 */
export async function openHouse(
  deps: HouseDeps,
  id: string,
): Promise<Result<HouseOpened, AgentFailure>> {
  const read = async (journal: string): Promise<Result<readonly Item[], AgentFailure>> => {
    const items = await deps.journal.read(journal).catch((cause: unknown) => cause)
    return Array.isArray(items)
      ? ok(items as readonly Item[])
      : fail({ _tag: 'StorageUnavailable', cause: items })
  }
  /** Adds the crab's `text` after `items`, unless it is there. */
  const say = async (
    journal: string,
    items: readonly Item[],
    which: Said,
    text: string,
  ): Promise<Result<readonly Item[], AgentFailure>> => {
    if (said(items, which)) return ok(items)
    const item = {
      id: deps.newId(),
      at: deps.now().toISOString(),
      kind: 'text',
      text,
      meta: { [HOUSE_META]: which },
    } as Item
    const failed = await deps.journal
      .append(journal, items.at(-1)?.id ?? null, [item])
      .then(() => null)
      .catch((cause: unknown) => cause)
    // Another page may have said it first: what counts is that it is there.
    const after = await read(journal)
    if (!after.ok || said(after.value, which)) return after
    return fail({ _tag: 'StorageUnavailable', cause: failed })
  }

  let found = await deps.store.conversation(id)
  if (!found.ok) return found
  if (found.value === null) {
    const made = await deps.store.createConversation(deps.made())
    found = made.ok ? made : await deps.store.conversation(id)
    if (!found.ok) return found
    if (found.value === null) return fail({ _tag: 'UnknownConversation', conversationId: id })
  }
  const conversation = found.value
  const journal = currentJournal(conversation)
  let items = await read(journal)
  if (!items.ok) return items
  if (items.value.length === 0) {
    await deps.open(conversation, OPENING)
    items = await read(journal)
    if (!items.ok) return items
    if (items.value.length === 0)
      return fail({ _tag: 'StorageUnavailable', cause: 'the conversation was not opened' })
  }
  items = await say(journal, items.value, 'welcome', WELCOME)
  if (!items.ok) return items
  const talks = await deps.talks(conversation)
  if (talks) {
    const asked = await say(journal, items.value, 'ask', ASK_ABOUT_DAYS)
    if (!asked.ok) return asked
  }
  return ok({ conversation, talks })
}
