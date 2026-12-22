// The agents module (ADR 0007, 0014, 0023 and 0033): a person's conversations, with an agent or
// none, each one long conversation that the SDK harness runs, woken by inputs that wait in a queue,
// by timers and by events.

import type {
  InputBody,
  Item,
  Part,
  ReasoningLevel,
  ToolMode,
  ToolRun,
} from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { AskUserAnswer } from '@workers-intelligence-commons/question-tools'
import type { Stopper, ToolRule } from '@workers-intelligence-commons/wica-client/api'
import { journalId } from '@workers-intelligence-commons/wica-client/protocol'
/** Who makes a conversation, when it is not the person in Wica's interface or in their editor. */
export type Maker =
  | { readonly kind: 'agent'; readonly conversationId: string }
  /** `program` is its name in the rules; `grants`, what its credential may use. */
  | { readonly kind: 'program'; readonly program: string | undefined; readonly grants: Grants }

export type { AnswerState } from './answer.ts'
import { type Grants, placed, type Resource } from '../authz/port.ts'
import type { Cap } from '../quotas/port.ts'
import type { Result } from '../result.ts'

/** Days a conversation stays in the trash before Wica erases it (ADR 0027). */
export const TRASH_DAYS = 30

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
export type UnknownConversation = {
  readonly _tag: 'UnknownConversation'
  readonly conversationId: string
}

/**
 * The agent a conversation belongs to (ADR 0023):
 * - `agent`: one of the person's agents;
 * - `sub-agent`: started by another agent through lineage; shown under its parent, ends with its
 *   task.
 */
export type AgentKind = 'agent' | 'sub-agent'

/**
 * A conversation, the unit Wica stores (ADR 0023). It has an agent or none. An agent and its
 * conversation share one identifier, so each agent has exactly one conversation. Whether it is
 * stopped is Wica's state, never the harness's.
 *
 * The harness runs the conversation under its identifier, over its current journal: a rewrite by
 * the person (ADR 0033) gives it a new journal, named by `currentJournal`, which holds the
 * journal up to the rewritten point. The earlier journals stay stored with it, and go with it.
 */
export type Conversation = {
  readonly id: string
  /** The person the conversation, and its agent, work for. */
  readonly owner: string
  /** The organization the conversation spends for, when it does. */
  readonly organizationId: string | null
  /** The kind of agent whose conversation this is; `null` for a conversation without agent. */
  readonly agent: AgentKind | null
  /** The agent that started a sub-agent; `null` for the others. */
  readonly parentId: string | null
  /** The conversation's title, which is its agent's name when it has one. */
  readonly title: string
  /**
   * The instructions the person wrote for an agent made before ADR 0035, or for a sub-agent its
   * parent's; empty for the others. They follow Wica's own instructions in every journal of the
   * conversation.
   */
  readonly instructions: string
  /** The model the conversation calls, as Wica's model catalog names it; `null` for the default. */
  readonly model: string | null
  readonly toolMode: ToolMode
  readonly stopped: boolean
  /** The secret part of the agent's webhook address, or `null` when it has none. */
  readonly webhookToken: string | null
  /** How many times the person rewrote the conversation; its current journal follows from it. */
  readonly rewrites: number
  /**
   * What the agent gets of each kind (ADR 0033, 0040): its Connectors, machines, skills and model
   * accesses, by identifier, or `null` for every one its person may use. A conversation without
   * agent gets every one; nothing reaches an agent beyond its grants, nor beyond its person's
   * rights.
   */
  readonly grants: Grants
  /**
   * The agent's own rules on its tool calls, after its person's (ADR 0040): they can only be
   * stricter.
   */
  readonly rules: readonly PermissionRule[]
  /**
   * The person changed the conversation's tools since its journal opened, such as its
   * Connectors: the person's next message rewrites it, so that the tools are listed again.
   */
  readonly toolsChanged: boolean
  readonly createdAt: Date
  /**
   * When the conversation went in its person's trash (ADR 0027), `null` outside it. A
   * conversation in the trash takes no input, and its timers wait.
   */
  readonly deletedAt: Date | null
}

/** The journal the harness continues and the interface shows. */
export const currentJournal = (conversation: Pick<Conversation, 'id' | 'rewrites'>): string =>
  journalId(conversation.id, conversation.rewrites)

/**
 * Every journal a conversation may hold, the current one included, and the next one, which a
 * rewrite that stopped half-way may have started: what erasing the conversation removes.
 */
export const journalsOf = (conversation: Pick<Conversation, 'id' | 'rewrites'>): string[] =>
  Array.from({ length: conversation.rewrites + 2 }, (_, n) => journalId(conversation.id, n))

/** A conversation that moves from one place to another, with its current journal. */
export type HandedConversation = {
  readonly conversation: Conversation
  readonly items: readonly Item[]
}

/**
 * A conversation as the authorization sees it (ADR 0004): owned by its person and visible to them
 * alone, whether it has an agent or not, and made for the organization it spends for, which has a
 * say in what its person does there (ADR 0040). A guest's conversation is owned by the guest's
 * owner id.
 */
