// The agents module (ADR 0007, 0014, 0023 and 0033): a person's conversations, with an agent or
// none, each one long conversation that the SDK harness runs, woken by inputs that wait in a queue,
// by timers and by events.

import type { Look } from '../look/port.ts'
import type { Sheet } from '../sheet/port.ts'
import type { Stale } from '../shelf/port.ts'
import type { Agreement, Lasting } from '../services/port.ts'
import type {
  InputBody,
  Part,
  ReasoningLevel,
  ToolMode,
} from '@workers-intelligence-commons/harness'
import type { AskUserAnswer } from '@workers-intelligence-commons/question-tools'
import type {
  BranchRecord,
  PostponeTimerBody,
  Stopper,
  Language,
  WiconseilView,
} from '@workers-intelligence-commons/wica-client/api'
import { journalId } from '@workers-intelligence-commons/wica-client/protocol'
/** Who makes a conversation, when it is not the person in Wica's interface or in their editor. */
export type Maker =
  | {
      readonly kind: 'agent'
      readonly conversationId: string
      /** It makes a copy someone else wrote (ADR 0109), which takes no answer that lets it go ahead. */
      readonly copies?: true
    }
  /** `program` is the key or the client it comes in with; `grants`, what its credential may use. */
  | { readonly kind: 'program'; readonly program: string | undefined; readonly grants: Grants }

export type { AnswerState } from './answer.ts'
import { type Grants, placed } from '../authz/port.ts'
import type { FilesFull } from '../files/port.ts'
import type { Cap } from '../quotas/port.ts'
import type { Result } from '../result.ts'
import type { SeenMark } from '../seen/port.ts'
import type { SkillText } from '../skills/port.ts'

/** Days a conversation stays in the trash before Wica erases it (ADR 0027). */
export const TRASH_DAYS = 30

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
export type UnknownConversation = {
  readonly _tag: 'UnknownConversation'
  readonly conversationId: string
}

/**
 * What a conversation is (ADR 0023, 0057), when it is not a conversation without agent:
 * - `agent`: one of the person's agents, and its direct conversation with them, under the same
 *   identifier;
 * - `channel`: a channel, which keeps what the person and its agents said there, and which Wica
 *   never runs itself;
 * - `seat`: the journal one agent keeps of one channel, which Wica runs as that agent.
 *
 * Every agent is of the same kind: there are no sub-agents (ADR 0057).
 */
export type AgentKind = 'agent' | 'channel' | 'seat'

/** What another place did not answer: how many times in a row, and when to ask it again. */
export type Tries = { readonly times: number; readonly at: string }

/**
 * What a channel has still to hand to its agents: a message of its journal, or its welcome to one
 * that joins. It is kept before it goes and until every place took it, so a stop loses none.
 */
export type Handing =
  | {
      readonly kind: 'message'
      readonly id: string
      readonly wake: readonly string[]
      readonly told: readonly string[]
      /** The limit held it, and it wakes anew. */
      readonly again?: boolean
      /** Where each agent's journal is rewritten first. */
      readonly rewrites?: Readonly<Record<string, SeatRewrite>>
      readonly tries?: Tries
    }
  | {
      readonly kind: 'welcome'
      /** The agent that joins. */
      readonly id: string
      /** How much the channel held then. */
      readonly at: number
      readonly tries?: Tries
    }

/** Where a seat's journal is rewritten: before which of its items, and from how many rewrites. */
export type SeatRewrite = { readonly before: string; readonly from: number }

/**
 * Where a channel or a seat stands (ADR 0057). A conversation between two agents is a channel of
 * two, `between`, whose first agent began it. `house` is the conversation without agent
 * in which Wica's house crab sets Wica up with its person, one per person (`house.ts`). `newcomer`
 * is the one in which a person makes a new agent by talking with it (`newcomer.ts`, ADR 0074).
 */
export type Place =
  | {
      readonly kind: 'channel'
      /** Its agents, in the order they joined. */
      readonly members: readonly string[]
      /** A conversation between two agents, rather than a channel the person named. */
      readonly between: boolean
      /** Replies of agents since the person last wrote there, which a limit stops. */
      readonly replies: number
      /** A message of an agent that the limit holds back until the person lets them go on. */
      readonly held: HeldMessage | null
      /**
       * The journal each agent had in the channel, by the journal of the channel the person saw
       * then, so that showing a branch of the channel shows the agents' own (ADR 0033, 0061).
       */
      readonly seatBranches?: Readonly<Record<string, Readonly<Record<string, number>>>>
      /** What is still to hand to agents, which a stop or a failure may cut short (ADR 0082). */
      readonly handing?: readonly Handing[]
      /** Set for a Wiconseil (ADR 0107), whose agents never receive what the others answer. */
      readonly wiconseil?: Wiconseil
    }
  | {
      readonly kind: 'seat'
      /** The channel the seat is in. */
      readonly channel: string
      /** The agent whose journal of the channel it is. */
      readonly agent: string
      /** Since when it may owe the channel a reply, which a stop or a failure may cut short. */
      readonly owes?: string
      /** The channel did not take that reply. */
      readonly tries?: Tries
      /** The agent leaves the channel, whose place was not told yet. */
      readonly leaving?: Tries
    }
  | { readonly kind: 'house' }
  | {
      readonly kind: 'newcomer'
      /** The agent it made, which ends it; `null` until then. */
      readonly made: string | null
      /** The organization it left because the person may not make an agent for it any more. */
      readonly left?: string
    }

/**
 * Where the card of a Wiconseil stands (ADR 0107). `asked`: the last agent asked to write it, from
 * whose answers, and how many were asked before it did; `null` until one is.
 */
export type Wiconseil = {
  readonly asked: {
    readonly times: number
    readonly writer: string
    readonly of: readonly string[]
    /** When that was; absent for one an older version asked. */
    readonly at?: string
  } | null
  readonly written: boolean
}

/** Where the card of the channel stands, as its readers have it, when it is a Wiconseil. */
export const wiconseilOf = ({
  wiconseil,
}: Extract<Place, { kind: 'channel' }>): { readonly wiconseil?: WiconseilView } => {
  if (wiconseil === undefined) return {}
  const { asked, written } = wiconseil
  return { wiconseil: { asked: asked && { writer: asked.writer, of: asked.of }, written } }
}

/** A conversation led by a crab of Wica, and whether a model that may answer it talks there now. */
export type LedOpened = {
  readonly conversation: Conversation
  readonly talks: boolean
  /** The agent it made, once it is over (ADR 0074). */
  readonly made?: string
  /**
   * The organization the person asked for, or was making it for, and may not any more: it works for
   * the person now, and says so until they choose or may again.
   */
  readonly returned?: string
}

/** Whether the conversation is the one in which the house crab sets Wica up with its person. */
export const isHouse = (conversation: Pick<Conversation, 'place'>): boolean =>
  conversation.place?.kind === 'house'

/** Whether the conversation is one in which the person makes a new agent (ADR 0074). */
export const isNewcomer = (conversation: Pick<Conversation, 'place'>): boolean =>
  conversation.place?.kind === 'newcomer'

/** Whether the conversation has a page of its own, so that no list and no search shows it. */
export const isAside = (conversation: Pick<Conversation, 'place'>): boolean =>
  isHouse(conversation) || isNewcomer(conversation)

/** A message of an agent in a channel, which waits for the person to let the agents go on. */
export type HeldMessage = {
  readonly from: string
  /** The identifier of the message in the channel. */
  readonly message: string
  readonly text: string
  /** The agents it would wake. */
  readonly to: readonly string[]
}

