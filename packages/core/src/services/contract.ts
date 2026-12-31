// The contract of the services module (ADR 0056): everything a signed-in person can do is done by a
// service, the one place that holds what the action takes, the right it needs, what it does, what
// it gives back and how it can fail. The interface, the agents and the programs a person connected
// reach it through entries that add no rule. This module calls the services: for an agent or a
// program, it asks the rules on tool calls, has the person answer when they must, and keeps the
// answer itself, so nothing an agent says about a permission counts.

import type {
  PermissionAnswer,
  PermissionRequest,
  ToolRequest,
  ToolRun,
  Trust,
} from '@workers-intelligence-commons/harness'
import type { ProposalView, SecretField, Wait } from '@workers-intelligence-commons/wica-client/api'
import type { Principal } from '../auth/port.ts'
import type { Action } from '../authz/port.ts'
import type { PermissionTarget } from '../permissions/port.ts'
import type { Refusal } from '../refusal.ts'
import type { Result } from '../result.ts'
import type { Phrase } from './words.ts'

export { Refusal } from '../refusal.ts'
export type { ProposalView, SecretField, Wait } from '@workers-intelligence-commons/wica-client/api'

/**
 * Who decides that a call of an agent goes through, where no permission answers it (ADR 0084):
 * - `read`: it only reads, so it passes;
 * - `own`: it acts on the agent's own conversation, notes or timers, or on an agent it made, or it
 *   notifies or asks the person, so it passes;
 * - `change`: the person decides;
 * - `erases`: it erases for ever, so the person decides each time, whatever the answers say;
 * - `permission`: it changes a permission, which an agent only proposes;
 * - `answer`: the person does it themself, in Wica's interface, and no agent at all: it answers what
 *   waits for them, or it is a step of signing in.
 */
export type ServiceKind = 'read' | 'own' | 'change' | 'erases' | 'permission' | 'answer'

/**
 * A service that cannot finish before the person acts. Called again, it goes on from `state`.
 * `value` is what it did so far, which the person's interface shows meanwhile.
 */
export class Waiting {
  readonly wait: Wait
  readonly state: unknown
  readonly value: unknown
  constructor(wait: Wait, state: unknown = null, value: unknown = null) {
    this.wait = wait
    this.state = state
    this.value = value
  }
}

/**
 * What a service gives back when part of it is a secret: the person's interface reads `secret`,
 * and an agent or a program only `shown`, which Wica keeps as the result.
 */
export class WithSecret {
  readonly shown: unknown
  readonly secret: unknown
  constructor(shown: unknown, secret: unknown) {
    this.shown = shown
    this.secret = secret
  }
}

/**
 * What a tool that answers in its own way gives back, such as the output of a command on a machine,
 * or that it goes on in the background.
 */
export class Ran {
  readonly tool: ReadRun
  constructor(tool: ReadRun) {
    this.tool = tool
  }
}

/** What a tool gave, with the people other than the agent's owner who wrote what is in it (ADR 0082). */
export type ReadRun = ToolRun & { readonly readFrom?: readonly string[] }

/** How an agent's harness asks for a call: what a tool that runs long or asks again needs. */
export type CallWay = Pick<ToolRequest, 'mode' | 'at' | 'answered'> & {
  readonly signal?: AbortSignal
}

/** One call as its service sees it. The caller comes from the connection, never from the input. */
export type ServiceCall = {
  readonly principal: Principal
  /** The person the call acts for. */
  readonly person: string
  /** Trust of what the caller acts on; absent for the person themself. */
  readonly trust?: () => Promise<Trust>
  /** The conversation that calls and its call, when an agent does. */
  readonly from?: {
    readonly conversationId: string
    readonly callId: string
    readonly way: CallWay
  }
  /**
   * The people other than the agent's owner who asked for the call. They stay named here when
   * someone agreed to it and `principal` therefore acts as the owner alone (ADR 0082).
   */
  readonly askedBy?: readonly string[]
  /** Whether the script of a check makes it. */
  readonly inCheck?: boolean
  /**
   * The agent or the program that proposed the change the person accepted, while `principal` is the
   * person: what it makes this way is no freer than itself (ADR 0084).
   */
  readonly proposedBy?: Principal
  /** Wica's own address, when a request of the interface brought the call. */
  readonly address?: string
  /** That request itself, for what only it tells, such as that its browser went away. */
  readonly request?: Request
  /** What the service kept when it last waited for the person; absent at the first run. */
  readonly state?: unknown
  /** The values the person gave to the fields it waited for; never kept, never shown to an agent. */
  readonly secrets?: Readonly<Record<string, string>>
}