export const conversationResource = (
  conversation: Pick<Conversation, 'id' | 'owner' | 'organizationId'>,
): Resource =>
  placed(
    'conversation',
    conversation.id,
    {
      owner: { kind: 'person', personId: conversation.owner },
      visibility: { level: 'private' },
    },
    conversation.organizationId,
  )

/** What can change on a conversation after it was created. */
export type ConversationChange = Partial<
  Pick<
    Conversation,
    | 'title'
    | 'model'
    | 'stopped'
    | 'webhookToken'
    | 'rewrites'
    | 'grants'
    | 'rules'
    | 'toolsChanged'
  >
>

/** Who set a timer: an agent, a program the person connected, or the person. */
export type TimerSetter = 'agent' | 'program' | 'person'

/**
 * A timer of an agent. It fires at `nextAt`, then again every `everyMs` when it repeats. A timer
 * missed while Wica was down fires once when Wica comes back, whatever the number of times
 * it missed.
 */
export type Timer = {
  readonly id: string
  readonly agentId: string
  readonly setBy: TimerSetter
  /** What the timer is for, as its setter wrote it; the agent reads it when the timer fires. */
  readonly note: string
  readonly nextAt: Date
  readonly everyMs: number | null
}

/** Where a wake-up comes from. The journal item of the wake-up carries it in its `meta.wake`. */
export type { Stopper }

export type WakeSource =
  /**
   * The person; `actionId` names the action the person's client sent, so the client confirms the
   * item it showed at once when the item comes back through the stream.
   */
  | {
      readonly kind: 'person'
      /** They wrote it in their editor, which then shows the conversation. */
      readonly editor?: true
      /**
       * The person answered a request of the agent with a sentence instead of a button: the item
       * of that answer carries this, and the agent reads the sentence (ADR 0056).
       */
      readonly sentence?: true
      readonly actionId?: string
      /** The model the person chose for this message, which the agent calls from then on. */
      readonly model?: string
    }
  | {
      readonly kind: 'timer'
      readonly timerId: string
      readonly setBy: TimerSetter
      /** The time the timer was due; it fired later when Wica was down. */
      readonly due: string
      /** How many earlier times it missed, which fire with this one. */
      readonly missed: number
    }
  /** The deadline of a call that waits, from the harness's final state. */
  | { readonly kind: 'deadline' }
  | { readonly kind: 'webhook' }
  | { readonly kind: 'mcp'; readonly server: string }
  /** A page the agent showed, after the person acted in it (ADR 0059); `callId` showed it. */
  | { readonly kind: 'page'; readonly callId: string }
  | { readonly kind: 'agent'; readonly agentId: string }
  /**
   * A program the person connected, under the name they know it by; `null` when it has none. The
   * rest is what it chose for its message, as the person does for theirs.
   */
  | {
      readonly kind: 'program'
      readonly name: string | null
      readonly actionId?: string
      readonly model?: string
      readonly reasoning?: ReasoningLevel
    }
  /** The end of a background call, such as one on a machine. */
  | { readonly kind: 'background'; readonly callId: string }
  /** Work Wica itself asks for, such as the outcome of a compaction the agent requested. */
  | { readonly kind: 'wica' }

/**
 * A rewrite of the conversation by the person (ADR 0033), which the input of its wake-up follows:
 * the conversation goes on from a new journal that holds the current one up to `before`, the item
 * the rewrite cuts at. It happens only while the conversation still has `from` rewrites, so a
 * wake-up run again after a failure rewrites once.
 */
export type Rewrite = { readonly before: string; readonly from: number }

/** An input that waits for its agent, with where it comes from. */
export type Wake = {
  readonly source: WakeSource
  readonly input: InputBody
  /** Delivers the input once, however many times it is queued under the same key. */
  readonly key?: string
  /** The rewrite that comes before the input, when the input replaces part of the conversation. */
  readonly rewrite?: Rewrite
}

/** A wake-up in the queue of its agent. `seq` orders the queue. */
export type QueuedWake = Wake & {
  readonly seq: number
  readonly agentId: string
  readonly queuedAt: Date
}

/** How urgent a notification is; the person's settings decide which levels pass on each channel. */
export type Urgency = 'low' | 'normal' | 'high'

export type Notification = {
  readonly personId: string
  readonly agentId: string
  readonly title: string
  readonly text: string
  readonly urgency: Urgency
}

/** A destination of notifications the person set: one channel, its address and what passes. */
export type ChannelTarget =
  | {
      readonly channel: 'web-push'
      readonly endpoint: string
      /** The subscription's keys, as the browser's `PushSubscription.toJSON()` gives them. */
      readonly keys: { readonly p256dh: string; readonly auth: string }
      readonly minimum: Urgency
    }
  | {
      readonly channel: 'email'
      readonly address: string
      readonly minimum: Urgency
      /**
       * Whether the address is proved to be the person's, for a channel that asks: Wica sends
       * nothing but the confirmation to it until it is. Absent, it is used as given.
       */
      readonly confirmation?: TargetConfirmation
    }
  | {
      readonly channel: 'ntfy'
      readonly server: string
      readonly topic: string
      readonly minimum: Urgency
    }