/** The agent a seat runs as, or the conversation's own identifier for any other conversation. */
export const selfOf = (conversation: Pick<Conversation, 'id' | 'place'>): string =>
  conversation.place?.kind === 'seat' ? conversation.place.agent : conversation.id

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
  /**
   * The people other than its owner who asked for the turn under way (ADR 0082), which the runner
   * says as the turn goes; the storage keeps none of it.
   */
  readonly askedBy?: readonly string[]
  /**
   * Those of them whose words the turn began with, or took in since: someone whose earlier request
   * got no answer is in `askedBy` alone. The turn is paid as they are (ADR 0089).
   */
  readonly begunBy?: readonly string[]
  /** Whether a timer that repeats began it. */
  readonly repeats?: boolean
  /** The organization the conversation spends for, when it does. */
  readonly organizationId: string | null
  /** The kind of agent whose conversation this is; `null` for a conversation without agent. */
  readonly agent: AgentKind | null
  /**
   * The agent that made this one (ADR 0057), whose budget it spends from until the person gives it
   * a budget of its own; `null` for the others.
   */
  readonly madeBy: string | null
  /** For a channel or a seat, where it stands; `null` for the others. */
  readonly place: Place | null
  /** The conversation's title, which is its agent's name when it has one. */
  readonly title: string
  /**
   * The instructions the person wrote for an agent made before ADR 0035, or those an earlier
   * sub-agent received from its maker; empty for the others. They follow Wica's own instructions
   * in every journal of the
   * conversation.
   */
  readonly instructions: string
  /**
   * The model the conversation calls, as Wica's model catalog names it; `null` for the one the
   * levels above it choose (ADR 0065).
   */
  readonly model: string | null
  /**
   * The thinking level that goes with `model` when the person's message names none; `null` leaves
   * it to the provider.
   */
  readonly reasoning: ReasoningLevel | null
  readonly toolMode: ToolMode
  readonly stopped: boolean
  /** The secret part of the agent's webhook address, or `null` when it has none. */
  readonly webhookToken: string | null
  /**
   * How many journals the conversation made after its first, by rewrites (ADR 0033, 0061) and by
   * new conversations of its thread (ADR 0057): the highest number `journalId` gave one.
   */
  readonly rewrites: number
  /**
   * The journal the person sees and the agent continues, by its number: the branch of the open
   * conversation of the thread they chose (ADR 0061).
   */
  readonly branch: number
  /** Every branch a rewrite made in the thread, oldest first (ADR 0061). */
  readonly branches: readonly Branch[]
  /**
   * The journals of the earlier conversations of the thread, oldest first, each as it was when
   * the next one began (ADR 0057).
   */
  readonly earlier: readonly number[]
  /**
   * What the agent gets of each kind (ADR 0033, 0040): its Connectors, machines, skills and model
   * accesses, by identifier, or `null` for every one its person may use. A conversation without
   * agent gets every one; nothing reaches an agent beyond its grants, nor beyond its person's
   * rights.
   */
  readonly grants: Grants
  /**
   * The person changed the conversation's tools since its journal opened, such as its
   * Connectors: the person's next message rewrites it, so that the tools are listed again.
   */
  readonly toolsChanged: boolean
  /**
   * How the person arranges their list (ADR 0057), which changes nothing but what they see: the
   * folder it is in, or `null`; whether it is a favorite, kept at the top; whether it is hidden,
   * which sends no notification of it.
   */
  readonly folder: string | null
  readonly favorite: boolean
  readonly hidden: boolean
  /** The sheet of a long errand on the wall of its room (ADR 0102); `null` when none was hung. */
  readonly sheet: Sheet | null
  /** What an agent's crab wears and its room holds (ADR 0108); `null` when nobody chose anything. */
  readonly look: Look | null
  readonly createdAt: Date
  /**
   * When the conversation went in its person's trash (ADR 0027), `null` outside it. A
   * conversation in the trash takes no input, and its timers wait.
   */
  readonly deletedAt: Date | null
}

/** A journal a rewrite made (ADR 0061), as `BranchRecord` says. */
export type Branch = BranchRecord

/** The journal the harness continues and the interface shows. */
export const currentJournal = (conversation: Pick<Conversation, 'id' | 'branch'>): string =>
  journalId(conversation.id, conversation.branch)

/**
 * Every journal a conversation may hold, the current one included, and the next one, which a
 * rewrite that stopped half-way may have started: what erasing the conversation removes.
 */
export const journalsOf = (conversation: Pick<Conversation, 'id' | 'rewrites'>): string[] =>
  Array.from({ length: conversation.rewrites + 2 }, (_, n) => journalId(conversation.id, n))

/**
 * A conversation as the authorization sees it (ADR 0004): owned by its person and visible to them
 * alone, whether it has an agent or not, and made for the organization it spends for, which has a
 * say in what its person does there (ADR 0040).
 */
export const conversationResource = (
  conversation: Pick<Conversation, 'id' | 'owner' | 'organizationId'> &
    Partial<Pick<Conversation, 'agent' | 'place'>>,
): ReturnType<typeof placed> => ({
  ...placed(
    'conversation',
    conversation.id,
    {
      owner: { kind: 'person', personId: conversation.owner },
      visibility: { level: 'private' },
    },
    conversation.organizationId,
  ),
  // A seat is a part of its channel, and a question without an agent is its person's alone.
  sharedAs:
    conversation.place?.kind === 'channel'
      ? { kind: 'channel', id: conversation.id }
      : conversation.agent != null && conversation.place == null
        ? { kind: 'agent', id: conversation.id }
        : null,
})

/**
 * What can change on a conversation after it was created. `organizationId`, whom it spends for,
 * changes only on the house crab's: setup goes on with whoever pays for a model.
 */
export type ConversationChange = Partial<
  Pick<
    Conversation,
    | 'title'
    | 'organizationId'
    | 'madeBy'
    | 'place'
    | 'folder'
    | 'favorite'
    | 'hidden'
    | 'model'
    | 'reasoning'
    | 'stopped'
    | 'webhookToken'
    | 'rewrites'
    | 'branch'
    | 'branches'
    | 'earlier'
    | 'grants'
    | 'toolsChanged'
  >
> & {
  /** With `grants`, what the person accepts of the skills someone else wrote (ADR 0082). */
  readonly accepts?: ReadonlyMap<string, SkillText>
}

/** The identifier of the timer that sends a turn's deadline back as a timeout. */
export const DEADLINE_TIMER = 'deadline'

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
  /** Who asked for it, when it was not the agent's owner: it goes with their access (ADR 0082). */
  readonly askedBy: string | null
  /** What the timer is for, as its setter wrote it; the agent reads it when the timer fires. */
  readonly note: string
  readonly nextAt: Date
  readonly everyMs: number | null
  /**
   * When the next time of a timer that repeats would have come, had this one not been moved to
   * `nextAt`: the times after it still count from there. `null` when it was not moved.
   */
  readonly movedFrom: Date | null
}

/** What a check answered the last time it ran. */
export type CheckAnswer = {
  readonly at: Date
  readonly answer: 'no' | 'yes' | 'failed'
  /** The prompt of a yes, or why it failed. */
  readonly text: string | null
  /** The people other than the agent's owner who wrote what the run read, which `text` may hold. */
  readonly readFrom?: readonly string[]
}

/** A run of a check under way, which goes on after a restart of Wica or once the person answered. */
export type CheckRun = {
  readonly id: string
  /** When it started, which its script reads as the time throughout. */
  readonly at: Date
  /** `waiting` for the person's answer to a call, or `held` since someone stopped it. */
  readonly state: 'running' | 'waiting' | 'held'
  /** How many times it was taken up after it was cut short, such as by a restart. */
  readonly tries: number
  /** How many times it was stopped, so that whoever ran it before a stop knows it from its own. */
  readonly stops: number
  /** The calls it made with their replies, sealed; `null` before the first. */
  readonly sealed: string | null
  /** The calls that wait for the person, by their identifiers. */
  readonly asks: readonly string[]
  /** The person answered while the run was not yet waiting: it goes on at once. */
  readonly answered: boolean
  /** The tools whose call was cut short, so that nobody knows whether it acted. */
  readonly unknown: readonly string[]
}