/** What the person's request tells a service of where it came from. */
export type CallOrigin = Pick<ServiceCall, 'address' | 'request'>

/** A change of permission that goes with a call, once the person accepted both. */
export type JointChange = {
  /** The two answers the person may give, in the words of their buttons. */
  readonly words: { readonly both: Phrase; readonly alone: Phrase }
  /** The service of kind `permission` that makes the change. */
  readonly service: string
  /** What that service takes, from what the call gave back. */
  readonly input: (value: unknown) => Readonly<Record<string, unknown>>
}

/** See `Service.managersSettle`. */
export type ManagersSettle = (
  call: ServiceCall,
  input: Readonly<Record<string, unknown>>,
) => Promise<boolean>

export type Service = {
  /** The name of its tool, in lowercase words joined by `_`. */
  readonly name: string
  /** What it does, in words its tool gives the model. */
  readonly description: string
  readonly kind: ServiceKind
  /**
   * The right its caller needs at all, asked on their person, or how the service decides when the
   * right depends on what the call names. It is asked before the person has to agree to anything,
   * and again when the call runs; `run` then asks it on the resource itself.
   */
  readonly right:
    | Action
    | ((call: ServiceCall, input: Readonly<Record<string, unknown>>) => Promise<Refusal | null>)
  /**
   * It makes a model answer in a conversation, which its owner pays: whoever has a daily count, such
   * as a guest, has one less each time they call it (ADR 0087). A function says whether this call
   * leaves a model something to answer: with nothing left to go on with, none is called.
   */
  readonly modelAnswers?:
    | true
    | ((call: ServiceCall, input: Readonly<Record<string, unknown>>) => Promise<boolean>)
  /**
   * Whether this call of an agent acts only on what is its own, its conversation, its notes, its
   * timers or an agent it made, so that it passes as one of kind `own` does.
   */
  readonly own?: (call: ServiceCall, input: Readonly<Record<string, unknown>>) => Promise<boolean>
  /**
   * Why this call would give someone or something an access, for a service that otherwise changes no
   * permission: an agent never makes such a call, and proposes it when the service `says` it
   * (ADR 0084).
   */
  readonly gives?: (
    call: ServiceCall,
    input: Readonly<Record<string, unknown>>,
  ) => Promise<string | null | Refusal>
  /**
   * It touches more than the agent that asks, such as a Connector or a machine of its person: when
   * it asks, only that person agrees to it, with a button of Wica's interface. A function says so of
   * one input, which the person may otherwise also agree to from their editor or in words.
   */
  readonly personal?: true | ((input: Readonly<Record<string, unknown>>) => boolean)
  /**
   * Whether this call, in a turn someone else asked for, acts on what is the owner's alone and may
   * still be made once the owner agrees with a button, whatever the answers say; it then runs with
   * the owner's own rights (ADR 0082). Without it, such a call is refused.
   */
  readonly ownerSettles?: (input: Readonly<Record<string, unknown>>) => boolean
  /**
   * Whether this call, in a turn someone else asked for, changes in the agent itself what only who
   * manages it changes, such as its instructions or a reminder it holds for another person. Unless
   * all those who asked manage the agent, it waits for someone who does, whatever the answers say,
   * and then runs as its owner would have it (ADR 0082).
   */
  readonly managersSettle?: ManagersSettle
  /**
   * Whether this call of an agent waits for the person whatever the answers say, as one of kind
   * `erases` does, while their sentence may still answer it (ADR 0074).
   */
  readonly asks?: (call: ServiceCall) => Promise<boolean>
  /**
   * Fields of its input the person may change as they agree to a call that waits for them: the call
   * then runs with what they gave, and reads in its state, under `agreed`, who it was for as they
   * agreed (ADR 0074).
   */
  readonly amends?: {
    readonly fields: readonly string[]
    /** Whether the service takes the input once changed, so that a wrong change is refused at once. */
    readonly takes: (input: Readonly<Record<string, unknown>>) => boolean
  }
  /** What the permissions read of it, besides its name; absent, what its kind says. */
  readonly ruled?: Pick<PermissionRequest, 'annotations' | 'meta'>
  /** The JSON schema of what it takes. */
  readonly input: Readonly<Record<string, unknown>>
  /**
   * Whether an agent has it as a tool of its own from the start of a conversation, rather than
   * finding it, as the tools of its notes (ADR 0058). A conversation without agent never has it.
   */
  readonly direct?: true
  /**
   * Fields of its input that hold a secret: an agent never writes one. The person gives them in
   * Wica's own field, which is also their agreement to the call. A function when they depend on
   * what the call names.
   */
  readonly secrets?:
    | readonly SecretField[]
    | ((
        call: ServiceCall,
        input: Readonly<Record<string, unknown>>,
      ) => Promise<readonly SecretField[]>)
  /**
   * It makes a secret, which the person alone reads: a key that lets someone or something in. It is
   * therefore a change of permission, which acts as the person accepts it, so that their own screen
   * receives the secret.
   */
  readonly makesSecret?: true
  /**
   * Why the person cannot agree to it now, such as a sign-in too old to delete their account; it
   * reads how the one who agrees signed in. Absent, agreeing needs nothing more.
   */
  readonly agrees?: (principal: Principal) => Refusal | null
  /**
   * It acts as the person agrees rather than when its agent wakes, since it needs what only their
   * request tells, such as Wica's own address. `makesSecret` and `agrees` already mean it.
   */
  readonly atOnce?: true
  /**
   * The person in front of an editor does it there as in the interface (ADR 0017): talking to an
   * agent, and allowing or refusing one of its calls in the conversation they write in there.
   */
  readonly inEditor?: true
  /**
   * It runs an organization or this Wica: the person agrees to it in Wica's interface only, never
   * from an editor.
   */
  readonly administers?: true
  /**
   * For a change of permission, which an agent only proposes: what it would change and for whom, in
   * plain words, read as the person, or why they may not change it.
   */
  readonly says?: (
    call: ServiceCall,
    input: Readonly<Record<string, unknown>>,
  ) => Promise<Phrase | Refusal>
  /**
   * The change of permission this call of an agent is of no use to it without, which the person may
   * accept in the same answer (ADR 0056); `null` when there is none.
   */
  readonly joint?: (
    call: ServiceCall,
    input: Readonly<Record<string, unknown>>,
  ) => Promise<JointChange | null>
  /**
   * Checks the right of the caller, then acts. It returns what its callers read, a `WithSecret`
   * when part of it is for the person alone, a `Refusal`, a `Waiting`, or a `Ran`.
   */
  readonly run: (call: ServiceCall, input: Readonly<Record<string, unknown>>) => Promise<unknown>
}