/** Where a target's proof stands: a link sent to it and not yet opened, or opened. */
export type TargetConfirmation =
  | {
      readonly state: 'pending'
      /** SHA-256 of the link's secret, base64url. */
      readonly tokenHash: string
      readonly sentAt: string
    }
  | { readonly state: 'confirmed'; readonly at: string }

/** A target the notifications may go to: one that waits for no confirmation. */
export const usable = (target: ChannelTarget): boolean =>
  !('confirmation' in target) || target.confirmation?.state !== 'pending'

/**
 * Hours, in the person's time zone, during which notifications below `passes` wait for the end of
 * the quiet hours; with `nothing`, every notification waits. `from` and `to` are minutes after
 * midnight; `from > to` spans midnight.
 */
export type QuietHours = {
  readonly from: number
  readonly to: number
  /** An IANA time zone, such as `Europe/Paris`. */
  readonly timeZone: string
  readonly passes: Urgency | 'nothing'
}

export type NotificationSettings = {
  readonly targets: readonly ChannelTarget[]
  readonly quietHours: QuietHours | null
  /**
   * The confirmations Wica sent in the last day, kept by the agents module and never taken
   * from a request: they bound how many emails a person can have Wica send.
   */
  readonly confirmationsSent?: readonly SentConfirmation[]
}

/** A confirmation link Wica sent to an address. */
export type SentConfirmation = {
  readonly address: string
  /** SHA-256 of the link's secret, base64url. */
  readonly tokenHash: string
  readonly sentAt: string
}

/** A notification held until the end of quiet hours. */
export type HeldNotification = Notification & { readonly id: string; readonly until: Date }

/** A question or task one conversation gave another through lineage, still unanswered. */
export type LineageQuestion = {
  readonly asker: string
  readonly callId: string
  readonly addressee: string
  readonly mode: 'awaited' | 'background'
}

export type ClaimTaken = { readonly _tag: 'ClaimTaken'; readonly holder: string }

/**
 * Storage of conversations, their agents, queues, timers, pinned memories and notification
 * settings. On failure nothing has changed. Creating or changing a conversation writes its entry
 * into its person's index stream in the same transaction: `agent:<id>` for an agent or a
 * sub-agent, `conversation:<id>` for a conversation without agent.
 */
export interface AgentStore {
  createConversation(conversation: Conversation): Promise<Result<Conversation, StorageUnavailable>>
  conversation(id: string): Promise<Result<Conversation | null, StorageUnavailable>>
  /** The person's agents of `kind`, or their conversations without agent for `null`, oldest first. */
  agentsOf(
    owner: string,
    kind: AgentKind | null,
  ): Promise<Result<readonly Conversation[], StorageUnavailable>>
  /** The sub-agents `parentId` started, oldest first. */
  childrenOf(parentId: string): Promise<Result<readonly Conversation[], StorageUnavailable>>
  updateConversation(
    id: string,
    change: ConversationChange,
  ): Promise<Result<Conversation, StorageUnavailable | UnknownConversation>>
  agentByWebhook(token: string): Promise<Result<Conversation | null, StorageUnavailable>>
  /**
   * Gives every conversation without agent of `from` to `to`, as one step, such as a guest's
   * conversations to the person who signed in from the same browser; returns how many changed
   * hands. Each one's index entry moves from the index stream of `from` to that of `to`.
   */
  giveConversations(from: string, to: string): Promise<Result<number, StorageUnavailable>>
  /**
   * The person's conversations without agent whose title holds every word of `query`, case
   * ignored, newest first, at most `limit`.
   */
  searchConversations(
    owner: string,
    query: string,
    limit: number,
  ): Promise<Result<readonly Conversation[], StorageUnavailable>>

  /**
   * Puts the conversation and the sub-agents under it in the trash at `at`, as one step; one
   * already in the trash keeps its date. With `null`, takes out of the trash the conversation and
   * the sub-agents under it that went in at the same date as it. Their index entries change with
   * them. Returns the conversation as it is after.
   */
  trash(
    id: string,
    at: Date | null,
  ): Promise<Result<Conversation, StorageUnavailable | UnknownConversation>>
  /** The conversations that went in the trash at `before` or earlier, oldest first, at most `limit`. */
  trashedBefore(
    before: Date,
    limit: number,
  ): Promise<Result<readonly Conversation[], StorageUnavailable>>
  /** When the conversation longest in the trash went in; `null` when no conversation is there. */
  firstTrashedAt(): Promise<Result<Date | null, StorageUnavailable>>
  /**
   * Erases the conversations `ids`, as one step: their rows, queues, timers, pinned memories,
   * held notifications, lineage questions, results and budgets, embeddings and journal heads, and
   * their entries in their persons' index streams. Their journals' own streams are the caller's to
   * erase. An identifier no conversation has changes nothing.
   */
  erase(ids: readonly string[]): Promise<Result<void, StorageUnavailable>>
  /** Forgets the person's notification settings, permission rules and held notifications. */
  forgetPerson(personId: string): Promise<Result<void, StorageUnavailable>>