/**
 * A check of an agent (ADR 0076): a script Wica runs every `everyMs`, without a model, which says
 * whether to wake the agent and with what words.
 */
export type Check = {
  readonly id: string
  readonly agentId: string
  /** What it watches for, as the agent wrote it. */
  readonly note: string
  readonly script: string
  readonly everyMs: number
  /**
   * When Wica looks at it next: its next run or, while it runs, when the run counts as cut short.
   * `null` while it waits for the person, and once it stopped after its failures.
   */
  readonly nextAt: Date | null
  /** The trust of the turn that wrote it, never the person's own. */
  readonly trust: 'known' | 'untrusted'
  /** Who asked for it, when it was not the agent's owner: it goes with their access (ADR 0082). */
  readonly askedBy: string | null
  /** What its last run kept for the next, as JSON; `null` when none did. */
  readonly remembered: string | null
  /** The runs that failed in a row. */
  readonly failures: number
  readonly last: CheckAnswer | null
  readonly run: CheckRun | null
  /** Grows by one at each change, so that two processes never both make one. */
  readonly version: number
  readonly createdAt: Date
}

export type CheckKey = Pick<Check, 'agentId' | 'id'>

export type CheckChange = Partial<
  Pick<Check, 'nextAt' | 'remembered' | 'failures' | 'last' | 'run'>
>

/** Where a wake-up comes from. The journal item of the wake-up carries it in its `meta.wake`. */
export type { Stopper }

/** What the person saw of a call as they wrote about it, besides its input as it was made. */
export type Saw = Agreement & { readonly changes?: Readonly<Record<string, unknown>> }

/** Someone the conversation is shared with, whose words are never its owner's (ADR 0082). */
export type Someone = { readonly personId: string; readonly name: string }

/**
 * Where a wake-up comes from, with the people other than the owner who asked for it (ADR 0082), such
 * as whoever had the agent that writes write. Someone who writes themself is named by `someone`.
 */
export type WakeSource = WakeOrigin & {
  readonly askedBy?: readonly string[]
  /**
   * Those who only wrote what the wake-up says or was made from, such as a text that the script of a
   * check read. They limit the turn, and it needs no access of theirs.
   */
  readonly readFrom?: readonly string[]
}

export type WakeOrigin =
  /**
   * The person; `actionId` names the action the person's client sent, so the client confirms the
   * item it showed at once when the item comes back through the stream.
   */
  | {
      readonly kind: 'person'
      /** Who, when it is not the conversation's owner. */
      readonly someone?: Someone
      /** They wrote it in their editor, which then shows the conversation. */
      readonly editor?: true
      /**
       * The person answered a request of the agent with a sentence instead of a button: the item
       * of that answer carries this, and the agent reads the sentence (ADR 0056).
       */
      readonly sentence?: true
      /**
       * Where the sentence is about the sheet as it showed then (ADR 0074): who the call was for,
       * and what the person had changed in it.
       */
      readonly saw?: Saw
      /** The message of a channel this is, by its identifier there (ADR 0057). */
      readonly said?: string
      readonly actionId?: string
      /** The model the person chose for this message, which the agent calls from then on. */
      readonly model?: string
      /** The level of reasoning they chose for it, when the harness has no place for it. */
      readonly reasoning?: ReasoningLevel
    }
  | {
      readonly kind: 'timer'
      readonly timerId: string
      readonly setBy: TimerSetter
      /** The time the timer was due; it fired later when Wica was down. */
      readonly due: string
      /** How many earlier times it missed, which fire with this one. */
      readonly missed: number
      /**
       * What a timer that fires once was for: it left its agent's timers as it fired, and goes back
       * there when the agent may not wake.
       */
      readonly once?: string
    }
  /**
   * The agent reached its daily limit of wake-ups, which Wica tells the person once a day (ADR
   * 0077); the count starts again at `until`.
   */
  | { readonly kind: 'limit'; readonly limit: number; readonly until: string }
  /** A check of the agent that answered yes, or that stopped and needs repair (ADR 0076). */
  | {
      readonly kind: 'check'
      readonly checkId: string
      readonly answer: 'yes' | 'failed' | 'unknown'
    }
  /** The deadline of a call that waits, from the harness's final state. */
  | { readonly kind: 'deadline' }
  | { readonly kind: 'webhook' }
  | { readonly kind: 'mcp'; readonly server: string }
  /** A page the agent showed, after the person acted in it (ADR 0059); `callId` showed it. */
  | { readonly kind: 'page'; readonly callId: string }
  | {
      readonly kind: 'agent'
      readonly agentId: string
      /** The message of a channel this is, by its identifier there (ADR 0057). */
      readonly said?: string
    }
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
  /** The birth of the agent, with the context its maker gave it. */
  | { readonly kind: 'birth' }
  /**
   * Work Wica itself asks for, such as the outcome of a compaction the agent requested, or what was
   * said in a channel, `said`, for an agent there to read (ADR 0057). `unseen` marks what is said
   * to the model alone, which the conversation does not show the person. Whoever wrote what is
   * `lasting` counts among those who ask for every later turn of the journal, and not only for the
   * next one: the answers a card is written from (ADR 0107).
   */
  | {
      readonly kind: 'wica'
      readonly said?: string
      readonly unseen?: true
      readonly lasting?: true
    }

/**
 * A rewrite of the conversation by the person (ADR 0033), which the input of its wake-up follows:
 * the conversation goes on from a new journal that holds the current one up to `before`, the item
 * the rewrite cuts at. It happens only while the conversation still has `from` rewrites, so a
 * wake-up run again after a failure rewrites once.
 */
export type Rewrite = {
  readonly before: string
  readonly from: number
  /**
   * The journal that holds `before`, by its number, when it is an earlier conversation of the
   * thread: the rewrite then begins a new conversation at the end of the thread (ADR 0061).
   * Absent, `before` is in the journal the person sees, and the rewrite makes a branch of it.
   */
  readonly journal?: number
}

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

/**
 * What a notification is about (ADR 0077): what an agent chose to say, what it waits for, that it
 * stopped, or that those of a channel wait. `places` are those of its items in `journal`, which the person sees (ADR 0075).
 */
export type NotificationAbout =
  | {
      readonly kind: 'news' | 'stopped'
      readonly journal: string
      readonly places: readonly number[]
    }
  | {
      readonly kind: 'question' | 'permission'
      readonly journal: string
      readonly places: readonly number[]
      readonly callIds: readonly string[]
    }
  /** A check of the agent that waits for the person (ADR 0076). */
  | { readonly kind: 'check'; readonly checkId: string }
  /** A channel whose agents wait for the person to let them go on (ADR 0057). */
  | { readonly kind: 'held' }
  /** The person asked for it, to try where their notifications arrive. */
  | { readonly kind: 'test' }

export type Notification = {
  readonly personId: string
  /** The conversation it comes from. */
  readonly agentId: string
  /** What a channel only the person reads says: who needs them, then what for. */
  readonly title: string
  readonly text: string
  readonly urgency: Urgency
  readonly about: NotificationAbout
  /** Who needs the person, for a channel that shows on a screen others may see. */
  readonly who: {
    /** The agent, whose notifications gather. */
    readonly id: string
    readonly name: string
  }
  /** Where it is read, as an address of the interface without its base path (ADR 0041). */
  readonly path: string
}

/** A notification as a channel carries it, under an identifier that never changes. */
export type NamedNotification = Notification & { readonly id: string }