/**
 * What `gives` says of a service that makes a thing for the owner its input names: the members of
 * an organization, or everyone on this Wica, get what belongs to it.
 */
export const givesOthers: NonNullable<Service['gives']> = async ({ person }, { owner }) =>
  typeof owner === 'object' &&
  owner !== null &&
  !('kind' in owner && owner.kind === 'person' && (!('id' in owner) || owner.id === person))
    ? 'Everyone in an organization, or on this Wica, gets what belongs to it, so an agent does not make it. Make it for the person, then propose to share it with give_access.'
    : null

/** The schema of the owner a service may be given. */
export const OWNER_INPUT = {
  type: 'object',
  description: 'Who it belongs to; the person when left out. An organization needs its id.',
  properties: {
    kind: { type: 'string', enum: ['person', 'organization', 'instance'] },
    id: { type: 'string' },
  },
  required: ['kind'],
  additionalProperties: false,
} as const

// ---------------------------------------------------------------------------------------------
// The calls of agents and programs

/**
 * Where a call stands: it waits for the person, the person agreed or refused, it runs, or it ended.
 * A call that runs and never ended was cut short: Wica does not know whether it acted, so it never
 * runs it again.
 */
export type CallStatus = 'waiting' | 'allowed' | 'denied' | 'running' | 'done'

export type CallKey = {
  /** Who calls, as `callerText` writes it. */
  readonly caller: string
  /** The identifier of the call, which its caller sends again when it repeats it. */
  readonly callId: string
}