  /** The pinned memory of the agent, empty when it wrote none. */
  memory(agentId: string): Promise<Result<string, StorageUnavailable>>
  setMemory(agentId: string, text: string): Promise<Result<void, StorageUnavailable>>

  /**
   * Adds a wake-up at the end of the agent's queue and returns it. A wake-up with a `key` already
   * queued or delivered for the agent is not queued again, and the earlier one is returned.
   */
  enqueue(agentId: string, wake: Wake, at: Date): Promise<Result<QueuedWake, StorageUnavailable>>
  /** The agent's queue, in order. */
  queued(agentId: string): Promise<Result<readonly QueuedWake[], StorageUnavailable>>
  /** Removes a wake-up once it was handed to the harness. Removing it twice changes nothing. */
  dequeue(agentId: string, seq: number): Promise<Result<void, StorageUnavailable>>
  /** Agents with a queue that is not empty. */
  agentsWithQueue(): Promise<Result<readonly string[], StorageUnavailable>>

  /**
   * Takes the right to run the agent until `until`, for `holder`, if no other holder has it past
   * `now`. Taking it again as the same holder extends it.
   */
  claim(
    agentId: string,
    holder: string,
    now: Date,
    until: Date,
  ): Promise<Result<void, StorageUnavailable | ClaimTaken>>
  /** Gives the right back; when `holder` does not have it, nothing changes. */
  release(agentId: string, holder: string): Promise<Result<void, StorageUnavailable>>
  /**
   * Records a request by `by` to stop the agent's current work, which `takeStop` reads once and
   * `stopAsked` reads without clearing. A later request replaces the one before.
   */
  requestStop(agentId: string, by: Stopper): Promise<Result<void, StorageUnavailable>>
  /** Who asked for a stop since the last `takeStop`, or `null`, and leaves the request. */
  stopAsked(agentId: string): Promise<Result<Stopper | null, StorageUnavailable>>
  /** Who asked for a stop since the last call, or `null`, and clears the request. */
  takeStop(agentId: string): Promise<Result<Stopper | null, StorageUnavailable>>

  /** Adds or replaces the timer with this identifier. */
  setTimer(timer: Timer): Promise<Result<void, StorageUnavailable>>
  /** Removes the agent's timer; `false` when it had none with this identifier. */
  cancelTimer(agentId: string, timerId: string): Promise<Result<boolean, StorageUnavailable>>
  timersOf(agentId: string): Promise<Result<readonly Timer[], StorageUnavailable>>
  /**
   * Timers due at `now`, oldest due first, at most `limit`. The timers of a conversation in the
   * trash wait with it, so they are left out, and so are those of the agents in `waiting`, which
   * wait as well, whatever their number.
   */
  dueTimers(
    now: Date,
    limit: number,
    waiting?: readonly string[],
  ): Promise<Result<readonly Timer[], StorageUnavailable>>
  /**
   * When the next timer is due, for a platform that sets an alarm; `null` without timers. The
   * timers of a conversation in the trash and of the agents in `waiting` are left out.
   */
  nextTimerAt(waiting?: readonly string[]): Promise<Result<Date | null, StorageUnavailable>>
  /**
   * Fires `timer` as one step: if it is still due at `timer.nextAt`, moves it to `next` (removes
   * it when `null`) and queues `wake`. `false` when someone else fired or changed it first, and
   * then nothing changes.
   */
  fireTimer(
    timer: Timer,
    next: Date | null,
    wake: Wake,
    at: Date,
  ): Promise<Result<boolean, StorageUnavailable>>

  notificationSettings(personId: string): Promise<Result<NotificationSettings, StorageUnavailable>>
  setNotificationSettings(
    personId: string,
    settings: NotificationSettings,
  ): Promise<Result<void, StorageUnavailable>>
  holdNotification(notification: HeldNotification): Promise<Result<void, StorageUnavailable>>
  /** Held notifications whose wait ends at `now` or before, oldest first. */
  dueNotifications(now: Date): Promise<Result<readonly HeldNotification[], StorageUnavailable>>
  releaseNotification(id: string): Promise<Result<void, StorageUnavailable>>

  /** The person's own permission rules, applied after Wica's. */
  permissionRules(personId: string): Promise<Result<readonly PermissionRule[], StorageUnavailable>>
  setPermissionRules(
    personId: string,
    rules: readonly PermissionRule[],
  ): Promise<Result<void, StorageUnavailable>>