/** A destination of notifications the person set: one channel, its address and what passes. */
export type ChannelTarget =
  | {
      readonly channel: 'web-push'
      readonly endpoint: string
      /** The subscription's keys, as the browser's `PushSubscription.toJSON()` gives them. */
      readonly keys: { readonly p256dh: string; readonly auth: string }
      readonly minimum: Urgency
      /** What the person recognizes the device by, such as `Firefox on Android`. */
      readonly name: string
      /** Whether the person turned it off, which keeps it in the list to turn on again. */
      readonly off: boolean
      readonly addedAt: string
      /**
       * How often Wica took notifications back from it since `since`, which browsers count
       * (ADR 0077).
       */
      readonly takenBack?: { readonly since: string; readonly times: number }
    }
  | {
      /** A computer of the person where Wica's application runs, over its connection (ADR 0094). */
      readonly channel: 'computer'
      /** The identifier of the machine. */
      readonly endpoint: string
      readonly minimum: Urgency
      readonly name: string
      readonly off: boolean
      readonly addedAt: string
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

/**
 * Settings as a person gives them. A browser is one of those known, by its endpoint, since only that
 * browser adds itself (`addNotificationDevice`), and one left out stays.
 */
export type GivenNotificationSettings = Pick<NotificationSettings, 'quietHours'> & {
  readonly targets: readonly (
    | Exclude<ChannelTarget, DeviceTarget>
    | Pick<DeviceTarget, 'channel' | 'endpoint' | 'minimum'>
  )[]
}

/** Targets a person may set: enough for their devices and addresses, few enough to send to. */
export const MAX_TARGETS = 10

/** A browser that receives notifications, one device of the person. */
export type PushTarget = Extract<ChannelTarget, { channel: 'web-push' }>

/** A device of the person, which adds itself and which they turn off: a browser or a computer. */
export type DeviceTarget = Extract<ChannelTarget, { channel: 'web-push' | 'computer' }>
export const isDevice = <T extends { readonly channel: ChannelTarget['channel'] }>(
  target: T,
): target is Extract<T, { channel: DeviceTarget['channel'] }> =>
  target.channel === 'web-push' || target.channel === 'computer'
/** A device that asks for the notifications, and what the person calls it. */
export type NewDevice =
  | (Pick<PushTarget, 'channel' | 'endpoint' | 'keys' | 'name'> & {
      /** The address the same browser had before. */
      readonly replaces?: string
    })
  | { readonly channel: 'computer'; readonly endpoint: string; readonly name: string }

/** A target the notifications may go to: one that waits for no confirmation and is not off. */
export const usable = (target: ChannelTarget): boolean =>
  isDevice(target)
    ? !target.off
    : target.channel !== 'email' || target.confirmation?.state !== 'pending'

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
  /** When the person last had Wica send a test, which bounds how often they can; kept likewise. */
  readonly testedAt?: string
}

/** A confirmation link Wica sent to an address. */
export type SentConfirmation = {
  readonly address: string
  /** SHA-256 of the link's secret, base64url. */
  readonly tokenHash: string
  readonly sentAt: string
}

/**
 * A notification Wica keeps: until it goes, at `until`, then, once sent, for as long as it may
 * show somewhere and the person has not seen what it is about.
 */
export type KeptNotification = NamedNotification & {
  readonly until: Date
  readonly sentAt: Date | null
}

export type ClaimTaken = { readonly _tag: 'ClaimTaken'; readonly holder: string }

/** Words of a search, each matched case ignored as a part of the title. */
export const titleWords = (query: string): string[] =>
  query
    .toLowerCase()
    .split(/\s+/u)
    .filter((w) => w !== '')

/**
 * Storage of conversations, their agents, queues, timers, pinned memories and notification
 * settings. On failure nothing has changed. Creating or changing a conversation writes its entry
 * into its person's index stream in the same transaction: `agent:<id>` for an agent,
 * `channel:<id>` for a channel, `conversation:<id>` for a conversation without agent, and
 * `seat:<id>` for a seat, which says only where its journal is now. A timer that waits has its own,
 * `timer:<agentId>/<id>`, which follows it in the same way: it changes when the timer is set, moved,
 * put back or fires again, and goes when it is cancelled, fires for the last time or is erased.
 */
export interface AgentStore {
  /**
   * Makes the room of a conversation that is about to be made, so that what is copied into it names
   * a room that exists (ADR 0082). Asked again for the same room, it changes nothing.
   */
  openRoom(id: string, personId: string): Promise<Result<void, StorageUnavailable>>
  /**
   * With `first`, its first wake-up is queued in the same transaction, at its time of creation: a
   * conversation that must run once as it is made is never there without it.
   */
  createConversation(
    conversation: Conversation,
    first?: Wake,
  ): Promise<Result<Conversation, StorageUnavailable>>
  conversation(id: string): Promise<Result<Conversation | null, StorageUnavailable>>
  /**
   * The channels with something still to hand to agents, but for those in the trash, and the seats
   * that may owe a reply or have a channel to leave, by identifier, whoever they are of.
   */
  cutShort(): Promise<Result<readonly string[], StorageUnavailable>>
  /** The person's agents of `kind`, or their conversations without agent for `null`, oldest first. */
  agentsOf(
    owner: string,
    kind: AgentKind | null,
  ): Promise<Result<readonly Conversation[], StorageUnavailable>>
  /** The seats of the agent, in every channel, or those in the channel, whoever they belong to. */
  seatsOf(id: string): Promise<Result<readonly Conversation[], StorageUnavailable>>
  /** The channels the agent is in, whoever they belong to, oldest first. */
  channelsWith(agentId: string): Promise<Result<readonly Conversation[], StorageUnavailable>>
  updateConversation(
    id: string,
    change: ConversationChange,
  ): Promise<Result<Conversation, StorageUnavailable | UnknownConversation>>
  /**
   * Writes the sheet of a conversation if it is still at `revision` (ADR 0102), 0 for none: of two
   * changes made from the same sheet, the second finds it `Stale` and changes nothing.
   */
  writeSheet(
    id: string,
    sheet: Sheet,
    revision: number,
  ): Promise<Result<Conversation, StorageUnavailable | UnknownConversation | Stale>>
  /**
   * Writes the look of an agent if it is still at `revision` (ADR 0108), 0 for none, and gives it to
   * the index: of two changes made from the same look, the second finds it `Stale`.
   */
  writeLook(
    id: string,
    look: Look,
    revision: number,
  ): Promise<Result<Conversation, StorageUnavailable | UnknownConversation | Stale>>
  agentByWebhook(token: string): Promise<Result<Conversation | null, StorageUnavailable>>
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
   * Puts the conversation in the trash at `at`; one already in the trash keeps its date. With
   * `null`, takes it out of the trash. Its index entry changes with it. Returns the conversation as
   * it is after.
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
   * held notifications, embeddings and journal heads, and
   * their entries in their persons' index streams. Their journals' own streams are the caller's to
   * erase. An identifier no conversation has changes nothing.
   */
  erase(ids: readonly string[]): Promise<Result<void, StorageUnavailable>>
  /** The timers that wait and the checks that go on which this person asked agents of others for. */
  askedBy(
    personId: string,
  ): Promise<
    Result<
      { readonly timers: readonly Timer[]; readonly checks: readonly Check[] },
      StorageUnavailable
    >
  >
  /** Forgets the person's notification settings and held notifications. */
  forgetPerson(personId: string): Promise<Result<void, StorageUnavailable>>

  /**
   * The pinned memory of the agent, empty when it wrote none: what an agent made before notes kept,
   * which becomes its general note (ADR 0058).
   */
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
  /** Those of `ids` that someone runs at `now`. */
  running(ids: readonly string[], now: Date): Promise<Result<readonly string[], StorageUnavailable>>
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