export type CallRecord = CallKey & {
  readonly person: string
  /** What the credential of a program gave it when it called; `null` for an agent. */
  readonly rights: readonly string[] | null
  /**
   * The people other than the owner of the agent who asked for it (ADR 0082); `null` for a call that
   * does not say it, from before Wica kept it.
   */
  readonly askedBy: readonly string[] | null
  readonly service: string
  /** What the call would do, which the person's answer holds for and nothing else. */
  readonly input: unknown
  readonly status: CallStatus
  /** What it waits for; `null` when it does not wait. */
  readonly wait: Wait | null
  /** What the service kept to go on once the person acted. */
  readonly state: unknown
  /** Whether the person accepted the change of permission that goes with the call. */
  readonly joint: boolean
  /** Why the person refused; `null` when they did not, or gave no reason. */
  readonly reason: string | null
  /** The first result, which the same call gets again; `null` until it ended. */
  readonly result: unknown
  readonly createdAt: Date
  readonly updatedAt: Date
}

export type CallPatch = Partial<
  Pick<CallRecord, 'status' | 'wait' | 'state' | 'joint' | 'reason' | 'result'>
>

/** What the same call reads again when it began and never ended. */
export const CUT_SHORT =
  'This call was cut short, so it may have acted or not. Look before calling again.'

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Keeps the calls of agents and programs, with the person's answers and the first results. */
export interface CallStore {
  /** Keeps a new call, or returns the one already kept under its key, unchanged. */
  open(record: CallRecord): Promise<Result<CallRecord, StorageUnavailable>>
  get(key: CallKey): Promise<Result<CallRecord | null, StorageUnavailable>>
  /**
   * Changes the call only while its status is one of `from`, in one step, and returns it; `null`
   * when it is not, so two requests never both move it.
   */
  move(
    key: CallKey,
    from: readonly CallStatus[],
    patch: CallPatch,
    at: Date,
  ): Promise<Result<CallRecord | null, StorageUnavailable>>
  /** The calls that wait for the person, the oldest first. */
  waiting(person: string): Promise<Result<readonly CallRecord[], StorageUnavailable>>
  /** The calls of one caller that have not run yet: those that wait, and those agreed to. */
  pending(caller: string): Promise<Result<readonly CallRecord[], StorageUnavailable>>
  /** Erases every call made for the person. */
  forgetPerson(person: string): Promise<Result<void, StorageUnavailable>>
  /** Erases every call of one caller, such as an erased conversation. */
  forgetCaller(caller: string): Promise<Result<void, StorageUnavailable>>
  /**
   * Erases the calls of one caller that wait for the person, in one step: one the person agrees to
   * at the same moment either stays or never acts.
   */
  withdraw(caller: string): Promise<Result<void, StorageUnavailable>>
  /**
   * Erases the calls of one caller with these identifiers, which then name new calls: a
   * conversation that was rewritten may number its calls the same way again.
   */
  forgetCalls(caller: string, callIds: readonly string[]): Promise<Result<void, StorageUnavailable>>
}

// ---------------------------------------------------------------------------------------------
// Calling a service

/**
 * An agent or a program that calls a service, as the connection or the calling code of Wica names
 * it, never as the call says it.
 */
export type Caller = CallKey & {
  readonly principal: Principal
  /** What the permissions are asked with. */
  readonly asked: {
    /** The conversation that calls; the caller's key for a program. */
    readonly conversationId: string
    /** The organization the conversation spends for. */
    readonly organizationId: string | null
    /** Trust of what triggered the turn, read only when a service needs it. */
    readonly trust: () => Promise<Trust>
  }
}

/** How a call of an agent or a program ended, or what it waits for. */
export type CallOutcome =
  | {
      readonly type: 'done'
      readonly value: unknown
      /** The people other than the agent's owner who wrote what is in it (ADR 0082). */
      readonly readFrom?: readonly string[]
    }
  | { readonly type: 'refused'; readonly refusal: Refusal }
  | { readonly type: 'waiting'; readonly wait: Wait }
  | { readonly type: 'ran'; readonly tool: ReadRun }

/** Who the person saw that a call is for as they agreed to it: an organization, or themselves. */
export type Agreement = { readonly organizationId: string | null }