  /** Messages between agents the tree whose root is `tree` has spent. */
  lineageSpent(tree: string): Promise<Result<number, StorageUnavailable>>
  /**
   * Spends one message for the charge `key` if fewer than `budget` were spent, as one step. Under
   * a key already charged, it returns `true` and spends nothing; a refusal charges nothing.
   */
  spendLineage(
    tree: string,
    key: string,
    budget: number,
  ): Promise<Result<boolean, StorageUnavailable>>
  openQuestion(question: LineageQuestion): Promise<Result<void, StorageUnavailable>>
  /** Removes and returns the question, as one step, so that it is answered once. */
  closeQuestion(
    asker: string,
    callId: string,
  ): Promise<Result<LineageQuestion | null, StorageUnavailable>>
  /** The open questions the conversation asked or was asked. */
  questionsOf(
    conversationId: string,
  ): Promise<Result<readonly LineageQuestion[], StorageUnavailable>>
  lineageResult(
    conversationId: string,
    callId: string,
  ): Promise<Result<ToolRun | null, StorageUnavailable>>
  keepLineageResult(
    conversationId: string,
    callId: string,
    result: ToolRun,
  ): Promise<Result<void, StorageUnavailable>>

  /** The stored vector of each item that has one, by item identifier. */
  embeddings(
    conversationId: string,
  ): Promise<Result<ReadonlyMap<string, readonly number[]>, StorageUnavailable>>
  putEmbeddings(
    conversationId: string,
    vectors: ReadonlyMap<string, readonly number[]>,
  ): Promise<Result<void, StorageUnavailable>>
}

export type ChannelFailure =
  /** The address no longer exists, such as an expired push subscription: the person should drop it. */
  | { readonly _tag: 'TargetGone'; readonly channel: ChannelTarget['channel'] }
  | {
      readonly _tag: 'ChannelUnavailable'
      readonly channel: ChannelTarget['channel']
      readonly cause: unknown
    }

/** One way of carrying notifications to a person, such as Web Push, email or ntfy. */
export interface NotificationChannel<T extends ChannelTarget = ChannelTarget> {
  readonly channel: T['channel']
  send(target: T, notification: Notification): Promise<Result<void, ChannelFailure>>
  /**
   * For a channel that reaches people other than the one who names the target, such as email:
   * sends the target the `link` that proves it is the person's. A channel without it uses a
   * target as given.
   */
  confirm?(target: T, link: string): Promise<Result<void, ChannelFailure>>
}

export type EmbeddingsFailure = { readonly _tag: 'EmbeddingsUnavailable'; readonly cause: unknown }

/** Turns texts into vectors whose closeness follows their meaning. */
export interface Embeddings {
  embed(
    texts: readonly string[],
  ): Promise<Result<readonly (readonly number[])[], EmbeddingsFailure>>
}

export type AgentFailure =
  | StorageUnavailable
  | UnknownConversation
  /** The conversation has no agent, so no timer, no pinned memory and no sub-agent. */
  | { readonly _tag: 'NotAnAgent'; readonly conversationId: string }
  /** The conversation belongs to someone else. */
  | { readonly _tag: 'Forbidden'; readonly conversationId: string }
  /** No target of the person waits for this confirmation. */
  | { readonly _tag: 'UnknownConfirmation' }
  /** The conversation is stopped; it takes no input until it is started again. */
  | { readonly _tag: 'AgentStopped'; readonly conversationId: string }
  | { readonly _tag: 'InvalidTimer'; readonly reason: string }
  /** A budget or a wake-up limit the quotas refused. */
  | { readonly _tag: 'InvalidLimit'; readonly reason: string }
  /** The person is not a member of the organization the conversation would spend for. */
  | { readonly _tag: 'NotAMember'; readonly organizationId: string }
  /** An agent makes conversations where it works itself, and nowhere else. */
  | { readonly _tag: 'OutsidePlace' }
  /** The conversation already has an agent. */
  | { readonly _tag: 'HasAgent'; readonly conversationId: string }
  /** The conversation holds no message of the person with this identifier. */
  | { readonly _tag: 'UnknownMessage'; readonly conversationId: string; readonly itemId: string }
  /** The conversation is in the trash: it takes no input until it is restored (ADR 0027). */
  | { readonly _tag: 'InTrash'; readonly conversationId: string }
  /** Only a conversation in the trash can be erased at once. */
  | { readonly _tag: 'NotInTrash'; readonly conversationId: string }
  /** Another agent of the same person has this name, case and surrounding spaces ignored. */
  | { readonly _tag: 'NameTaken'; readonly name: string }
  /** Wica has no such thing, such as a notification channel it does not send on. */
  | { readonly _tag: 'NotOffered'; readonly reason: string }
  /** The person had Wica send as many confirmation emails as it sends in a day. */
  | { readonly _tag: 'DailyLimitReached'; readonly reason: string }

/**
 * Who writes when it is not the person in Wica's interface: the person in their editor, one of
 * their agents, with the trust of what it acts on, or a program they connected, under the name they
 * know it by.
 */
