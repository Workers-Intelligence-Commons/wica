// The agents module (ADR 0007 and 0014): a person's agents, each one long conversation that the SDK
// harness runs, woken by inputs that wait in a queue, by timers, and by events.

import type {
  InputBody,
  Part,
  ReasoningLevel,
  ToolMode,
  ToolRun,
} from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { AskUserAnswer } from '@workers-intelligence-commons/question-tools'
import type { Action, Resource } from '../authz/port.ts'
import type { Cap } from '../quotas/port.ts'
import type { Result } from '../result.ts'

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
export type UnknownAgent = { readonly _tag: 'UnknownAgent'; readonly agentId: string }

/**
 * - `agent`: one of the person's agents, listed in their index stream.
 * - `sub-agent`: started by another agent through lineage; shown under its parent, ends with its
 *   task.
 * - `thread`: a loose thread, a conversation attached to no agent, kept but not listed.
 */
export type AgentKind = 'agent' | 'sub-agent' | 'thread'

/**
 * An agent and its conversation, which share one identifier. Whether it is stopped is Wica's
 * state, never the harness's.
 */
export type Agent = {
  readonly id: string
  /** The person the agent works for. */
  readonly owner: string
  /** The organization the agent spends for, when it does. */
  readonly organizationId: string | null
  readonly kind: AgentKind
  /** The agent that started a sub-agent; `null` for the others. */
  readonly parentId: string | null
  /** The agent's name, or a loose thread's title. */
  readonly name: string
  /** Written into the conversation when it opens, and kept from then on. */
  readonly instructions: string
  /** The model the agent calls, as Wica's model catalog names it; `null` for Wica's default. */
  readonly model: string | null
  readonly toolMode: ToolMode
  readonly stopped: boolean
  /** The secret part of the agent's webhook address, or `null` when it has none. */
  readonly webhookToken: string | null
  /** For a loose thread turned into an agent, that agent. */
  readonly promotedTo: string | null
  readonly createdAt: Date
}

/**
 * An agent as the authorization sees it (ADR 0004): owned by its person, visible to them alone,
 * a loose thread as a thread. A guest's thread is owned by the guest's owner id.
 */
export function agentResource(agent: Pick<Agent, 'id' | 'owner' | 'kind'>): Resource {
  return {
    kind: agent.kind === 'thread' ? 'thread' : 'agent',
    id: agent.id,
    placement: {
      owner: { kind: 'person', personId: agent.owner },
      visibility: { level: 'private' },
    },
  }
}

/** The action that sees the agent or the loose thread, and the one that talks to it. */
export const seeing = (agent: Pick<Agent, 'kind'>): Action =>
  agent.kind === 'thread' ? 'thread.see' : 'agent.see'
export const talking = (agent: Pick<Agent, 'kind'>): Action =>
  agent.kind === 'thread' ? 'thread.talk' : 'agent.talk'

/** What can change on an agent after it was created. */
export type AgentChange = Partial<
  Pick<Agent, 'name' | 'model' | 'stopped' | 'webhookToken' | 'promotedTo'>
>

/** Who set a timer. */
export type TimerSetter = 'agent' | 'person'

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
export type WakeSource =
  /**
   * The person; `actionId` names the action the person's client sent, so the client confirms the
   * item it showed at once when the item comes back through the stream.
   */
  | { readonly kind: 'person'; readonly actionId?: string }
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
  | { readonly kind: 'agent'; readonly agentId: string }
  /** The end of a background call, such as one on a machine. */
  | { readonly kind: 'background'; readonly callId: string }
  /** Work Wica itself asks for, such as the outcome of a compaction the agent requested. */
  | { readonly kind: 'wica' }