  /** Adds or replaces the timer with this identifier, a cancelled one included. */
  setTimer(timer: Timer): Promise<Result<void, StorageUnavailable>>
  /**
   * Cancels the agent's timer at `at`; `false` when none with this identifier waits. It no longer
   * fires and is in no list, and `restoreTimer` can put it back. The agent's timers cancelled
   * before `keptSince` are forgotten.
   */
  cancelTimer(
    agentId: string,
    timerId: string,
    at: Date,
    keptSince: Date,
  ): Promise<Result<boolean, StorageUnavailable>>
  /**
   * Puts back, as it was, the timer cancelled at `since` or later, and returns it; `null` when there
   * is none. One whose time passed meanwhile is due at once.
   */
  restoreTimer(
    agentId: string,
    timerId: string,
    since: Date,
  ): Promise<Result<Timer | null, StorageUnavailable>>
  /**
   * Moves `timer` to `to` if it still waits for `timer.nextAt`. `false` when it fired, moved or was
   * cancelled first, and then nothing changes. Firing again ends a move: `movedFrom` is then `null`.
   */
  moveTimer(
    timer: Timer,
    to: Pick<Timer, 'nextAt' | 'movedFrom'>,
  ): Promise<Result<boolean, StorageUnavailable>>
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

  /**
   * Keeps a new check, unless its agent has `most` of them already; `false` when it was not kept.
   * Each check is an entry of its person's index stream, which these methods keep as for timers.
   */
  addCheck(check: Check, most: number): Promise<Result<boolean, StorageUnavailable>>
  check(agentId: string, checkId: string): Promise<Result<Check | null, StorageUnavailable>>
  /** The checks of the agent, the oldest first. */
  checksOf(agentId: string): Promise<Result<readonly Check[], StorageUnavailable>>
  /**
   * Ends the agent's check at `at`; `false` when it had none with this identifier. It runs no more
   * and is in no list, until `restoreCheck` puts it back. Its run under way is held with the calls
   * it made, so that whoever ran it changes nothing more. With `null`, nothing of it is kept.
   */
  cancelCheck(
    agentId: string,
    checkId: string,
    at: Date | null,
  ): Promise<Result<boolean, StorageUnavailable>>
  /**
   * Puts back a check ended at `since` or later as it was, with what it remembered. The run it had
   * is due at once, still held, to go on from the calls it made and make none again. `null` when
   * there is none, and `full` when its agent has `most`: it can then still be put back later.
   */
  restoreCheck(
    agentId: string,
    checkId: string,
    since: Date,
    most: number,
  ): Promise<Result<Check | 'full' | null, StorageUnavailable>>
  /** The checks that were ended and are still kept: those of `agentId`, or ended before a moment. */
  endedChecks(
    of: { readonly agentId: string } | { readonly before: Date },
  ): Promise<Result<readonly CheckKey[], StorageUnavailable>>
  /** Erases what is kept of the checks that were ended before a moment. */
  eraseEndedChecks(before: Date): Promise<Result<void, StorageUnavailable>>
  /**
   * The checks to look at at `now`, oldest first, at most `limit`. Those of a conversation in the
   * trash or stopped are left out, and so are those of the agents in `waiting`, as for timers.
   */
  dueChecks(
    now: Date,
    limit: number,
    waiting?: readonly string[],
  ): Promise<Result<readonly Check[], StorageUnavailable>>
  /** When the next check is to be looked at, `null` for none, with the same ones left out. */
  nextCheckAt(waiting?: readonly string[]): Promise<Result<Date | null, StorageUnavailable>>
  /**
   * Changes `check` as one step while it is still at `check.version`, and queues `wake`. Returns it
   * as it is after, or `null` when it changed or was removed meanwhile, and then nothing changes.
   */
  moveCheck(
    check: Check,
    change: CheckChange,
    wake?: { readonly wake: Wake; readonly at: Date },
  ): Promise<Result<Check | null, StorageUnavailable>>

  notificationSettings(personId: string): Promise<Result<NotificationSettings, StorageUnavailable>>
  /** Changes them in one step: `change` gets what they are when it is written. */
  setNotificationSettings(
    personId: string,
    change: NotificationSettings | ((current: NotificationSettings) => NotificationSettings),
  ): Promise<Result<void, StorageUnavailable>>
  /** Keeps a notification to send at its `until`. One kept already under its `id` stays as it is. */
  holdNotification(notification: KeptNotification): Promise<Result<void, StorageUnavailable>>
  /** The notifications not sent yet whose wait ends at `now` or before, oldest first. */
  dueNotifications(now: Date): Promise<Result<readonly KeptNotification[], StorageUnavailable>>
  /** When the first notification not sent yet goes; `null` when none waits. */
  nextNotificationAt(): Promise<Result<Date | null, StorageUnavailable>>
  /** Moves the moment a notification not sent yet goes at. */
  postponeNotification(id: string, until: Date): Promise<Result<void, StorageUnavailable>>
  /** Takes a notification to send it: `false` when another process took or removed it. */
  takeNotification(id: string, at: Date): Promise<Result<boolean, StorageUnavailable>>
  /** The notifications of the person that were sent and not removed since, oldest first. */
  sentNotifications(
    personId: string,
  ): Promise<Result<readonly KeptNotification[], StorageUnavailable>>
  /** Forgets a notification: `false` when it was gone already. */
  releaseNotification(id: string): Promise<Result<boolean, StorageUnavailable>>

  /** The stored vector `source` made of each item that has one, by item identifier. */
  embeddings(
    conversationId: string,
    source: string,
  ): Promise<Result<ReadonlyMap<string, readonly number[]>, StorageUnavailable>>
  /** Stores vectors of `source`, in place of those another one made of the same items. */
  putEmbeddings(
    conversationId: string,
    source: string,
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
  /**
   * `waiting`: the identifiers of everything the person has not seen or answered yet, this one
   * included. A channel that can take notifications back removes the others from the target.
   */
  send(
    target: T,
    notification: NamedNotification,
    waiting: readonly string[],
    /** What the person reads, for a channel that writes words of its own; English when left out. */
    language?: Language,
  ): Promise<Result<void, ChannelFailure>>
  /**
   * For a channel that can take notifications back: removes from the target every one that is not
   * in `waiting`, and says whether the target takes it. A channel without it leaves them.
   */
  takeBack?(target: T, waiting: readonly string[]): Promise<Result<boolean, ChannelFailure>>
  /** For a channel whose targets subscribe with a key of Wica's: the public part of that key. */
  publicKey?(): Promise<Result<string, ChannelFailure>>
  /**
   * For a channel that reaches people other than the one who names the target, such as email:
   * sends the target the `link` that proves it is the person's. A channel without it uses a
   * target as given.
   */
  confirm?(target: T, link: string, language?: Language): Promise<Result<void, ChannelFailure>>
  /**
   * For a channel whose targets belong to someone: whether `endpoint` is one of the person's. A
   * channel without it takes any target the person names.
   */
  belongsTo?(endpoint: string, personId: string): Promise<Result<boolean, ChannelFailure>>
}

export type EmbeddingsFailure = { readonly _tag: 'EmbeddingsUnavailable'; readonly cause: unknown }

/** Turns texts into vectors whose closeness follows their meaning. */
export interface Embeddings {
  /** Names what makes the vectors: those of two sources cannot be compared. */
  readonly source: string
  embed(texts: readonly string[]): Promise<Result<Embedded, EmbeddingsFailure>>
}

export type Embedded = {
  /** One for each text, in their order. */
  readonly vectors: readonly (readonly number[])[]
  /** What the texts counted for, when the service said it. */
  readonly tokens: number | null
}

/** Whether what asks for a change still has access, asked once the change is written. */
export type StillHolds = () => Promise<Result<boolean, StorageUnavailable>>

export type AgentFailure =
  | StorageUnavailable
  | UnknownConversation
  /** The conversation has no agent, so no timer and no pinned memory. */
  | { readonly _tag: 'NotAnAgent'; readonly conversationId: string }
  /** The conversation belongs to someone else. */
  | { readonly _tag: 'Forbidden'; readonly conversationId: string }
  /** No target of the person waits for this confirmation. */
  | { readonly _tag: 'UnknownConfirmation' }
  /** The conversation is paused, and its messages cannot be changed until it is resumed. */
  | { readonly _tag: 'AgentStopped'; readonly conversationId: string }
  | { readonly _tag: 'InvalidTimer'; readonly reason: string }
  /** The timer fired or was moved since the time the request names was read. */
  | { readonly _tag: 'TimerMoved'; readonly reason: string }
  /** The agent has as many checks as it may. */
  | { readonly _tag: 'TooManyChecks'; readonly reason: string }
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
  /** Someone else wrote the message, and whoever edits it may change only their own. */
  | { readonly _tag: 'NotTheirMessage'; readonly conversationId: string }
  /** The conversation is in the trash: it takes no input until it is restored (ADR 0027). */
  | { readonly _tag: 'InTrash'; readonly conversationId: string }
  /** Only a conversation in the trash can be erased at once. */
  | { readonly _tag: 'NotInTrash'; readonly conversationId: string }
  /** Another agent of the same person has this name, case and surrounding spaces ignored. */
  | { readonly _tag: 'NameTaken'; readonly name: string }
  /** What asked for it lost its access meanwhile, so nothing of it stays. */
  | { readonly _tag: 'Unauthenticated' }
  /** None of the person's browsers has this address. */
  | { readonly _tag: 'UnknownDevice' }
  /** Wica has no such thing, such as a notification channel it does not send on. */
  | { readonly _tag: 'NotOffered'; readonly reason: string }
  /** The conversation has no such branch in its open conversation (ADR 0061). */
  | { readonly _tag: 'UnknownBranch'; readonly conversationId: string; readonly branch: number }
  /** The agent works, and what was asked waits for the end of its work. */
  | { readonly _tag: 'Working'; readonly conversationId: string }
  /** The person had Wica send as many confirmation emails as it sends in a day. */
  | { readonly _tag: 'DailyLimitReached'; readonly reason: string }
  /** The person asked for a test notification just after another. */
  | { readonly _tag: 'TestedJustNow' }
  /** The person has no room left for the files that would be copied (ADR 0110). */
  | FilesFull

/**
 * Who writes when it is not the person in Wica's interface: the person in their editor, one of
 * their agents, with the trust of what it acts on, or a program they connected, under the name they
 * know it by, or someone the conversation is shared with (ADR 0082).
 */
export type Sender =
  | { readonly kind: 'editor' }
  | {
      readonly kind: 'agent'
      readonly agentId: string
      readonly trust: 'known' | 'untrusted'
      /** Who asked it to, when it was not the owner of the conversation (ADR 0082). */
      readonly askedBy?: readonly string[]
      /** Who only wrote what it read before. */
      readonly readFrom?: readonly string[]
    }
  | { readonly kind: 'program'; readonly name: string | null }
  | ({ readonly kind: 'someone' } & Someone)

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
  /** Who else asks for it, such as whoever wrote the step of the sheet it answers (ADR 0102). */
  readonly askedBy?: readonly string[] | undefined
  /** The last items its writer had before them, when it waited to leave (ADR 0105). */
  readonly seen?: readonly string[] | undefined
}