/**
 * What a lasting answer of the person to a call would be on (ADR 0096): their YOLO, which would let
 * the next call like it pass without asking anyone, and their No, which would refuse it. `null` for
 * one that is not offered.
 */
export type Lasting = {
  readonly yolo: PermissionTarget | null
  readonly no: PermissionTarget | null
}

/** A call that takes no lasting answer. */
export const NOTHING_LASTS: Lasting = { yolo: null, no: null }

/** The person's answer to a call that waits for their agreement. */
export type Decision =
  | {
      readonly answer: 'allow'
      readonly secrets?: Readonly<Record<string, string>>
      /** With the change of permission that goes with the call, accepted in the interface only. */
      readonly joint?: true
      /** What the person changed in the fields the service lets them change. */
      readonly changes?: Readonly<Record<string, unknown>>
      /** Who the call was for as the person agreed: it acts for them alone (ADR 0074). */
      readonly agreed?: Agreement
    }
  | { readonly answer: 'deny'; readonly reason: string }

/** What the person's answer brings back to them alone: the secret the call made, when it did. */
export type Answered = { readonly secret?: unknown }

export interface Services {
  /** Every service, by the name of its tool. */
  readonly all: ReadonlyMap<string, Service>
  /** Whether the person does it themself where they are: the interface, or an editor for some. */
  byHand(principal: Principal, name: string): boolean
  /** Does what the person asks where they do it by hand, under their own rights. */
  byPerson(principal: Principal, name: string, input: unknown, from?: CallOrigin): Promise<unknown>
  /**
   * Whether a call would pass now, before it runs. A tool Wica gives one conversation alone, which
   * `all` does not hold, comes as the service itself. One that must wait for the person is kept, so
   * their answer holds for it alone.
   */
  check(
    caller: Caller,
    service: string | Service,
    input: unknown,
    /**
     * The person accepted a new agent with a sentence, in the conversation that makes it: who it was
     * for as they agreed (ADR 0074). No other sentence allows a call (ADR 0096).
     */
    agreed?: Agreement | null,
  ): Promise<PermissionAnswer>
  /**
   * Whether a sentence of the person ends the wait of the call kept under `key`, which is then not
   * made (ADR 0096): not when the person must answer it themselves, such as a call that always asks, makes
   * a secret, needs a recent sign-in or comes with a change of permission. A call Wica kept
   * nothing of may. `changes`: what the person had changed in it, which the service must take.
   */
  answerableInWords(key: CallKey, changes?: Readonly<Record<string, unknown>>): Promise<boolean>
  /** The lasting answers of the person that would hold for the next call like this one. */
  lasting(caller: Caller, service: string | Service, input: unknown): Promise<Lasting>
  /**
   * Calls a service for an agent or a program. The same call sent again acts once and gets the
   * first result, and one that waited goes on.
   */
  call(
    caller: Caller,
    service: string | Service,
    input: unknown,
    way?: CallWay,
  ): Promise<CallOutcome>
  /**
   * The change of permission `name` with `input`, as the person would read it; refused when the
   * person may not make it. `proposedBy` is who proposes it, when what it makes follows from that.
   */
  proposal(
    person: string,
    name: string,
    input: unknown,
    proposedBy?: Principal,
  ): Promise<ProposalView | Refusal>
  /**
   * Keeps the person's answer to a call that waits for them: their agreement, the change of
   * permission they accept, which happens now under their own rights, or a refusal of whatever it
   * waits for.
   */
  decide(
    principal: Principal,
    key: CallKey,
    decision: Decision,
    from?: CallOrigin,
  ): Promise<Answered | Refusal>
  /** Gives a waiting call the secrets it asked for, and runs it at once, keeping none. */
  give(
    principal: Principal,
    key: CallKey,
    secrets: Readonly<Record<string, string>>,
    from?: CallOrigin,
  ): Promise<Answered | Refusal>
  /** The calls that wait for the person. */
  waitingFor(person: string): Promise<readonly CallRecord[] | Refusal>
  /**
   * Calls a service for a program under `callId`, or, when it names none, under the identifier of
   * its equal call that has not run yet, else a new one.
   */
  callOfProgram(
    callerOf: (callId: string) => Caller,
    name: string,
    input: unknown,
    callId: string | undefined,
  ): Promise<CallOutcome & { readonly callId: string }>
}