export type Sender =
  | { readonly kind: 'editor' }
  | { readonly kind: 'agent'; readonly agentId: string; readonly trust: 'known' | 'untrusted' }
  | { readonly kind: 'program'; readonly name: string | null }

/** How a message is sent. */
export type SendOptions = {
  readonly reasoning?: ReasoningLevel | undefined
  /** The client's identifier of the action: a message sent again under it is delivered once. */
  readonly actionId?: string | undefined
  /** The model of this message and of the agent's next calls, as the models module names it. */
  readonly model?: string | undefined
  /**
   * Who sends it when it is not the person in the interface. What an agent or a program sends is
   * never taken for the person's own words.
   */
  readonly from?: Sender | undefined
}

/** What a person asks of a new agent, or of the agent they give a conversation. */
export type NewAgent = {
  readonly name: string
  readonly model?: string | null
  readonly organizationId?: string | null
  readonly toolMode?: ToolMode
  /** The Connectors the agent uses, by identifier; absent, it uses none (ADR 0033). */
  readonly connectors?: readonly string[]
  /**
   * The machines, skills and model accesses the agent uses, by identifier; absent, every one its
   * person may use (ADR 0040).
   */
  readonly machines?: readonly string[] | null
  readonly skills?: readonly string[] | null
  readonly models?: readonly string[] | null
}

/** A timer the person sets: at a date, after a delay, or repeatedly. */
export type TimerRequest = {
  readonly note: string
  /** An ISO 8601 date. */
  readonly at?: string
  readonly inMinutes?: number
  readonly everyMinutes?: number
}

export type PermissionDecision =
  | { readonly answer: 'allow' }
  | { readonly answer: 'deny'; readonly reason: string }

/** The person's message that replaces an earlier one, or a reply made again (ADR 0033). */
export type EditedMessage = {
  /**
   * The message the edit replaces, an item of the conversation's journal, whoever sent it. Without
   * `parts`, it may also be an item of a reply, which answers the last message before it.
   */
  readonly itemId: string
  /** The edited message; absent, the message as it was, whose answer is made again. */
  readonly parts?: readonly Part[]
  readonly reasoning?: ReasoningLevel
  /** The model that answers the edited message, which becomes the conversation's model. */
  readonly model?: string
  /** The client's identifier of the action: an edit sent again under it rewrites once. */
  readonly actionId?: string
  /** Who writes the new `parts` when it is not the person. */
  readonly from?: Sender | undefined
}

/**
 * The conversations and agents of Wica, as Wica's API and other modules use them. A conversation
 * has an agent or none, and every operation on a conversation works the same on both
 * (ADR 0023); the operations of an agent fail with `NotAnAgent` on a conversation without one.
 * Every operation that names a person acts only on that person's conversations, and fails with
 * `Forbidden` on someone else's; who may act as that person on a conversation is the
 * authorization module's decision, which callers ask first. A guest's conversations belong to the
 * guest's owner id. Operations that wake a conversation queue the wake-up and return; it runs in
 * the background.
 */