/** A channel the person or an agent makes (ADR 0057). */
export type NewChannel = {
  readonly name: string
  /** Its agents, by identifier; the one that makes it is among them. */
  readonly members: readonly string[]
}

/** A Wiconseil the person or an agent of theirs starts (ADR 0107). */
export type NewWiconseil = {
  /** Names this start: made again under it by the same person, it gives the Wiconseil it made. */
  readonly action?: string | undefined
  readonly parts: readonly Part[]
  /** The agents it asks, by identifier, in the order chosen; the one that starts it is not one. */
  readonly members: readonly string[]
  /** Who asks, when it is not the person in the interface. */
  readonly from?: Sender | undefined
}

/** What changes in a channel: its name, its agents. */
export type ChannelChange = {
  readonly name?: string
  readonly add?: readonly string[]
  readonly remove?: readonly string[]
}

/** How the person arranges their list (ADR 0057); absent fields stay as they are. */
export type Arrangement = {
  readonly folder?: string | null
  readonly favorite?: boolean
  readonly hidden?: boolean
}

/** A place a test was sent to, and whether it took it. */
export type TestedTarget = { readonly target: ChannelTarget; readonly taken: boolean }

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
  /**
   * What the agent is for and what it should know, in its maker's words: the agent runs once as it
   * is born, with this text, and keeps what it needs of it in its own notes. Absent, nothing runs.
   */
  readonly context?: string
  /** The folder of the person's list it goes in (ADR 0057); absent, none. */
  readonly folder?: string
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
  /** Who edits, when it is not the owner: only what they wrote, unless they `manage` it. */
  readonly by?: Editing | undefined
}