/** An input that waits for its agent, with where it comes from. */
export type Wake = {
  readonly source: WakeSource
  readonly input: InputBody
  /** Delivers the input once, however many times it is queued under the same key. */
  readonly key?: string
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
 * the quiet hours. `from` and `to` are minutes after midnight; `from > to` spans midnight.
 */
export type QuietHours = {
  readonly from: number
  readonly to: number
  /** An IANA time zone, such as `Europe/Paris`. */
  readonly timeZone: string
  readonly passes: Urgency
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
 * Storage of agents, their queues, timers, pinned memories and notification settings. On failure
 * nothing has changed. Creating or changing an agent of kind `agent` or `sub-agent` writes its
 * entry into its person's index stream in the same transaction; a loose thread has none.
 */
export interface AgentStore {
  createAgent(agent: Agent): Promise<Result<Agent, StorageUnavailable>>
  agent(id: string): Promise<Result<Agent | null, StorageUnavailable>>
  /** The person's agents of `kind`, oldest first. */
  agentsOf(owner: string, kind: AgentKind): Promise<Result<readonly Agent[], StorageUnavailable>>
  /** The sub-agents `parentId` started, oldest first. */
  childrenOf(parentId: string): Promise<Result<readonly Agent[], StorageUnavailable>>
  updateAgent(
    id: string,
    change: AgentChange,
  ): Promise<Result<Agent, StorageUnavailable | UnknownAgent>>
  /**
   * Marks the loose thread `threadId` as promoted to `agentId` when it was not yet: `false` when
   * another promotion came first, so that two promotions never both go through.
   */
  claimPromotion(threadId: string, agentId: string): Promise<Result<boolean, StorageUnavailable>>
  agentByWebhook(token: string): Promise<Result<Agent | null, StorageUnavailable>>
  /**
   * Gives every loose thread of `from` to `to`, as one step, such as a guest's threads to the
   * person who signed in from the same browser; returns how many changed hands. Loose threads have
   * no entry in an index stream, so none changes.
   */
  giveThreads(from: string, to: string): Promise<Result<number, StorageUnavailable>>
  /**
   * The person's loose threads whose title holds every word of `query`, case ignored, newest
   * first, at most `limit`.
   */
  searchThreads(
    owner: string,
    query: string,
    limit: number,
  ): Promise<Result<readonly Agent[], StorageUnavailable>>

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
  /** Records a request to stop the agent's current work, which `takeStop` reads once. */
  requestStop(agentId: string): Promise<Result<void, StorageUnavailable>>
  /** Whether a stop was requested since the last call, and clears it. */
  takeStop(agentId: string): Promise<Result<boolean, StorageUnavailable>>

  /** Adds or replaces the timer with this identifier. */
  setTimer(timer: Timer): Promise<Result<void, StorageUnavailable>>
  /** Removes the agent's timer; `false` when it had none with this identifier. */
  cancelTimer(agentId: string, timerId: string): Promise<Result<boolean, StorageUnavailable>>
  timersOf(agentId: string): Promise<Result<readonly Timer[], StorageUnavailable>>
  /** Timers due at `now`, oldest due first, at most `limit`. */
  dueTimers(now: Date, limit: number): Promise<Result<readonly Timer[], StorageUnavailable>>
  /** When the next timer is due, for a platform that sets an alarm; `null` without timers. */
  nextTimerAt(): Promise<Result<Date | null, StorageUnavailable>>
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
  | UnknownAgent
  /** The agent is a loose thread, which has no timer, no pinned memory and no sub-agent. */
  | { readonly _tag: 'NotAnAgent'; readonly agentId: string }
  /** The agent belongs to someone else. */
  | { readonly _tag: 'Forbidden'; readonly agentId: string }
  /** No target of the person waits for this confirmation. */
  | { readonly _tag: 'UnknownConfirmation' }
  /** The agent is stopped; it takes no input until it is started again. */
  | { readonly _tag: 'AgentStopped'; readonly agentId: string }
  | { readonly _tag: 'InvalidTimer'; readonly reason: string }
  /** A budget or a wake-up limit the quotas refused. */
  | { readonly _tag: 'InvalidLimit'; readonly reason: string }
  /** The person is not a member of the organization the agent would spend for. */
  | { readonly _tag: 'NotAMember'; readonly organizationId: string }
  /** The loose thread already became the agent `promotedTo`. */
  | { readonly _tag: 'AlreadyPromoted'; readonly agentId: string; readonly promotedTo: string }
  /** Wica has no such thing, such as a notification channel it does not send on. */
  | { readonly _tag: 'NotOffered'; readonly reason: string }
  /** The person had Wica send as many confirmation emails as it sends in a day. */
  | { readonly _tag: 'DailyLimitReached'; readonly reason: string }

/** What a person asks of a new agent. */
export type NewAgent = {
  readonly name: string
  readonly instructions?: string
  readonly model?: string | null
  readonly organizationId?: string | null
  readonly toolMode?: ToolMode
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

/**
 * The agents of Wica, as Wica's API and other modules use them. Every operation that names
 * a person acts only on that person's agents, and fails with `Forbidden` on someone else's; who
 * may act as that person on an agent is the authorization module's decision, which callers ask
 * first. A guest's loose threads belong to the guest's owner id.
 * Operations that wake an agent queue the wake-up and return; the agent runs in the background.
 */
export interface Agents {
  create(personId: string, agent: NewAgent): Promise<Result<Agent, AgentFailure>>
  /** The person's agents, without sub-agents and loose threads. */
  list(personId: string): Promise<Result<readonly Agent[], AgentFailure>>
  /**
   * Every conversation of the person: their agents, the sub-agents those started and their loose
   * threads, each kind oldest first.
   */
  everything(personId: string): Promise<Result<readonly Agent[], AgentFailure>>
  get(personId: string, agentId: string): Promise<Result<Agent, AgentFailure>>
  /**
   * The agent or loose thread, whoever it belongs to, or `null`: what the authorization decides
   * on before a caller acts as its owner.
   */
  find(agentId: string): Promise<Result<Agent | null, AgentFailure>>
  /** The sub-agents an agent started, which Wica shows under it. */
  children(personId: string, agentId: string): Promise<Result<readonly Agent[], AgentFailure>>
  rename(personId: string, agentId: string, name: string): Promise<Result<Agent, AgentFailure>>
  /** A stopped agent takes no input until it is started again; its queue waits. */
  setStopped(
    personId: string,
    agentId: string,
    stopped: boolean,
  ): Promise<Result<Agent, AgentFailure>>

  /** Starts a loose thread with a title; the person's first message follows through `send`. */
  startThread(personId: string, title: string): Promise<Result<Agent, AgentFailure>>
  searchThreads(personId: string, query: string): Promise<Result<readonly Agent[], AgentFailure>>
  /**
   * Gives every loose thread of a guest to the person, once the guest signed in; returns how many
   * changed hands.
   */
  takeGuestThreads(personId: string, guestOwner: string): Promise<Result<number, AgentFailure>>
  /** Turns a loose thread into an agent, whose conversation starts with the thread. */
  promoteThread(
    personId: string,
    threadId: string,
    agent: NewAgent,
  ): Promise<Result<Agent, AgentFailure>>

  /** A message from the person. While the agent works, it enters at the next model call. */
  send(
    personId: string,
    agentId: string,
    parts: readonly Part[],
    reasoning?: ReasoningLevel,
    /** The client's identifier of the action: a message sent again under it is delivered once. */
    actionId?: string,
  ): Promise<Result<void, AgentFailure>>
  /** The person's decision on a call that waits for their permission. */
  decide(
    personId: string,
    agentId: string,
    callId: string,
    decision: PermissionDecision,
  ): Promise<Result<void, AgentFailure>>
  /** The person's answer to a question the agent asked with `ask_user`. */
  answer(
    personId: string,
    agentId: string,
    callId: string,
    answer: AskUserAnswer,
  ): Promise<Result<void, AgentFailure>>
  /**
   * The person's answer to a question a tool asked while it ran, such as an MCP server's
   * (MCP elicitation): the call runs again with it.
   */
  answerTool(
    personId: string,
    agentId: string,
    callId: string,
    answer: unknown,
  ): Promise<Result<void, AgentFailure>>
  /** The stop button: interrupts the agent's work. */
  interrupt(personId: string, agentId: string): Promise<Result<void, AgentFailure>>
  /** Goes on with unfinished work, after a failed model call or a paused turn. */
  resume(personId: string, agentId: string): Promise<Result<void, AgentFailure>>

  setTimer(
    personId: string,
    agentId: string,
    timer: TimerRequest,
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
   * Fires the due timers, sends the notifications whose quiet hours ended, and runs the queues
   * left waiting. The platform calls it on a schedule or an alarm. Returns when the next timer is
   * due, `null` without timers.
   */
  tick(): Promise<Result<Date | null, AgentFailure>>
}