export interface Agents {
  /**
   * A new agent of the person. Fails with `NameTaken` when another of the person's agents has
   * its name (ADR 0034); sub-agents do not count. One made by `maker` starts within its maker's
   * limits (ADR 0056), and fails with `OutsidePlace` when asked for another organization than the
   * agent that makes it.
   */
  create(
    personId: string,
    agent: NewAgent,
    maker?: Maker,
  ): Promise<Result<Conversation, AgentFailure>>
  /** The person's agents, without sub-agents and without those in the trash. */
  list(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * Every conversation of the person, those in the trash included: their agents, the sub-agents
   * those started and their conversations without agent, each kind oldest first.
   */
  everything(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * The person's trash: the conversations, with an agent or none, that the person deleted, last
   * deleted first. The sub-agents that went in with their agent are not listed apart.
   */
  trashed(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * Puts the conversation in its person's trash, with the sub-agents under it (ADR 0027): its
   * work stops, it takes no input, its timers and its webhook address wait, and Wica erases it
   * after `TRASH_DAYS` days. A conversation already in the trash stays as it was.
   */
  trash(personId: string, conversationId: string): Promise<Result<Conversation, AgentFailure>>
  /**
   * Takes the conversation out of the trash as it was, with the sub-agents that went in with it,
   * its agent renamed to `name` when given. Fails with `NameTaken` when its agent would share its
   * name with another agent of the person (ADR 0034). A conversation outside the trash stays as it
   * was.
   */
  restore(
    personId: string,
    conversationId: string,
    name?: string,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Erases a conversation of the trash at once, with the sub-agents under it, their timers and
   * their webhook addresses; fails with `NotInTrash` for a conversation outside the trash.
   */
  erase(personId: string, conversationId: string): Promise<Result<void, AgentFailure>>
  /**
   * Erases everything the owner, a person or a guest, has here: every conversation, in the trash
   * or not, their notification settings and permission rules, and their index stream, as when
   * a person deletes their account or a guest is forgotten. Running again after a failure goes
   * on where it stopped.
   */
  eraseOwner(ownerId: string): Promise<Result<void, AgentFailure>>
  get(personId: string, conversationId: string): Promise<Result<Conversation, AgentFailure>>
  /**
   * The conversation, whoever it belongs to, or `null`: what the authorization decides on before
   * a caller acts as its owner.
   */
  find(conversationId: string): Promise<Result<Conversation | null, AgentFailure>>
  /** The sub-agents an agent started, which Wica shows under it. */
  children(
    personId: string,
    agentId: string,
  ): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * Gives the conversation a new title, which is its agent's name when it has one; fails with
   * `NameTaken` when another agent of the person has that name (ADR 0034).
   */
  rename(
    personId: string,
    conversationId: string,
    title: string,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Sets what the agent gets of each kind given (ADR 0033, 0040); the kinds not given stay. A
   * change rewrites the agent's conversation at the person's next message, so that its tools are
   * listed again, and narrows its sub-agents, which never get more than their parent.
   */
  setGrants(
    personId: string,
    agentId: string,
    grants: Partial<Grants>,
  ): Promise<Result<Conversation, AgentFailure>>
  /** Sets the agent's own rules on its tool calls (ADR 0040). */
  setRules(
    personId: string,
    agentId: string,
    rules: readonly PermissionRule[],
  ): Promise<Result<Conversation, AgentFailure>>
  /** A stopped conversation takes no input until it is started again; its queue waits. */

  setStopped(
    personId: string,
    conversationId: string,
    stopped: boolean,
  ): Promise<Result<Conversation, AgentFailure>>

  /**
   * Starts a conversation without agent; the person's first message follows through `send`. With
   * an empty title, the conversation takes its title from its first message. One started by
   * `maker` is within its maker's limits, as in `create`.
   */
  startConversation(
    personId: string,
    title: string,
    /** The organization the conversation spends for, when the person may start one for it. */
    organizationId?: string | null,
    maker?: Maker,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Gives every conversation without agent of a guest to the person, once the guest signed in;
   * returns how many changed hands.
   */
  takeGuestConversations(
    personId: string,
    guestOwner: string,
  ): Promise<Result<number, AgentFailure>>
  /**
   * A guest's conversations without agent with their journals, for the place that holds the
   * person who takes them over, when the guest's conversations live apart (on Cloudflare, in the
   * guest's own Durable Object).
   */
  handOverGuestConversations(
    guestOwner: string,
  ): Promise<Result<readonly HandedConversation[], AgentFailure>>
  /**
   * Keeps for the person the conversations `handOverGuestConversations` gave, under the same
   * identifiers; returns how many. Done again, it keeps what is there.
   */
  receiveGuestConversations(
    personId: string,
    handed: readonly HandedConversation[],
  ): Promise<Result<number, AgentFailure>>
  /** The person's conversations without agent whose title holds every word of `query`. */
  searchConversations(
    personId: string,
    query: string,
  ): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * Gives a conversation without agent an agent (ADR 0023): creates the agent, whose conversation
   * opens with its instructions and tools, then holds the conversation's journal. The conversation
   * stays as it was. A conversation is given one agent: given again, it answers the same agent.
   * Fails with `HasAgent` on a conversation that has an agent, and with `NameTaken` as `create`,
   * whose `maker` limits it the same way.
   */
  giveAgent(
    personId: string,
    conversationId: string,
    agent: NewAgent,
    maker?: Maker,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Edits an earlier message of the person, or regenerates a reply (ADR 0033): stops the
   * conversation's work, then rewrites it in place, keeping its identifier, agent and title. It
   * goes on from a new journal that holds its journal up to that message with its tools listed
   * again and, when the part cut held tool calls that ran, a note that lists them; then the
   * edited message, or the message as it was, starts a run. Returns the conversation once the
   * rewrite is queued.
   */
  rewrite(
    personId: string,
    conversationId: string,
    edit: EditedMessage,
  ): Promise<Result<Conversation, AgentFailure>>

  /**
   * A message, the person's unless `options.from` sends it. While the agent works, it enters at the next model call, and its
   * model, when it names one, becomes the agent's from that call on.
   */
  send(
    personId: string,
    conversationId: string,
    parts: readonly Part[],
    options?: SendOptions,
  ): Promise<Result<void, AgentFailure>>
  /**
   * What a call that waits for the person's permission would send, whole, so that they can judge
   * it, and the tool it calls as the journal names it; `null` when the call does not wait for it.
   */
  waitingInput(
    personId: string,
    conversationId: string,
    callId: string,
  ): Promise<Result<{ readonly input: unknown; readonly tool: string } | null, AgentFailure>>
  /**
   * The rule “Always allow” would add to the person's rules for a call that waits for their
   * permission: the one that, first among theirs, would let the next call like it pass without
   * asking anyone. `null` when no rule of theirs would, such as when a rule above theirs asks, or
   * when the call does not wait for their permission.
   */
  alwaysRule(
    personId: string,
    conversationId: string,
    callId: string,
  ): Promise<Result<ToolRule | null, AgentFailure>>
  /**
   * The person's decision on a call that waits for their permission. `inWords`: the decision is
   * a sentence the person sent instead of pressing a button, which the journal records as such.
   */
  decide(
    personId: string,
    conversationId: string,
    callId: string,
    decision: PermissionDecision,
    inWords?: true,
  ): Promise<Result<void, AgentFailure>>
  /** The answer to a question the agent asked with `ask_user`, the person's unless `from` gives it. */
  answer(
    personId: string,
    conversationId: string,
    callId: string,
    answer: AskUserAnswer,
    from?: Sender,
  ): Promise<Result<void, AgentFailure>>
  /**
   * The person's answer to a question a tool asked while it ran, such as an MCP server's
   * (MCP elicitation): the call runs again with it.
   */
  answerTool(
    personId: string,
    conversationId: string,
    callId: string,
    answer: unknown,
    from?: Sender,
  ): Promise<Result<void, AgentFailure>>
  /** The stop button: interrupts the agent's work. */
  interrupt(personId: string, conversationId: string): Promise<Result<void, AgentFailure>>
  /** Goes on with unfinished work, after a failed model call or a paused turn. */
  resume(personId: string, conversationId: string): Promise<Result<void, AgentFailure>>

  /** Sets a timer, which wakes the agent with the words of whoever set it, the person by default. */
  setTimer(
    personId: string,
    agentId: string,
    timer: TimerRequest,
    setBy?: TimerSetter,
  ): Promise<Result<Timer, AgentFailure>>
  cancelTimer(
    personId: string,
    agentId: string,
    timerId: string,
  ): Promise<Result<boolean, AgentFailure>>
  timers(personId: string, agentId: string): Promise<Result<readonly Timer[], AgentFailure>>

  memory(personId: string, agentId: string): Promise<Result<string, AgentFailure>>
  setMemory(personId: string, agentId: string, text: string): Promise<Result<void, AgentFailure>>

  /** Gives the agent a webhook address, or a new one, and returns its secret part. */
  newWebhook(personId: string, agentId: string): Promise<Result<string, AgentFailure>>
  /** A request to a webhook address. `false` when no agent has this address. */
  receiveWebhook(
    token: string,
    body: string,
    requestId: string,
  ): Promise<Result<boolean, AgentFailure>>
  /** A notification from an MCP server the agent uses. */
  mcpNotification(
    agentId: string,
    server: string,
    body: string,
    notificationId: string,
  ): Promise<Result<void, AgentFailure>>
  /**
   * A message of a page the agent showed with the call `callId`, sent as the person acted in it
   * (ADR 0059); `key` names it, so a message sent again reaches the agent once.
   */
  pageMessage(
    agentId: string,
    callId: string,
    text: string,
    key: string,
  ): Promise<Result<void, AgentFailure>>
  /** The end of a background call the agent made, such as one on a machine. */
  backgroundOutcome(
    agentId: string,
    callId: string,
    output: readonly Part[],
    isError: boolean,
  ): Promise<Result<void, AgentFailure>>

  /** The most the agent may spend per period, one level under its person; `null` removes it. */
  setBudget(personId: string, agentId: string, cap: Cap | null): Promise<Result<void, AgentFailure>>
  /** The agent's daily limit of wake-ups; `null` returns to Wica's default. */
  setWakeLimit(
    personId: string,
    agentId: string,
    daily: number | null,
  ): Promise<Result<void, AgentFailure>>

  notificationSettings(personId: string): Promise<Result<NotificationSettings, AgentFailure>>
  /** The channels this server sends notifications on. */
  notificationChannels(): readonly ChannelTarget['channel'][]
  /**
   * Keeps `settings`; fails with `NotOffered` when a target is on a channel Wica lacks. A new
   * target on a channel that confirms waits for the link `confirmLink` makes of a fresh secret,
   * sent to it; a target already confirmed stays so.
   */
  setNotificationSettings(
    personId: string,
    settings: NotificationSettings,
    confirmLink: (token: string) => string,
  ): Promise<Result<void, AgentFailure>>
  /**
   * Confirms the person's target that waits for `token`, and answers its address; fails with
   * `UnknownConfirmation` when none waits for it.
   */
  confirmTarget(personId: string, token: string): Promise<Result<string, AgentFailure>>
  permissionRules(personId: string): Promise<Result<readonly PermissionRule[], AgentFailure>>
  setPermissionRules(
    personId: string,
    rules: readonly PermissionRule[],
  ): Promise<Result<void, AgentFailure>>

  /**
   * Fires the due timers, sends the notifications whose quiet hours ended, runs the queues left
   * waiting, and erases what has been in the trash for `TRASH_DAYS` days. The platform calls it
   * on a schedule or an alarm. Returns when it next has something to do, `null` when nothing
   * waits: no timer and an empty trash.
   */
  tick(): Promise<Result<Date | null, AgentFailure>>
}