/** Someone other than its owner who edits a conversation (ADR 0082). */
export type Editing = { readonly personId: string; readonly manages: boolean }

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
   * its name (ADR 0034). One made by `maker` starts within its maker's limits (ADR 0056); one an
   * agent makes spends from its maker's budget until the person gives it its own (ADR 0057). It
   * fails with `OutsidePlace` when asked for another organization than the agent that makes it. A
   * conversation that makes a new agent (ADR 0074) makes one at most, which it gives back again.
   * `id` is the identifier it takes, one that no conversation has; absent, a new one.
   */
  create(
    personId: string,
    agent: NewAgent,
    maker?: Maker,
    id?: string,
  ): Promise<Result<Conversation, AgentFailure>>
  /** The person's agents, without those in the trash. */
  list(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /** The person's agents and channels, without those in the trash: what they may share whole. */
  rooms(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /** The person's conversations without agent, without those in the trash, oldest first. */
  withoutAgent(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * A channel of the person with agents of theirs, or of others who let them talk to these
   * (ADR 0057, 0082), each of which then keeps its own
   * journal of it and reads what was said there. An agent that makes one is among its agents.
   * Fails with `NotAnAgent` for a member that is no agent, and `OutsidePlace` for agents of
   * different organizations.
   */
  createChannel(
    personId: string,
    channel: NewChannel,
    maker?: Maker,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Renames a channel, adds agents to it or takes them out. An agent added reads what was said before it came.
   */
  changeChannel(
    personId: string,
    channelId: string,
    change: ChannelChange,
    /** The people other than the owner who ask for it, who may each talk to whom they add. */
    askedBy?: readonly string[],
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Asks several agents one question (ADR 0107), each in its seat of a new channel where it receives
   * nothing of what the others answer. Once all answered, one of them writes the card. Fails as
   * `createChannel` does.
   */
  startWiconseil(
    personId: string,
    wiconseil: NewWiconseil,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Has the card of a Wiconseil written from what was answered so far. It changes nothing once the
   * card is there or while its writer works; a writer that wrote none leaves its turn to the next.
   * Fails with `NotOffered` while nobody answered.
   */
  writeCard(personId: string, channelId: string): Promise<Result<Conversation, AgentFailure>>
  /**
   * Lets the agents of a channel go on after the limit of their replies held them (ADR 0057):
   * the message held wakes those it named. Only the person decides it.
   */
  letGoOn(personId: string, channelId: string): Promise<Result<Conversation, AgentFailure>>
  /**
   * Writes the message of the agent `fromAgentId` to the agent `toAgentId`, in the conversation of
   * the two, which begins with this message (ADR 0057). The one it
   * writes to may be someone else's, when the person may talk to it (ADR 0082).
   */
  writeToAgent(
    personId: string,
    fromAgentId: string,
    toAgentId: string,
    parts: readonly Part[],
    trust: 'known' | 'untrusted',
    /** The people other than the owner who had it write (ADR 0082). */
    askedBy?: readonly string[],
    /** Those who only wrote what it read before. */
    readFrom?: readonly string[],
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Adds `marks` to what the person has seen of their conversations (ADR 0075). A mark of a
   * conversation that is not theirs, such as one just erased, changes nothing.
   */
  markSeen(personId: string, marks: readonly SeenMark[]): Promise<Result<void, AgentFailure>>
  /** Writes the sheet of a room if it is still at `revision` (ADR 0102), as the store does. */
  writeSheet(
    personId: string,
    conversationId: string,
    sheet: Sheet,
    revision: number,
  ): Promise<Result<Conversation, AgentFailure | Stale>>
  /** Writes the look of an agent if it is still at `revision` (ADR 0108), as the store does. */
  writeLook(
    personId: string,
    agentId: string,
    look: Look,
    revision: number,
  ): Promise<Result<Conversation, AgentFailure | Stale>>
  /** Puts a conversation in a folder, among the favorites, or hides it: nothing else changes. */
  arrange(
    personId: string,
    conversationId: string,
    arrangement: Arrangement,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Every conversation of the person, those in the trash included: their agents, their channels,
   * the seats of these and their conversations without agent, each kind oldest first.
   */
  everything(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * The person's trash: the conversations, with an agent or none, that the person deleted, last
   * deleted first.
   */
  trashed(personId: string): Promise<Result<readonly Conversation[], AgentFailure>>
  /**
   * Puts the conversation in its person's trash (ADR 0027): its
   * work stops, it takes no input, its timers and its webhook address wait, and Wica erases it
   * after `TRASH_DAYS` days. A conversation already in the trash stays as it was.
   */
  trash(personId: string, conversationId: string): Promise<Result<Conversation, AgentFailure>>
  /**
   * Takes the conversation out of the trash as it was, its agent renamed to `name` when given. Fails with `NameTaken` when its agent would share its
   * name with another agent of the person (ADR 0034). A conversation outside the trash stays as it
   * was.
   */
  restore(
    personId: string,
    conversationId: string,
    name?: string,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Erases a conversation of the trash at once, with its timers and its webhook address; fails with `NotInTrash` for a conversation outside the trash.
   */
  erase(personId: string, conversationId: string): Promise<Result<void, AgentFailure>>
  /**
   * Erases everything the owner, a person or a guest, has here: every conversation, in the trash
   * or not, their notification settings, and their index stream, as when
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
  /** The agents of the channel at work in it now. */
  workingIn(channel: Conversation): Promise<Result<readonly string[], AgentFailure>>
  /** The agents of the channel whose request there waits for a person. */
  waitingIn(channel: Conversation): Promise<readonly string[]>
  /**
   * Whether nobody else can be asked for the card of the Wiconseil yet: the place of the one asked
   * does not answer, so nothing says whether it writes the card (ADR 0107).
   */
  cardHeldIn(channel: Conversation): Promise<boolean>
  /**
   * Has the sentence of `writer` answer what the seat `conversationId`, which another place keeps,
   * asks (ADR 0082, 0096), when it waited in what they had `seen` (ADR 0105).
   */
  answerAway(
    conversationId: string,
    writer: string,
    seen?: readonly string[],
  ): Promise<Result<void, AgentFailure>>
  /**
   * The conversation as `find` gives it, also for one that another place keeps (ADR 0082), whose journals and settings are only
   * there: for writing to its agent.
   */
  look(conversationId: string): Promise<Result<Conversation | null, AgentFailure>>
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
   * listed again.
   */
  setGrants(
    personId: string,
    agentId: string,
    grants: Partial<Grants>,
    /** The text the person accepts of skills someone else wrote, by the skill (ADR 0082). */
    accepts?: ReadonlyMap<string, SkillText>,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Sets the model and thinking level the conversation uses from its next model call (ADR 0065).
   * The caller checks that its access reaches the model.
   */
  setModel(
    personId: string,
    conversationId: string,
    model: string,
    reasoning: ReasoningLevel | null,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Pauses the conversation, or resumes it (ADR 0057): a paused agent stops what it does and does
   * not wake up; what it receives waits in its queue until it is resumed.
   */
  setStopped(
    personId: string,
    conversationId: string,
    stopped: boolean,
    by?: Stopper,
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
   * Opens the conversation in which the house crab sets Wica up with the person, making it the
   * first time (`house.ts`), and says whether a model talks there now. The person's own model
   * comes first; without one, the conversation works for the first of `organizationIds` where the
   * person may make agents and that pays for a model they may use, and so do the agents made in it.
   * The instance's model never talks there. What the crab says before a model answers is in
   * `language`.
   */
  openHouse(
    personId: string,
    organizationIds?: readonly string[],
    language?: Language,
  ): Promise<Result<LedOpened, AgentFailure>>
  /**
   * Opens the conversation in which the person makes a new agent by talking with it (ADR 0074): the
   * one they left unfinished, or another. It works for `organizationId`, or for the person, when
   * they said nothing there yet or when they `chose` it; `language` is the one their browser asks
   * for. `of` is the conversation their page shows: once it is over, it answers with the agent it
   * made, and no other begins. Fails with `NotAMember` for an organization where they may make no agent.
   */
  openNewcomer(
    personId: string,
    options: {
      readonly organizationId: string | null
      readonly chosen?: boolean
      readonly language?: unknown
      readonly of?: string
    },
  ): Promise<Result<LedOpened, AgentFailure>>
  /**
   * The person's conversations without agent whose title holds every word of `query` and, for the
   * agent `member`, the channels it is in (ADR 0057).
   */
  searchConversations(
    personId: string,
    query: string,
    member?: string,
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
   * Edits an earlier message of the person, or regenerates a reply (ADR 0033, 0061): stops the
   * conversation's work, then rewrites it, keeping its identifier, agent and title. It goes on
   * from a new journal that holds the journal of that message up to it, with its tools listed
   * again and, when the part cut held tool calls that ran, a note that lists them; then the edited
   * message, or the message as it was, starts a run. A message of the journal the person sees
   * makes a branch, and the journal it leaves stays as another; a message of an earlier
   * conversation of the thread begins a new conversation at the end of the thread. Returns the
   * conversation once the rewrite is queued.
   */
  rewrite(
    personId: string,
    conversationId: string,
    edit: EditedMessage,
  ): Promise<Result<Conversation, AgentFailure>>
  /**
   * Shows the person the branch `branch` of the open conversation of the thread (ADR 0061), which
   * the agent then continues. Fails with `UnknownBranch` for a journal that is not one, and with
   * `Working` while the agent works, since its work goes on in the branch it began in.
   */
  chooseBranch(
    personId: string,
    conversationId: string,
    branch: number,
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
   * Whether the conversation took the message of the action `actionId` already, in its queue or in
   * any journal of its thread (ADR 0105): a queue forgets what it delivered, and the thread may
   * have begun a new conversation since, or the person gone back to an older branch.
   */
  hasMessage(
    personId: string,
    conversationId: string,
    actionId: string,
  ): Promise<Result<boolean, AgentFailure>>
  /**
   * The seats of the channel `conversationId` whose request waits for `writer` and that the
   * sentence `parts` is for, which they have just sent there: the Wicamarade it names, or the
   * only one that waits (ADR 0096). The sentence answers the request of each. Empty for a
   * conversation that is not a channel. With `seen`, what waits is what waited there (ADR 0105).
   */
  seatsAnswered(
    personId: string,
    conversationId: string,
    parts: readonly Part[],
    writer: string,
    seen?: readonly string[],
  ): Promise<Result<readonly string[], AgentFailure>>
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
   * The lasting answers of the person that would hold for the next call like one that waits for
   * their permission. `askedBy`: those, besides the owner, who asked for the call, without those
   * whose words the agent only read.
   */
  lastingPermission(
    personId: string,
    conversationId: string,
    callId: string,
  ): Promise<Result<Lasting & { readonly askedBy: readonly string[] }, AgentFailure>>
  /**
   * Whether a model has something to answer when the conversation goes on: a turn that is not over,
   * or, when `callId` names a call, one that nothing came of yet. What cannot be read counts as so.
   */
  goesOn(conversationId: string, callId?: string): Promise<boolean>
  /**
   * Whether the call still waits for a permission that would get something done: it is not over, and
   * whoever asked for it may still talk to the conversation (ADR 0082). A call the conversation does
   * not hold is not known to be over.
   */
  stillAsked(
    personId: string,
    conversationId: string,
    callId: string,
  ): Promise<Result<boolean, AgentFailure>>
  /**
   * The person's decision on a call that waits for their permission. `inWords`: the decision is
   * a sentence the person sent instead of pressing a button, which the journal records as such,
   * with what they saw of the call.
   */
  decide(
    personId: string,
    conversationId: string,
    callId: string,
    decision: PermissionDecision,
    inWords?: { readonly saw?: Saw },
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
  /**
   * Whether each of those who ask for something may still talk to the conversation (ADR 0082); one
   * that is gone, or is kept elsewhere, answers for nobody.
   */
  mayAsk(conversationId: string, askers: readonly string[]): Promise<Result<boolean, AgentFailure>>
  /**
   * Who may talk in the conversation changed: work under way for someone who may not any more stops
   * at once here, and within seconds in another process (ADR 0082).
   */
  accessChanged(conversationId: string): Promise<void>
  /**
   * The stop button: interrupts the agent's work. `by` is who stopped it, which the stopped reply
   * says (ADR 0060): the person by default, or the agent that made this one (ADR 0057).
   */
  interrupt(
    personId: string,
    conversationId: string,
    by?: Stopper,
  ): Promise<Result<void, AgentFailure>>
  /** Goes on with unfinished work, after a failed model call or a paused turn. */
  resume(personId: string, conversationId: string): Promise<Result<void, AgentFailure>>
  /**
   * Has a conversation go on, wherever it lives, when it stopped because the bank that pays for it
   * had no credit (ADR 0089). Asked of any other one, it changes nothing.
   */
  creditCame(conversationId: string): Promise<Result<void, AgentFailure>>

  /** Sets a timer, which wakes the agent with the words of whoever set it, the person by default. */
  setTimer(
    personId: string,
    agentId: string,
    timer: TimerRequest,
    setBy?: TimerSetter,
    /** The people other than the owner who ask for it (ADR 0082). */
    askers?: readonly string[],
    /** Those of them whose words were only read before. */
    read?: readonly string[],
    /** Whether a timer that repeats began the turn that asks for it. */
    repeats?: boolean,
  ): Promise<Result<Timer, AgentFailure>>
  cancelTimer(
    personId: string,
    agentId: string,
    timerId: string,
  ): Promise<Result<boolean, AgentFailure>>
  /**
   * Puts back a timer cancelled less than a day ago, with the words and the trust of whoever set
   * it; fails with `InvalidTimer` when there is none.
   */
  restoreTimer(
    personId: string,
    agentId: string,
    timerId: string,
  ): Promise<Result<Timer, AgentFailure>>
  /**
   * Moves the next time of a timer from `from`, the one the caller read, to `at`, ISO 8601 dates.
   * Fails with `TimerMoved` when the timer waits for another time by now, so that a late request
   * never moves the time after. Of a timer that repeats, the times after it keep their hours, so it
   * moves at most to the one that follows, and then the two are one, as they are when `at` is in the
   * same minute. Moved again, it still counts from where it was first. Fails with `InvalidTimer` past
   * that, for a moment already past, and when the timer no longer waits.
   */
  postponeTimer(
    personId: string,
    agentId: string,
    timerId: string,
    move: PostponeTimerBody,
  ): Promise<Result<Timer, AgentFailure>>
  /** The timers that wait, without the deadline of a call, which is Wica's own. */
  timers(personId: string, agentId: string): Promise<Result<readonly Timer[], AgentFailure>>
  /** The checks of the agent (ADR 0076), which it writes itself. */
  checks(personId: string, agentId: string): Promise<Result<readonly Check[], AgentFailure>>
  /**
   * Ends a check and withdraws what it asked the person; `false` when there is none. For a day,
   * `restoreCheck` can put it back, to go on from the calls it had made.
   */
  cancelCheck(
    personId: string,
    agentId: string,
    checkId: string,
  ): Promise<Result<boolean, AgentFailure>>
  /**
   * Puts back a check ended less than a day ago; fails with `InvalidTimer` when there is none, and
   * with `TooManyChecks` when the agent has as many as it may, until one of them ends.
   */
  restoreCheck(
    personId: string,
    agentId: string,
    checkId: string,
  ): Promise<Result<Check, AgentFailure>>
  /** Goes on with the run of a check, one of whose calls the person answered. */
  checkAnswered(
    personId: string,
    agentId: string,
    checkId: string,
  ): Promise<Result<void, AgentFailure>>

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
   * (ADR 0059); `key` names it, so a message sent again reaches the agent once. `kept` is the name
   * the page has on the shelf, for one kept there (ADR 0073), `by` who acted in it, when it was not
   * the owner, and `from` whose words the page holds, when the journal is not what says it.
   */
  pageMessage(
    agentId: string,
    callId: string,
    text: string,
    key: string,
    about?: {
      readonly kept?: string | undefined
      readonly by?: readonly string[]
      readonly from?: readonly string[]
    },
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
  /** The public key a browser subscribes with; fails with `NotOffered` where Wica has none. */
  notificationKey(): Promise<Result<string, AgentFailure>>
  /**
   * Turns the notifications of a device on, in place of `replaces`, the address the same browser
   * had before; fails with `NotOffered` where Wica sends none to such a device or the device is not
   * the person's, and with `Unauthenticated` when `still` says no once it is on, which turns it off
   * again.
   */
  addNotificationDevice(
    personId: string,
    device: NewDevice,
    still?: StillHolds,
  ): Promise<Result<void, AgentFailure>>
  /** Turns a device of the person off or on again; an unknown one fails with `UnknownDevice`. */
  turnNotificationDevice(
    personId: string,
    endpoint: string,
    on: boolean,
  ): Promise<Result<void, AgentFailure>>
  /** Removes the places `gone` names, in one step. */
  removeNotificationPlaces(
    personId: string,
    gone: (place: ChannelTarget) => boolean,
  ): Promise<Result<void, AgentFailure>>
  /** Removes a device of the person; one already gone is no failure. */
  removeNotificationDevice(personId: string, endpoint: string): Promise<Result<void, AgentFailure>>
  /**
   * Sends the person a notification everywhere they receive them, whatever the hour; one asked for
   * just after another fails with `TestedJustNow`.
   */
  testNotifications(personId: string): Promise<Result<readonly TestedTarget[], AgentFailure>>
  /** The identifiers of the notifications sent to the person that still wait for them. */
  waitingNotifications(personId: string): Promise<Result<readonly string[], AgentFailure>>
  /**
   * Keeps `settings`; fails with `NotOffered` when a target is on a channel Wica lacks. A new
   * target on a channel that confirms waits for the link `confirmLink` makes of a fresh secret,
   * sent to it; a target already confirmed stays so. Fails with `Unauthenticated` when `still` says no
   * once they are kept, which removes the places it added.
   */
  setNotificationSettings(
    personId: string,
    settings: GivenNotificationSettings,
    confirmLink: (token: string) => string,
    still?: StillHolds,
  ): Promise<Result<void, AgentFailure>>
  /**
   * Confirms the person's target that waits for `token`, and answers its address; fails with
   * `UnknownConfirmation` when none waits for it.
   */
  confirmTarget(personId: string, token: string): Promise<Result<string, AgentFailure>>

  /**
   * Fires the due timers, sends the notifications whose quiet hours ended, runs the queues left
   * waiting, and erases what has been in the trash for `TRASH_DAYS` days. The platform calls it
   * on a schedule or an alarm. Returns when it next has something to do, `null` when nothing
   * waits: no timer and an empty trash.
   */
  tick(): Promise<Result<Date | null, AgentFailure>>
}

/** Whose the name of a room is, and who else may have chosen it: those who manage it. */
export const nameOfRoom = (room: Conversation) => {
  const shared = conversationResource(room).sharedAs
  return {
    owner: room.owner,
    things: shared ? [{ ...shared, level: 'manage' as const }] : [],
  }
}
