// The JSON of Wica's public API (ADR 0008): the bodies of its actions, the records it answers
// with and its errors. Wica serves this contract and the client speaks it, so it lives in the
// published client and Wica imports it from here, as it does the sync protocol.

import { inLanguage, type InOthers, type Language, type LanguageChoice } from './language.ts'
import type { LookView } from './look.ts'
import type { Item, Part, ReasoningLevel, ToolMode } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { AskUserAnswer } from '@workers-intelligence-commons/question-tools'
import type { Change, Entry } from '../sync/protocol.ts'
export { asleepAt, SLEEP_AFTER_MS, sleepsAt, waitsForSomething } from './sleep.ts'
import type { BranchRecord } from './branches.ts'
export {
  type BranchRecord,
  lineOf,
  rootOf,
  sameConversation,
  type Versions,
  versionsOf,
} from './branches.ts'

export type { AskUserAnswer, Item, Part, PermissionRule, ReasoningLevel, ToolMode }

/** Where the API lives on Wica. */
export const API_PREFIX = '/api'

/**
 * Why Wica refused an action. Each one has its HTTP status:
 * - `InvalidRequest` (400): the body or a parameter does not have the expected shape;
 * - `Unauthenticated` (401): the request carries no valid credential;
 * - `Forbidden` (403): the credential does not reach this resource, or lacks the right;
 * - `UnknownConversation` (404): no such conversation or agent, or not one of the person's;
 * - `NotAnAgent` (409): the action needs an agent and the conversation has none;
 * - `HasAgent` (409): the conversation to give an agent has one already;
 * - `NoVoice` (409): nobody who pays for this conversation has an access that dictates, or that
 *   reads aloud;
 * - `VoiceFailed` (502): the voice could not be paid for or did not answer, for the reason given;
 * - `UnknownMessage` (404): the conversation holds no message of the person with this identifier;
 * - `AgentStopped` (409): the conversation is stopped and takes no input;
 * - `InvalidTimer` and `InvalidLimit` (422): Wica refused the timer or the limit;
 * - `TimerMoved` (409): the timer no longer waits for the time the request names, because it fired or
 *   was moved; `reason` gives the one it waits for now;
 * - `TooManyChecks` (409): the agent has as many checks as it may, so none is put back until one ends;
 * - `NotOffered` (404): this server does not run the feature, such as secrets on a server without a
 *   master key;
 * - `OutdatedVersion` (409): the person answered a text that changed since they read it;
 * - `UnknownOrganization` (404) and `OrganizationExists` (409): an administration route named an
 *   organization that does not exist, or created one whose id is taken;
 * - `LastOwner` (409): the change would leave an organization without an owner;
 * - `LastAdministrator` (409): the change would leave this Wica without an administrator;
 * - `DailyLimitReached` (429): a guest sent its messages of the day;
 * - `UnknownConnector` (404): no such Connector, or not one the person may see;
 * - `UnknownAccount` (404): the Connector has no account with this identifier;
 * - `LastAccount` (409): the account is the only one of its Connector, which keeps one at least;
 * - `UnknownCatalogEntry` (404): the catalog of known servers has no entry with this identifier;
 * - `NameTaken` (409): the owner already has a Connector or a skill of this name, or an
 *   account of this label;
 * - `UnknownSkill` (404): no such skill, or not one the person may see;
 * - `UnknownDevice` (404): none of the person's browsers has this address for notifications;
 * - `TestedJustNow` (429): the person asked for a test notification a few seconds after another;
 * - `FilesFull` (413): the file would pass what this Wica keeps for each person; `reason` says how
 *   much there is and what to do;
 * - `UnknownConfirmation` (404): no notification target of the person waits for this link;
 * - `SignInFailed` (502): the Connector's authorization server refused the sign-in, or answered
 *   what Wica cannot follow;
 * - `MachineUnreachable` (502): the machine a Connector is reached through is offline, refused to
 *   forward the request, or could not reach the server; `reason` says which;
 * - `SecretWithheld` (403): a model server's key or a Connector's credential would go through a
 *   machine whose person may not use it, so Wica does not send it there; `reason` names the
 *   machine;
 * - `UnknownProvider` (404): no provider of models has this identifier, or it offers no such way
 *   to connect;
 * - `KeyRefused` (422): the provider of models refused the key when Wica called it once with it;
 * - `ProviderUnreachable` (502): the provider of models could not be reached, or failed on its
 *   side, so Wica could not check the key and did not keep it;
 * - `UnknownSignIn` (404): no sign-in to a provider of models that the person started waits for
 *   an answer under this identifier;
 * - `UnknownServer` (404): the level has no model server with this identifier;
 * - `InTrash` (409): the conversation is in the trash, and takes no input until it is restored;
 * - `NotInTrash` (409): only a conversation in the trash can be erased at once;
 * - `SignInAgain` (403): the action needs a sign-in of the last minutes, such as deleting the
 *   account: the person signs in again first;
 * - `UnknownButton` (404): the person has no such button, or it is of another room than the agent's;
 * - `TooManyButtons` (409): the person has as many buttons as they may;
 * - `UnknownBank` (404): no such bank is the person's, or is there for them to spend from;
 * - `UnknownPerson` (404): no account on this Wica signs in with this email address;
 * - `LastWayIn` (409): the passkey or the password is the only way the person has to come in, so
 *   they keep it;
 * - `WrongPassword` (401): the email address and the password do not go together, which says
 *   nothing of whether the address has an account;
 * - `PasskeyRefused` (401): no account has this passkey, or it did not sign what it was asked to;
 * - `TooManyTries` (429): too many passwords were tried for this address; `reason` says until when;
 * - `PasswordRefused` (422): the new password is too short, too long or too easy to guess, as
 *   `reason` says;
 * - `LinkEnded` (404): the link was used, is too old, or never was;
 * - `OtherPerson` (409): the link confirms the address of someone else than who is signed in;
 * - `PersonDeactivated` (403): the person has no access to this Wica any more;
 * - `SsoUnreachable` (503): the SSO that lets people in does not answer;
 * - `EmailUnavailable` (503): this Wica cannot send an email now;
 * - `InvalidName` (400): the name is empty or too long;
 * - `RightsTooWide` (403): the key asks for rights its person does not hold;
 * - `NotFound` (404): the person has no such key or passkey;
 * - `SignUpClosed` (403): this Wica creates accounts on invitation, and the address is not
 *   invited (ADR 0036);
 * - `InvalidSetupToken` (403): the setup token is not the one this Wica issued, or it was used
 *   already (ADR 0040);
 * - `NotWorking` (422): a setting of the instance was tried and does not work, as `reason` says;
 *   nothing was kept (ADR 0080);
 * - `Changed` (409): what the person was shown as they answered is not so any more; nothing was done
 *   (ADR 0074);
 * - `ProposalEnded` (409): what was proposed changed since, so the request ended and nothing was done;
 * - `UnknownRequest` (404): nothing of this name waits for the person, or it was answered already
 *   (ADR 0056);
 * - `StorageUnavailable` (503): Wica could not reach its storage; trying later may succeed.
 */
export type ApiErrorTag =
  | 'InvalidRequest'
  | 'Unauthenticated'
  | 'Forbidden'
  | 'UnknownConversation'
  | 'NotAnAgent'
  | 'HasAgent'
  | 'UnknownMessage'
  | 'UnknownNote'
  | 'UnknownFile'
  | 'FileTooLarge'
  | 'FilesFull'
  | 'FilesApart'
  | 'NoVoice'
  | 'VoiceFailed'
  | 'NoteChanged'
  | 'Changed'
  | 'ProposalEnded'
  | 'UnknownThing'
  | 'ThingChanged'
  | 'UnknownBranch'
  | 'Working'
  | 'AgentStopped'
  | 'InvalidTimer'
  | 'TimerMoved'
  | 'TooManyChecks'
  | 'InvalidLimit'
  | 'NotAMember'
  | 'NotOffered'
  | 'OutdatedVersion'
  | 'UnknownOrganization'
  | 'OrganizationExists'
  | 'LastOwner'
  | 'LastAdministrator'
  | 'DailyLimitReached'
  | 'UnknownConnector'
  | 'UnknownAccount'
  | 'LastAccount'
  | 'UnknownCatalogEntry'
  | 'NameTaken'
  | 'UnknownSkill'
  | 'UnknownConfirmation'
  | 'UnknownDevice'
  | 'TestedJustNow'
  | 'UnknownMachine'
  | 'UnknownPairing'
  | 'PairingClosed'
  | 'SignInFailed'
  | 'MachineUnreachable'
  | 'SecretWithheld'
  | 'UnknownProvider'
  | 'KeyRefused'
  | 'ProviderUnreachable'
  | 'UnknownSignIn'
  | 'UnknownServer'
  | 'InTrash'
  | 'NotInTrash'
  | 'SignInAgain'
  | 'UnknownPerson'
  | 'UnknownButton'
  | 'TooManyButtons'
  | 'UnknownBank'
  | 'LastWayIn'
  | 'WrongPassword'
  | 'PasskeyRefused'
  | 'TooManyTries'
  | 'PasswordRefused'
  | 'LinkEnded'
  | 'SsoUnreachable'
  | 'OtherPerson'
  | 'PersonDeactivated'
  | 'EmailUnavailable'
  | 'InvalidName'
  | 'RightsTooWide'
  | 'NotFound'
  | 'SignUpClosed'
  | 'InvalidSetupToken'
  | 'NotWorking'
  | 'UnknownRequest'
  | 'StorageUnavailable'

export const API_ERROR_STATUS: Record<ApiErrorTag, number> = {
  UnknownNote: 404,
  UnknownFile: 404,
  FileTooLarge: 413,
  FilesFull: 413,
  FilesApart: 503,
  NoteChanged: 409,
  Changed: 409,
  UnknownThing: 404,
  ThingChanged: 409,
  InvalidRequest: 400,
  Unauthenticated: 401,
  Forbidden: 403,
  UnknownConversation: 404,
  NotAnAgent: 409,
  HasAgent: 409,
  UnknownMessage: 404,
  NoVoice: 409,
  VoiceFailed: 502,
  UnknownBranch: 404,
  Working: 409,
  AgentStopped: 409,
  InvalidTimer: 422,
  TimerMoved: 409,
  TooManyChecks: 409,
  InvalidLimit: 422,
  NotAMember: 403,
  NotOffered: 404,
  OutdatedVersion: 409,
  ProposalEnded: 409,
  UnknownOrganization: 404,
  OrganizationExists: 409,
  LastOwner: 409,
  LastAdministrator: 409,
  DailyLimitReached: 429,
  UnknownConnector: 404,
  UnknownAccount: 404,
  LastAccount: 409,
  UnknownCatalogEntry: 404,
  NameTaken: 409,
  UnknownSkill: 404,
  UnknownConfirmation: 404,
  UnknownDevice: 404,
  TestedJustNow: 429,
  UnknownMachine: 404,
  UnknownPairing: 404,
  PairingClosed: 410,
  SignInFailed: 502,
  MachineUnreachable: 502,
  SecretWithheld: 403,
  UnknownProvider: 404,
  KeyRefused: 422,
  ProviderUnreachable: 502,
  UnknownSignIn: 404,
  UnknownServer: 404,
  InTrash: 409,
  NotInTrash: 409,
  SignInAgain: 403,
  UnknownPerson: 404,
  UnknownButton: 404,
  TooManyButtons: 409,
  UnknownBank: 404,
  LastWayIn: 409,
  WrongPassword: 401,
  PasskeyRefused: 401,
  TooManyTries: 429,
  PasswordRefused: 422,
  LinkEnded: 404,
  SsoUnreachable: 503,
  OtherPerson: 409,
  PersonDeactivated: 403,
  EmailUnavailable: 503,
  InvalidName: 400,
  RightsTooWide: 403,
  NotFound: 404,
  SignUpClosed: 403,
  InvalidSetupToken: 403,
  NotWorking: 422,
  UnknownRequest: 404,
  StorageUnavailable: 503,
}

/** The body of every refusal. `reason` explains it to a person, never to code. */
export type ApiError = { readonly error: ApiErrorTag; readonly reason?: string }

/** The right an API credential needs; a person's sessions hold every right. */
export const AGENTS_RIGHT = 'agents'

// ---------------------------------------------------------------------------------------------
// Records

/**
 * How the person arranges their list (ADR 0057), which changes nothing but what they see: the
 * folder a room is in, whether it is a favorite, kept at the top, and whether it is hidden, which
 * sends no notification of it. Absent from the entries written before, as `null` and `false`.
 */
export type Arranged = {
  readonly folder?: string | null
  readonly favorite?: boolean
  readonly hidden?: boolean
}

/** An agent, as the API shows it. Its direct conversation has the same identifier. */
export type AgentView = Arranged & {
  readonly id: string
  readonly kind: 'agent'
  /** The agent that made it (ADR 0057), whose budget it spends from; `null` for the others. */
  readonly madeBy: string | null
  readonly name: string
  /**
   * The instructions the person wrote for an agent made before ADR 0035, which it keeps; empty for
   * the agents made since, whose instructions come from Wica alone.
   */
  readonly instructions: string
  readonly model: string | null
  /** The thinking level that goes with `model` (ADR 0065); `null`, the provider chooses. */
  readonly reasoning: ReasoningLevel | null
  readonly organizationId: string | null
  readonly toolMode: ToolMode
  readonly stopped: boolean
  readonly hasWebhook: boolean
  /**
   * The Connectors the agent uses, by identifier (ADR 0033); no other Connector reaches it. A
   * change reaches the agent at the person's next message.
   */
  readonly connectors: readonly string[]
  /**
   * The machines, skills and model accesses the agent uses, by identifier, or `null` for every one
   * its person may use (ADR 0040). It never uses one its person may not.
   */
  readonly machines: readonly string[] | null
  readonly skills: readonly string[] | null
  /**
   * With `skills` at `null`, those of other people it was given: every skill its person may use does
   * not hold one that someone else shares with them (ADR 0082).
   */
  readonly sharedSkills?: readonly string[]
  /**
   * Those of other people whose author wrote a new text since the person accepted one: the agent
   * goes on with the accepted text until the person accepts the new one (ADR 0082). Said where an
   * agent is read or listed, and left out without any.
   */
  readonly newSkillTexts?: readonly string[]
  readonly models: readonly string[] | null
  /** The journal the interface shows and the agent continues, as `journalId` names it. */
  readonly journal: string
  /** The journals of the earlier conversations of the thread, oldest first (ADR 0057). */
  readonly earlier: readonly string[]
  /** The branches a rewrite made in the thread (ADR 0061). */
  readonly branches: readonly BranchRecord[]
  /** An ISO 8601 date. */
  readonly createdAt: string
  /** When the agent went in the trash, an ISO 8601 date; `null` outside it (ADR 0027). */
  readonly deletedAt: string | null
  /** What its crab wears and what its room holds (ADR 0108); left out when nobody chose anything. */
  readonly look?: LookView
}

/** An agent in the list of its person's. */
export type ListedAgentView = AgentView & {
  /** Whether what it does goes ahead without asking, save what was answered apart (ADR 0084). */
  readonly yolo: boolean
}

/**
 * A conversation, with an agent or none (ADR 0023), as the API shows it. Every conversation
 * takes the same actions; those of an agent need `agent` to be set.
 */
export type ConversationView = Arranged & {
  readonly id: string
  readonly title: string
  /**
   * What the conversation is (ADR 0057): an agent's direct conversation, a channel, or the journal
   * an agent keeps of a channel; `null` for a conversation without agent.
   */
  readonly agent: 'agent' | 'channel' | 'seat' | null
  readonly organizationId: string | null
  readonly model: string | null
  /** The thinking level that goes with `model` (ADR 0065); `null`, the provider chooses. */
  readonly reasoning: ReasoningLevel | null
  /**
   * What answers, for someone who does not choose the model because they do not manage the
   * conversation (ADR 0082): `null` when Wica cannot tell, and in a channel, where each agent has
   * its own. Absent for whoever chooses it.
   */
  readonly answersWith?: AnsweringModelView | null
  readonly stopped: boolean
  /** A channel's agents, by identifier, in the order they joined. */
  readonly members?: readonly string[]
  /** A channel of two agents, which the first of them began. */
  readonly between?: boolean
  /** The agents of a channel wait for the person to let them go on, past their limit. */
  readonly held?: boolean
  /** Set for a channel that is a Wiconseil (ADR 0107). */
  readonly wiconseil?: WiconseilView
  /**
   * The journal the interface shows and the conversation continues, as `journalId` names it: a
   * rewrite by the person (ADR 0033) moves it to a new one.
   */
  readonly journal: string
  /** The journals of the earlier conversations of the thread, oldest first (ADR 0057). */
  readonly earlier: readonly string[]
  /** The branches a rewrite made in the thread (ADR 0061). */
  readonly branches: readonly BranchRecord[]
  /** The sheet on the wall of its room (ADR 0102); left out when there is none. */
  readonly sheet?: SheetView
  /** What its crab wears and what its room holds (ADR 0108); left out when nobody chose anything. */
  readonly look?: LookView
  /** An ISO 8601 date. */
  readonly createdAt: string
  /** When the conversation went in the trash, an ISO 8601 date; `null` outside it (ADR 0027). */
  readonly deletedAt: string | null
}

export type StepState = 'to_do' | 'waits_for_person' | 'done'

/** A step of the sheet of a long errand (ADR 0102). */
export type SheetStep = {
  readonly id: string
  readonly name: string
  /** What there is to know or do for it, in Markdown; empty for nothing more. */
  readonly description: string
  readonly state: StepState
  /** The things of the room's shelf it needs or made, by identifier. */
  readonly things: readonly string[]
  /** Who wrote it; `name`: what a person was called then. */
  readonly by: {
    readonly kind: 'agent' | 'person'
    readonly id: string
    readonly name?: string
  }
  /** When it was ticked, an ISO 8601 date; `null` while it is not. */
  readonly doneAt: string | null
}
export type SheetView = { readonly title: string; readonly steps: readonly SheetStep[] }
export type SheetResult = { readonly sheet: SheetView | null }
export type StepWords = {
  readonly name?: string
  readonly description?: string
  readonly state?: StepState
  readonly things?: readonly string[]
}

export type TimerView = {
  readonly id: string
  /** Who set it: an agent, a program the person connected, or the person. */
  readonly setBy: 'agent' | 'program' | 'person'
  readonly note: string
  /** An ISO 8601 date. */
  readonly nextAt: string
  readonly everyMs: number | null
  /** When it would have fired next, had this one time not been moved; `null` when it was not. */
  readonly movedFrom: string | null
  /** The name of who asked the agent for it, besides its owner (ADR 0082); `null` for the owner's. */
  readonly askedBy: string | null
}

/** When a timer that was moved or put back fires. */
export type TimerMoment = Pick<TimerView, 'id' | 'nextAt'>

/** What was put back, a timer or a check, and when it comes next; `null` for a check that stopped. */
export type RestoredMoment = { readonly id: string; readonly nextAt: string | null }

/** A check of an agent (ADR 0076): a script that runs repeatedly and says whether to wake it. */
export type CheckView = {
  readonly id: string
  /** What it watches for, in the agent's words. */
  readonly note: string
  /** The name of who asked for it, as for a timer. */
  readonly askedBy: string | null
  readonly script: string
  readonly everyMs: number
  /**
   * `scheduled` until its next run, `running`, `waiting` for the person's answer to one of its
   * calls, or `stopped` after its failures, until its agent repairs it.
   */
  readonly state: 'scheduled' | 'running' | 'waiting' | 'stopped'
  /** When it runs next, an ISO 8601 date; `null` unless it is scheduled. */
  readonly nextAt: string | null
  /** Its last answer; `null` before the first. */
  readonly last: {
    readonly at: string
    readonly answer: 'no' | 'yes' | 'failed'
    /** The prompt of a yes, or why it failed. */
    readonly text: string | null
  } | null
}

export type Urgency = 'low' | 'normal' | 'high'

/** A device of the person that receives notifications: a browser, or a computer with the application. */
export type NotificationDevice = {
  readonly channel: 'web-push' | 'computer'
  /** What names it: the address of a browser's subscription, or the identifier of the machine. */
  readonly endpoint: string
  readonly minimum: Urgency
  /** What the person recognizes it by, such as `Firefox on Android`. */
  readonly name: string
  readonly off: boolean
  readonly addedAt: string
}

/** Where notifications go, and which pass when. */
export type NotificationSettings = {
  readonly targets: readonly (
    | NotificationDevice
    | {
        readonly channel: 'email'
        readonly address: string
        readonly minimum: Urgency
        /**
         * On a server that asks for proof, whether the person opened the link sent to the address:
         * nothing but that link goes to it before. Wica ignores it when it is sent.
         */
        readonly confirmed?: boolean
      }
    | {
        readonly channel: 'ntfy'
        readonly server: string
        readonly topic: string
        readonly minimum: Urgency
      }
  )[]
  readonly quietHours: {
    readonly from: number
    readonly to: number
    readonly timeZone: string
    /** The least urgent notification that still goes out; `nothing` holds every one. */
    readonly passes: Urgency | 'nothing'
  } | null
}

/** The most an agent may spend per period: an amount, or a share of its person's cap. */
export type Cap =
  | { readonly kind: 'amount'; readonly amount: number }
  | { readonly kind: 'share'; readonly share: number }

/**
 * Whose secrets a call reaches, such as the keys of model providers: the person's own, an
 * organization's, which its admins write, or the instance's, which its admins write.
 */
export type SecretOwner =
  | { readonly kind: 'person' }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'instance' }

/** A provider of models, as the model picker and the settings show it (ADR 0022). */
export type ModelProviderView = {
  /** Such as `anthropic`; `wica` is this Wica's own model, `test` its Test provider, and a model
   * server's id starts with `server-`. */
  readonly id: string
  readonly name: string
  /**
   * The name of the provider's logo in LobeHub's icon set (`@lobehub/icons`), such as
   * `anthropic`; `null` for a provider the set does not draw, which the interface shows by a
   * plain icon or its initial.
   */
  readonly logo: string | null
}

/**
 * Whose access pays a model's calls: the person's, the organization's the agent spends for,
 * one someone shares with them, the instance's, or nobody's for a model that needs no access, such as the Test provider's.
 */
export type ModelAccessLevel = 'person' | 'organization' | 'shared' | 'instance' | null

/** A model the caller's access reaches, as the model picker shows it. */
export type ModelView = {
  /** `<provider>/<model>`: what a message or a new agent names. */
  readonly id: string
  readonly name: string
  readonly provider: ModelProviderView
  /** The reasoning levels it accepts, weakest first; empty for a model that does not reason. */
  readonly reasoningLevels: readonly ReasoningLevel[]
  /** The tokens it reads in one request. */
  readonly contextSize: number
  readonly access: ModelAccessLevel
}

/** The model that answers someone who does not choose it, with its thinking level. */
export type AnsweringModelView = Pick<ModelView, 'id' | 'name' | 'provider' | 'reasoningLevels'> & {
  readonly reasoning: ReasoningLevel | null
}

/**
 * Where the model a Wicamarade uses comes from (ADR 0065), nearest first: its own, the person's or
 * the organization's, the instance's, one the payer's access reaches, or the Test provider.
 */
export type ModelChoiceLevel =
  | 'wicamarade'
  | 'person'
  | 'organization'
  | 'instance'
  | 'reachable'
  | 'test'

/** The models the caller's access reaches, and the one a Wicamarade that names none uses. */
export type ModelsView = {
  readonly default: string
  /** The thinking level that goes with `default`; `null` leaves it to the provider. */
  readonly defaultReasoning: ReasoningLevel | null
  /** The level that chose `default`. */
  readonly defaultLevel: ModelChoiceLevel
  readonly models: readonly ModelView[]
  /** The bank that pays for them (ADR 0089), whose models are the only ones here. */
  readonly bank?: { readonly id: string; readonly name: string }
}

/** A model used by default, with its thinking level (ADR 0065). */
export type ModelChoiceView = {
  readonly model: string
  readonly reasoning: ReasoningLevel | null
}

/**
 * The model a person or an organization sets as its default, with its thinking level, `default`
 * leaving the level to the provider; without `model`, it sets none.
 */
export type DefaultModelBody = {
  readonly model?: string
  readonly reasoning?: ReasoningLevel | 'default'
}

/**
 * The model a person or an organization uses by default, as Settings shows it: its own, `null`
 * when it sets none, and what its Wicamarades use without one, which the levels above it decide.
 */
export type DefaultModelView = {
  readonly own: ModelChoiceView | null
  readonly instance: ModelChoiceView | null
  readonly used: ModelChoiceView & { readonly level: ModelChoiceLevel }
}

/**
 * Whose access to models a settings page shows and changes: the person's own, an
 * organization's, which its admins connect, or the instance's, which its admins connect.
 */
export type ModelAccessOwner = SecretOwner

/** How an owner reaches a provider: always, with a key, or through a sign-in; `null`: not yet. */
export type ModelConnectionView =
  | { readonly kind: 'always' }
  | {
      readonly kind: 'key' | 'sign-in'
      /** An ISO 8601 date: when it was connected or last refreshed. */
      readonly since: string
    }
  | null

/**
 * A value a provider needs besides its key, such as the Cloudflare account a key belongs to.
 * `required`: the provider does not work without it; `secret`: a field that hides what is typed.
 */
export type ProviderSettingView = {
  readonly name: string
  readonly label: string
  readonly required: boolean
  readonly secret: boolean
}

/** A provider at one level of access, with the ways to connect it. */
export type ProviderAccessView = ModelProviderView & {
  /**
   * Present when the provider takes an API key, with the name of that key and the other values
   * the key may carry, which `ModelKeyBody.env` gives by their `name`.
   */
  readonly apiKey: {
    readonly name: string
    readonly settings: readonly ProviderSettingView[]
    /** The key opens a subscription, whose calls cost nothing more. */
    readonly subscription?: true
  } | null
  /**
   * Present when the provider offers a sign-in, the way people prefer to an API key (ADR 0050),
   * with its name; `subscription` when it opens a subscription, such as a ChatGPT plan.
   */
  readonly signIn: {
    readonly name: string
    readonly subscription: boolean
    /** It ends in an API key, which pays as any key of the person does. */
    readonly key?: true
  } | null
  readonly connection: ModelConnectionView
}

/** The API a model server speaks (ADR 0049, 0050). */
export type ModelServerApi = 'chat-completions' | 'responses'

/**
 * A model server a level added (ADR 0049): its models are named `<id>/<model>`. Wica reaches it
 * directly, or through `machine`, the identifier of a machine that forwards its requests (ADR
 * 0047). `key` says whether Wica sends a key with each request.
 */
export type ModelServerView = {
  readonly id: string
  readonly name: string
  readonly baseUrl: string
  readonly api: ModelServerApi
  readonly machine: string | null
  readonly key: boolean
  /** An ISO 8601 date: when it was added. */
  readonly since: string
}

/**
 * The providers at one level of access, in the order people prefer them (ADR 0050), and the
 * model servers it added. `notice` asks the person to check that their use respects the
 * provider's terms; the interface shows it wherever someone connects a provider.
 */
export type ModelAccessView = {
  readonly notice: string
  readonly providers: readonly ProviderAccessView[]
  readonly servers: readonly ModelServerView[]
  /**
   * The providers this Wica no longer offers whose key or sign-in it still keeps for this level: no
   * model of them answers, and disconnecting one makes Wica forget it.
   */
  readonly withdrawn: readonly (ModelProviderView & { readonly since: string })[]
}

/**
 * A model server to add: a name for people, the base address of its API, such as
 * `http://127.0.0.1:8080/v1`, the API it speaks, the machine that reaches it if any, by its
 * identifier or by a name the person who adds it gives a machine they may use, which Wica keeps
 * by identifier, and the key it asks for if any, which Wica keeps encrypted and never sends back.
 */
export type ModelServerBody = {
  readonly name: string
  readonly baseUrl: string
  readonly api: ModelServerApi
  readonly machine?: string
  readonly key?: string
}

/**
 * A provider just connected, with the notice about its terms. `warning` holds the provider's
 * words when it took the key but the model Wica checked it with could not answer, for example a
 * model the account has not turned on.
 */
export type ModelConnectedView = {
  readonly provider: ProviderAccessView
  readonly notice: string
  readonly warning?: string
}

/** What a provider's sign-in asks the person, who answers through `answerModelSignIn`. */
export type ModelSignInPrompt =
  | {
      /** `code`: a code the provider showed after the person signed in on its site, to paste. */
      readonly kind: 'text' | 'secret' | 'code'
      readonly message: string
      readonly placeholder?: string
    }
  | {
      readonly kind: 'select'
      readonly message: string
      readonly options: readonly {
        readonly id: string
        readonly label: string
        readonly description?: string
      }[]
    }

/**
 * What happens during a provider's sign-in, in order. `started` names the sign-in and carries the
 * notice about the provider's terms; `open` gives the page where the person signs in;
 * `device-code` gives a code to type on the provider's page; `prompt` waits for the person's
 * answer; `done` and `failed` end it. `warning` is set the first time an owner connects a
 * subscription.
 */
export type ModelSignInEvent =
  | { readonly type: 'started'; readonly signInId: string; readonly notice: string }
  | { readonly type: 'open'; readonly url: string; readonly instructions?: string }
  | {
      readonly type: 'device-code'
      readonly code: string
      readonly url: string
      readonly expiresInSeconds?: number
    }
  | {
      readonly type: 'info'
      readonly message: string
      readonly links?: readonly { readonly url: string; readonly label?: string }[]
    }
  | { readonly type: 'progress'; readonly message: string }
  | { readonly type: 'prompt'; readonly prompt: ModelSignInPrompt }
  | {
      readonly type: 'done'
      readonly provider: ProviderAccessView
      readonly notice: string
      readonly warning: string | null
    }
  | { readonly type: 'failed'; readonly code: ModelSignInFailure; readonly reason: string }

/**
 * Why a model sign-in ended without a credential; in every case Wica stored nothing.
 * `expired`: no answer came before the sign-in's time ran out. `cancelled`: the person left.
 * `refused`: the provider refused the sign-in, such as a wrong code. `forbidden`: the person may
 * no longer manage that level's access. `storage-unavailable`: Wica could not keep the sign-in.
 */
export type ModelSignInFailure =
  | 'expired'
  | 'cancelled'
  | 'refused'
  | 'forbidden'
  | 'storage-unavailable'

/** How a model sign-in ended: the last event of its stream, without what only the window needs. */
export type ModelSignInEnd =
  | { readonly type: 'done' }
  | { readonly type: 'failed'; readonly code: ModelSignInFailure; readonly reason: string }

/**
 * What became of a sign-in, for the page the provider sends the browser back to. `end` is `null`
 * while Wica still finishes it.
 */
export type ModelSignInBack = {
  readonly provider: { readonly id: string; readonly name: string }
  readonly end: ModelSignInEnd | null
}

/** A text the person accepts, at the version they read. */
export type ConsentTextView = {
  readonly id: string
  readonly version: string
  readonly title: string
  readonly body: string
}

/** A role of a member in an organization (ADR 0020), from the most rights to the fewest. */
export const ROLE_NAMES = ['owner', 'admin', 'member', 'viewer'] as const
export type RoleName = (typeof ROLE_NAMES)[number]

/** An organization, as the administration routes show it. */
export type OrganizationView = {
  readonly id: string
  readonly name: string
  /** An ISO 8601 date. */
  readonly createdAt: string
}

/** A member of an organization, their name and their role. */
export type MemberView = {
  readonly personId: string
  readonly name: string
  readonly role: RoleName
  /** When this role ends by itself and the one before applies again; `null` when it lasts. */
  readonly until: string | null
}

/** The members of an organization, and those who are none until a moment, by name. */
export type MembersView = {
  readonly members: readonly MemberView[]
  readonly setAside: readonly {
    readonly personId: string
    readonly name: string
    /** An ISO 8601 date. */
    readonly until: string
  }[]
}

/**
 * Adds to an organization the person who signs in with `email`, an address their sign-in vouched
 * for, such as a confirmed one.
 */
export type NewMemberBody = { readonly email: string; readonly role: RoleName }

/** An account an organization's admins may add: one on this Wica that is not a member yet. */
export type CandidateView = { readonly id: string; readonly name: string }

/**
 * What a level may spend on models in a month, in the unit of the caps, US dollars (ADR 0028):
 * its own cap, its limit once the levels above it count, `null` for none, and what it spent.
 */
export type SpendingView = {
  readonly cap: Cap | null
  readonly limit: number | null
  readonly spent: number
}

/** The usage limits of the instance and of each account, since the start of the month. */
export type InstanceLimitsView = {
  /** An ISO 8601 date: the start of the month the amounts spent count from. */
  readonly since: string
  readonly instance: SpendingView
  readonly people: readonly (SpendingView & { readonly personId: string; readonly name: string })[]
}

/** The usage limits of an organization and of each of its members, since the start of the month. */
export type OrganizationLimitsView = {
  /** An ISO 8601 date: the start of the month the amounts spent count from. */
  readonly since: string
  readonly organization: SpendingView
  readonly members: readonly (SpendingView & {
    readonly personId: string
    readonly name: string
  })[]
}

export type NewOrganizationBody = {
  readonly id: string
  readonly name: string
  /** The person who becomes its owner; absent, the admin who creates it. */
  readonly owner?: string
}

/**
 * The conversation in which Wica's house crab sets Wica up with the person, and whether a model
 * talks there yet: the person's own, or one of the organization the conversation then names, which
 * pays for it. Until one does, the crab says only what Wica wrote for it.
 */
export type SetupConversationView = LedConversationView

/** The languages in which Wica wrote the first question of a new agent (ADR 0074). */
export const NEWCOMER_LANGUAGES = ['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl'] as const
export type NewcomerLanguage = (typeof NEWCOMER_LANGUAGES)[number]

/**
 * What asks for the conversation in which the person makes a new agent (ADR 0074). It works for
 * `organizationId`, or for the person, when they said nothing there yet, or when they `chose` it.
 */
export type NewAgentConversationBody = {
  readonly organizationId?: string
  readonly chosen?: boolean
  /** The language of the first question, as a browser names it. */
  readonly language?: string
  /** The conversation the page shows: once over, it answers with the agent it made. */
  readonly of?: string
}

/** A conversation led by a crab of Wica, and whether a model that may answer it does yet. */
export type LedConversationView = {
  readonly conversation: ConversationView
  readonly talks: boolean
  /** The agent it made, once it is over (ADR 0074). */
  readonly made?: string
  /**
   * The organization the person asked for or was making it for, and may not any more: it now works
   * for the person, until they choose or may again. `name` is `null` when it is gone.
   */
  readonly returned?: { readonly organizationId: string; readonly name: string | null }
}

/** A button of the person (ADR 0100): one press sends `text` as their message in `conversation`. */
export type ButtonView = {
  readonly id: string
  readonly conversation: string
  readonly name: string
  readonly text: string
}
export type ButtonsView = { readonly buttons: readonly ButtonView[] }

/** The sizes of the text of the whole interface. */
export type TextSize = 'usual' | 'large' | 'larger' | 'largest'

/** What the files of the person take, and may take, in bytes; `null` without a limit (ADR 0110). */
export type FileSpaceView = {
  readonly space: { readonly used: number; readonly most: number } | null
}

/**
 * The person's account as they see it: who they are, whether they administer the instance, and
 * their role in each organization they belong to (ADR 0020).
 */
export type AccountView = {
  readonly id: string
  readonly name: string
  /** The name others find them by, without its `@`; `null` for a guest. */
  readonly username: string | null
  /** Whether the person administers the instance. */
  readonly administrator: boolean
  /** Nobody administers the instance yet: the code its server printed makes the person the first. */
  readonly awaitsAdministrator: boolean
  /** The address of the person, once it is confirmed that it is theirs. */
  readonly email: string | null
  /** What the move to an SSO asks of them; `null` when nothing. */
  readonly move: MoveView | null
  /**
   * For an administrator: since when, within a day, people new to this Wica got no email because too
   * many were asked for, as an ISO 8601 date; `null` otherwise.
   */
  readonly turnedAwaySince: string | null
  /**
   * When the person signed in to the session that asks, as an ISO 8601 date; `null` for a key
   * or a token. Deleting the account takes a sign-in of the last 5 minutes.
   */
  readonly signedInAt: string | null
  /**
   * When the person finished or skipped the setup of their first visit, as an ISO 8601 date;
   * `null` until then. The interface shows setup only while it is `null`.
   */
  readonly setupEndedAt: string | null
  /**
   * The theme the person chose for every device, `system` for the system's; `null` while they never
   * chose one, which looks as the system does.
   */
  readonly theme: 'light' | 'dark' | 'system' | null
  /** The language the person chose for every device, `system` for the one of each device. */
  readonly language: LanguageChoice
  /** The language of the device they used last, which only the page knows; `null` until it said so. */
  readonly systemLanguage: Language | null
  /** The size of the text the person chose for every device; `null` while they never chose. */
  readonly textSize: TextSize | null
  readonly organizations: readonly {
    readonly id: string
    readonly name: string
    readonly role: RoleName
  }[]
}

/** The version of a text the person accepted, and when (ADR 0015). */
export type ConsentAnswerView = {
  readonly consentId: string
  readonly version: string
  /** An ISO 8601 date. */
  readonly acceptedAt: string
}

/** An API key of the person, for scripts; its token was shown once, when it was created. */
export type ApiKeyView = {
  readonly id: string
  readonly name: string
  /** The rights it holds, within the person's: `wica` for all, `agents` for the API. */
  readonly rights: readonly string[]
  /** An ISO 8601 date. */
  readonly createdAt: string
  /** When it stops working by itself, an ISO 8601 date; `null` when it lasts until revoked. */
  readonly expiresAt: string | null
}

/** A new API key: its name, and its rights, every right of the person when absent. */
export type NewApiKeyBody = {
  readonly name: string
  readonly rights?: readonly string[]
  /**
   * Whether programs with this key send messages and set timers without asking each time: `allow`
   * or `pending`, as the page that connects a program asks (ADR 0056). Absent, they ask.
   */
  readonly unasked?: 'allow' | 'pending'
}

/** The administrators of the instance, and those who are, or are not, only until a moment. */
export type InstanceAdminsView = {
  readonly admins: readonly string[]
  readonly temporary: readonly {
    readonly personId: string
    /** Whether the person administers it until then, or was set aside until then. */
    readonly administrator: boolean
    /** An ISO 8601 date. */
    readonly until: string
  }[]
}

/** An account of the instance, as its admins see it. */
export type AdminAccountView = {
  readonly id: string
  readonly name: string
  /** The confirmed address of the person; `null` when they confirmed none. */
  readonly email: string | null
  /** ISO 8601 dates; `deactivatedAt` is set once the person has no access any more. */
  readonly createdAt: string
  readonly deactivatedAt: string | null
  readonly administrator: boolean
  /** What the move to an SSO asks of them; `null` when nothing. */
  readonly move: MoveView | null
  /** Whether an admin may make a link that lets the person in, or ties their account to the SSO. */
  readonly linkOffered: boolean
}

/** A link that lets one person in once, which an administrator gives them. */
export type SignInLinkView = {
  readonly url: string
  /** An ISO 8601 date. */
  readonly until: string
}

/**
 * Who may create an account on the instance, as its admins set it (ADR 0036): `open` lets anyone
 * who reaches it, `invitation` only the invited addresses.
 */
export type SignUpView = {
  readonly mode: 'open' | 'invitation'
  /** The addresses invited and not used yet, in lowercase, ordered. */
  readonly invitations: readonly {
    readonly email: string
    /** The person who invited it. */
    /** `null` once they are gone. */
    readonly invitedBy: string | null
    /** ISO 8601. */
    readonly invitedAt: string
  }[]
}

/**
 * Where a guest stands with the account they may ask an administrator for (ADR 0097): `closed` where
 * nobody asks for one, since anyone creates theirs or a directory decides, and `open` before they ask.
 */
export type OwnAccountRequestView =
  | { readonly state: 'closed' | 'open' }
  | { readonly state: 'waiting' | 'accepted'; readonly email: string }
  /** `again`: when they may ask again, in ISO 8601. */
  | { readonly state: 'refused'; readonly email: string; readonly again: string }

/** The guests who wait for an account, one for each address, as the administrators see them. */
export type AccountRequestsView = {
  readonly requests: readonly {
    readonly email: string
    /** ISO 8601. */
    readonly askedAt: string
  }[]
}

/** What a million tokens of each kind cost, in US dollars. */
export type PricesView = {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
}

/** The place where the files are kept: where Wica runs, or a bucket of an S3 service. */
export type FilesPlaceView =
  | { readonly kind: 'here' }
  | {
      readonly kind: 's3'
      readonly endpoint: string
      readonly bucket: string
      readonly region: string
      readonly accessKeyId: string
      /** Whether its secret key is saved, and can be read. */
      readonly key: boolean
    }

/** The proxy in front of Wica that says who sent each request (ADR 0081). */
export type ProxyView = {
  readonly header: string
  /** How many proxies write in that header. */
  readonly count: number
  readonly from: readonly string[]
}
/** The address Wica would see for the administrator with another proxy setting. */
export type ProxyTrialView = { readonly address: string }

/**
 * The settings of the instance as its administrators see them (ADR 0080). A secret that was saved
 * is never sent: a boolean says that there is one, which Wica can read.
 */
export type InstanceSettingsView = {
  /** What this Wica can be set to; the rest is neither shown nor taken. */
  readonly offers: {
    readonly several: boolean
    readonly email: 'smtp' | 'platform' | null
    readonly linkedBilling: boolean
    /** Whether a directory may create and remove people, which goes with an SSO. */
    readonly scim: boolean
  }
  /** The instance's own model; `null` when it has none. */
  readonly model: {
    readonly baseUrl: string
    readonly model: string
    /** `null` when nobody said what it costs. */
    readonly prices: PricesView | null
    readonly key: boolean
  } | null
  readonly providers: readonly {
    readonly id: string
    readonly name: string
    readonly logo: string | null
    readonly offered: boolean
  }[]
  /** The ways a provider opens only to a kind of application, with its condition. */
  readonly ways: readonly {
    readonly id: string
    readonly name: string
    readonly condition: string
    readonly on: boolean
  }[]
  readonly linkedBilling: {
    readonly clientId: string
    readonly federationRuleId: string
    readonly organizationId: string
    readonly serviceAccountId: string
    readonly workspaceId?: string
  } | null
  /** The vendors whose Connectors need a client, with the one that is set. */
  readonly clients: readonly {
    readonly vendor: string
    readonly name: string
    readonly opens: readonly string[]
    readonly clientId: string | null
    readonly secret: boolean
  }[]
  /** Where a vendor sends the browser back, which its page asks for. */
  readonly clientReturnAddress: string
  readonly email: {
    readonly from: string
    readonly smtp: {
      readonly host: string
      readonly port: number
      readonly security: 'starttls' | 'tls' | 'none'
      readonly user: string | null
      readonly password: boolean
    } | null
  } | null
  readonly search: {
    readonly baseUrl: string
    readonly model: string
    /** What a million tokens cost, in US dollars; `null` when nobody said. */
    readonly price: number | null
    readonly key: boolean
  } | null
  /** How people come in, which the variables of the server set; `null` on a Wica of one person. */
  readonly signIn: {
    readonly way: 'wica' | 'sso'
    readonly sso: {
      readonly url: string
      readonly clientId: string
      /** Where the SSO sends the browser back, which its page asks for. */
      readonly returnAddress: string
    } | null
  } | null
  /** The directory of the SSO, when it may create and remove people. */
  readonly scim: {
    readonly groups: readonly ScimGroupView[]
    /** The claim in which the SSO says the identifier the directory gives someone. */
    readonly claim: string
  } | null
  /**
   * The proxy that says who sent each request, and who sent this one as Wica sees it: `null` in
   * `address` when it cannot tell visitors apart. `null` where the platform says it by itself.
   */
  readonly visitors: {
    readonly proxy: ProxyView | null
    readonly address: string | null
    readonly through: string | null
  } | null
  readonly limits: {
    readonly dailyWakes: number
    readonly guestDailyMessages: number
    readonly fileMaxMb: number
    /** What the files of one person may take together, in megabytes; `null` for no limit. */
    readonly personFilesMb: number | null
  }
  readonly files: {
    readonly use: FilesPlaceView
    /** The place the files are being copied to, with how many of them are there. */
    readonly next: {
      readonly place: FilesPlaceView
      readonly copied: number
      readonly total: number
    } | null
    /**
     * The place left, while something is still there: the files no other place has, and those that
     * are still being sent there.
     */
    readonly leaving: {
      readonly place: FilesPlaceView
      readonly alone: number
      readonly arriving: number
    } | null
    /** How many files are found nowhere, which keeps the change of place from ending. */
    readonly missing: number
    /** An administrator agreed to change place without them. */
    readonly without: boolean
    /** Why Wica itself gave up the last change; `null` when it did not. */
    readonly gaveUp: string | null
    /** How many files only the S3 service in use holds, which are lost if it stopped for good. */
    readonly only: number
    /** The services that were left with files, which setting one again finds. */
    readonly left: readonly { readonly place: FilesPlaceView; readonly files: number }[]
    /** Why the copy or the removal cannot go on for now; `null` when it does. */
    readonly problem: string | null
  }
}

/** The settings that can be tried once they are saved. */
export type CheckedSetting = 'model' | 'email' | 'search' | 'files' | 'sso'

/** What a saved setting answers when it is tried; `problem` is `null` when it works. */
export type SettingCheckView = {
  readonly problem: string | null
  /** The server the problem is about, when the setting works and that server alone does not. */
  readonly server: string | null
}

/** The instance's own model; without `key`, the one saved for this address stays. */
export type InstanceModelBody = {
  readonly baseUrl: string
  readonly model: string
  readonly prices?: PricesView
  readonly key?: string
}
export type EmailBody = {
  readonly from: string
  readonly host?: string
  readonly port?: number
  readonly security?: 'starttls' | 'tls' | 'none'
  readonly user?: string
  readonly password?: string
}
/** Sets the proxy in front of Wica; its addresses are separated by commas or spaces. */
export type ProxyBody = { readonly header: string; readonly count?: number; readonly from?: string }
export type SearchBody = { readonly baseUrl: string; readonly model: string; readonly key?: string }
export type FilesServiceBody = {
  readonly endpoint: string
  readonly bucket: string
  readonly region: string
  readonly accessKeyId: string
  readonly secretAccessKey?: string
}

/** The token a directory sends to Wica, shown once. */
export type ScimTokenView = { readonly token: string }

/** The role a group of the directory gives in an organization. */
export type ScimGroupView = {
  readonly group: string
  readonly organization: string
  readonly role: RoleName
}

/** How people come in (ADR 0081): nobody signs in on a Wica of one person (ADR 0003). */
export type WayInView =
  | { readonly mode: 'single-person' }
  | {
      readonly mode: 'sign-in'
      readonly way: 'wica'
      /** Whether Wica sends emails, so that a link lets people in; else they use a password. */
      readonly emailLinks: boolean
      /** Whether browsers take passkeys at the address of this Wica. */
      readonly passkeys: boolean
    }
  | {
      readonly mode: 'sign-in'
      readonly way: 'sso'
      /** The name of the server that signs people in, such as `id.example.org`. */
      readonly name: string
    }

export type PasskeyView = {
  readonly id: string
  readonly name: string
  /** ISO 8601 dates. */
  readonly createdAt: string
  readonly usedAt: string | null
}

/** What lets the person in, on a Wica that signs people in itself. */
export type MyWaysInView = {
  /** Their confirmed address; `null` when they confirmed none. */
  readonly email: string | null
  /** The address they type with their password; `null` when they have no password. */
  readonly password: { readonly address: string } | null
  /** Oldest first. */
  readonly passkeys: readonly PasskeyView[]
}

/** What has access to the person's account besides the browser they are in. */
export type OtherAccessView = {
  /** The other browsers signed in; ISO 8601 dates. */
  readonly browsers: readonly { readonly signedInAt: string }[]
  readonly passkeys: readonly PasskeyView[]
  readonly programs: readonly ProgramView[]
  /**
   * Where else the notifications of the person go, by name: other browsers, and addresses that are
   * not their confirmed one.
   */
  readonly notified: readonly string[]
  /** The passkeys stay when the rest goes, since nothing else lets the person in. */
  readonly passkeysStay: boolean
}

/**
 * What Wica answers to someone who asks for a link by email, the same for every address: whether so
 * many people ask that an email may not leave now.
 */
export type LinkAskedView = { readonly busy: boolean }

/** Where the browser goes next with a link that ties an account to the SSO. */
export type TieView = { readonly to: string }

/** What a move of this Wica to an SSO asks of someone who had an account (ADR 0081). */
export type MoveView = {
  /**
   * When they lose their access unless they come in once through the SSO, as an ISO 8601 date; `null`
   * while no administrator did, which only administrators are told.
   */
  readonly until: string | null
  /** Whether the SSO may find their account by their address; otherwise only a link does. */
  readonly byAddress: boolean
}

/** What a link opens, which the page says before the person uses it. */
export type LinkView = {
  /**
   * `enter` lets someone in; `confirm` makes `email` the address of the person signed in; `tie` has
   * the SSO open an account made before it.
   */
  readonly kind: 'enter' | 'confirm' | 'tie'
  readonly email: string | null
  /** Whom it is for; `null` when it creates an account, which needs a name. */
  readonly name: string | null
}

/** A machine Wica reaches at its address, such as one that runs in the cloud (ADR 0012). */
export type MachineEndpointView = {
  readonly id: string
  readonly name: string
  readonly url: string
  readonly online: boolean
  /** An ISO 8601 date. */
  readonly createdAt: string
}

/** A program the person's machines start to give their agents more tools. */
export type LocalServerView = {
  readonly name: string
  readonly command: string
  readonly args: readonly string[]
}

/** A machine paired with the person (ADR 0012). */
/** What the computer a local Wica runs on opens to the Wicamarades of its person. */
export type ThisComputerView = {
  /** The account commands run under; `null` when the system does not name it. */
  readonly account: string | null
  /** Whether they run commands on it. */
  readonly shell: boolean
  readonly folders: readonly { readonly path: string; readonly write: boolean }[]
}

export type MachineView = {
  readonly id: string
  readonly name: string
  readonly suite: string
  readonly online: boolean
  /** An ISO 8601 date, or `null` before its first connection. */
  readonly lastSeenAt: string | null
  readonly description: {
    readonly os: string
    readonly arch: string
    readonly release: string
    readonly hostname: string
    readonly programs: readonly string[]
  } | null
  /** Whose agents may use it besides the person's: nobody, an organization's, or everyone. */
  readonly visibility: VisibilityView
  /** Whose it is: a machine shared with the person at the level that manages it is listed too. */
  readonly owner: { readonly id: string; readonly name: string | null }
  /** Whether the person may remove it for good, which stays with its owner. */
  readonly erase: boolean
}

/** Who a resource belongs to (ADR 0004). */
export type OwnerView =
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'instance' }

/** The widest circle that may use a resource besides its owner, as its accesses say (ADR 0082). */
export type VisibilityView =
  | { readonly level: 'private' }
  | { readonly level: 'organization'; readonly organizationId: string }
  | { readonly level: 'instance' }

/** The kinds of thing that can be shared (ADR 0082). */
export type SharedKindView =
  | 'agent'
  | 'channel'
  | 'machine'
  | 'connector'
  | 'skill'
  | 'model'
  | 'folder'
  | 'bank'

/** Whom a thing is shared with. */
export type SharedWithView =
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'everyone' }

/**
 * One access to a thing: whom it is shared with, how far, and who shared it since when. The same ones
 * have one access from each person who shared it with them, and what the widest one gives.
 */
export type AccessView = {
  readonly with: SharedWithView
  readonly level: 'see' | 'use' | 'manage'
  readonly by: string | null
  readonly since: string
  /** The link they came by, with which it ends. */
  readonly link?: string
  /** The bank that pays for what they ask there; `null` once it is gone. Absent, its owner pays. */
  readonly bank?: string | null
}

/**
 * One account on a Connector's server (ADR 0024), with its own credential. `status` is `sign-in`
 * when Wica holds no credential the server accepts for it.
 */
export type ConnectorAccountView = {
  readonly id: string
  /**
   * Names the account, unique among its Connector's accounts. Its tools are
   * `<name>_<label>__<tool>`, or `<name>__<tool>` when the label is the Connector's name.
   */
  readonly label: string
  readonly auth: 'none' | 'key' | 'oauth'
  readonly status: 'ready' | 'sign-in'
  /** ISO 8601 dates. */
  readonly createdAt: string
  readonly updatedAt: string
}

/**
 * A remote MCP server a person or an organization connected, whose tools agents use (ADR 0017),
 * with one account or more on it (ADR 0024).
 */
export type ConnectorView = {
  readonly id: string
  /** Unique among its owner's Connectors. */
  readonly name: string
  readonly url: string
  /** The catalog entry it was made from, or `null` for a server added by its address. */
  readonly catalogId: string | null
  /**
   * The identifier of the machine every request of the Connector goes through, or `null` when
   * Wica reaches its server directly.
   */
  readonly machine: string | null
  readonly owner: OwnerView
  readonly visibility: VisibilityView
  /** Oldest first. */
  readonly accounts: readonly ConnectorAccountView[]
  /** Whether the person may change it, its accounts, sign them in or remove them. */
  readonly manage: boolean
  /** Whether the person may remove it for good, which stays with its owner; said in a list. */
  readonly erase?: boolean
  /** ISO 8601 dates. */
  readonly createdAt: string
  readonly updatedAt: string
}

/**
 * How a person signs in to a known server: `oauth`, the MCP sign-in, which needs no setup; `key`,
 * a key or token made on the service and pasted; `registered-oauth`, an OAuth sign-in through a
 * client registered with the service beforehand, which the server's settings hold (ADR 0064).
 */
export type ConnectorSignInMethod = 'oauth' | 'key' | 'registered-oauth'

/** A known MCP server of Wica's catalog (ADR 0024), which connects with a sign-in and no address. */
export type CatalogEntryView = {
  readonly id: string
  readonly name: string
  readonly description: string
  /** The service's official remote server. */
  readonly url: string
  /**
   * The methods the server accepts and this Wica offers, the one to offer first. Never empty: a
   * service none of whose methods works on this Wica is not listed (ADR 0064).
   */
  readonly signIn: readonly ConnectorSignInMethod[]
  /** The service's mark: one SVG path on a 24 by 24 grid, and its colour as `#rrggbb`. */
  readonly logo: { readonly path: string; readonly color: string }
  /** The service's page about its server. */
  readonly documentation: string
}

/**
 * Several known services of one vendor that connect with one sign-in (ADR 0062). Each stays a
 * Connector of its own, and can still be connected alone. Listed only where every one of them can
 * be connected.
 */
export type CatalogSuiteView = {
  readonly id: string
  readonly name: string
  readonly description: string
  /** The suite's mark: one SVG path on a 24 by 24 grid, and its colour as `#rrggbb`. */
  readonly logo: { readonly path: string; readonly color: string }
  /** The vendor's page about its servers. */
  readonly documentation: string
  /** The ids of its services, which are entries of the catalog. */
  readonly services: readonly string[]
}

/**
 * A skill in the Agent Skills format (agentskills.io): agents see its name and description, and
 * load its instructions when their task matches it.
 */
export type SkillView = {
  readonly id: string
  readonly name: string
  readonly description: string
  /** The instructions, in Markdown. */
  readonly body: string
  readonly owner: OwnerView
  readonly visibility: VisibilityView
  /** The person who created it. */
  readonly createdBy: string | null
  /** Whether the person may change it. */
  readonly manage: boolean
  /** Whether the person may remove it for good, which stays with its owner; said in a list. */
  readonly erase?: boolean
  /** ISO 8601 dates. */
  readonly createdAt: string
  readonly updatedAt: string
}

/** An application that asks to act for the person, as the OAuth consent page shows it. */
/**
 * The one application Wica knows without registration: its own command line, in front of which the
 * person sits (ADR 0017, 0056). An application that registers itself never gets this identifier.
 */
export const COMMAND_LINE_CLIENT = 'wica-command-line'

export type OAuthRequestView = {
  readonly client: { readonly id: string; readonly name: string }
  readonly redirectUri: string
  readonly rights: readonly string[]
}

// ---------------------------------------------------------------------------------------------
// Bodies of the actions

/**
 * A new agent. Its instructions and tools come from Wica, so a body that holds `instructions` is
 * refused (ADR 0035); the person shapes the agent by talking to it.
 */
export type NewAgentBody = {
  readonly name: string
  readonly model?: string | null
  readonly organizationId?: string | null
  readonly toolMode?: ToolMode
  /** The Connectors the agent uses, by identifier; absent, it uses none. */
  readonly connectors?: readonly string[]
  /** The machines, skills and model accesses it uses; absent or `null`, every one (ADR 0040). */
  readonly machines?: readonly string[] | null
  readonly skills?: readonly string[] | null
  readonly models?: readonly string[] | null
  /**
   * What the agent is for and what it should know, in the words of whoever makes it. The agent
   * reads it once, as it is born, and keeps what it needs of it in its own notes.
   */
  readonly context?: string
  /** The folder of the person's list it goes in, by its name; absent, none. */
  readonly folder?: string
}

/** What can change on an agent; absent fields stay as they are. */
export type AgentPatchBody = {
  readonly name?: string
  readonly stopped?: boolean
  /**
   * The model the agent uses from its next model call (ADR 0065), with its thinking level,
   * `default` leaving the level to the provider, as when `reasoning` is absent.
   */
  readonly model?: string
  readonly reasoning?: ReasoningLevel | 'default'
}

/**
 * What an agent is given of each kind, as whole lists; absent ones stay as they are. A new list
 * reaches the agent at the person's next message, which rewrites its conversation (ADR 0033).
 */
export type AgentGrantsBody = {
  readonly connectors?: readonly string[]
  /** `null` gives every one its person may use (ADR 0040). */
  readonly machines?: readonly string[] | null
  readonly skills?: readonly string[] | null
  readonly models?: readonly string[] | null
}

/** What an agent may be given, one kind at a time. */
export type GrantKind = 'connector' | 'machine' | 'skill' | 'model'

/** One resource an agent may be given, as its person's picker shows it (ADR 0040). */
export type GrantableView = { readonly id: string; readonly name: string }

/** A skill the person may give; one that another person wrote comes with what they read first. */
export type GrantableSkillView = GrantableView & {
  readonly shared?: {
    /** Who wrote it. */
    readonly by: { readonly name: string; readonly username: string | null }
    readonly description: string
    readonly body: string
    /** Names this name, description and text, which giving it sends back (ADR 0082). */
    readonly version: string
  }
}

/**
 * What the agent's person may use of each kind, which they choose from for the agent.
 */
export type AgentResourcesView = {
  readonly connectors: readonly GrantableView[]
  readonly machines: readonly GrantableView[]
  readonly skills: readonly GrantableSkillView[]
  readonly models: readonly GrantableView[]
}

/**
 * What happens when something is used (ADR 0084): `no` refuses it, `ask` has the person agree each
 * time, and `yolo` lets it go ahead.
 */
export type PermissionChoice = 'no' | 'ask' | 'yolo'

/** Whose calls an answer is set for; a level below never widens one of the first two. */
export type PermissionLevelName = 'instance' | 'organization' | 'person' | 'agent' | 'program'

/** A level, with the id of the one it is when there are several. */
export type PermissionLevelAt =
  | { readonly level: 'instance' | 'person' }
  | { readonly level: 'organization' | 'agent' | 'program'; readonly id: string }

/** What an answer is about: a service or a machine by its id, an action by its name, or all. */
export type PermissionPlace = {
  readonly service?: string
  readonly machine?: string
  readonly action?: string
}

/** The answer that decides, where it was set and about what. */
export type PermissionSource = {
  /** `owner` for someone else, who owns the service or the machine it is about. */
  readonly level: PermissionLevelName | 'owner'
  /** The name of the organization. */
  readonly name?: string
  readonly on: PermissionPlace
}

/**
 * An answer and where it comes from. Without one set anywhere, `from` is `null` and the answer is
 * Wica's own, itself `null` where that depends on the call: what reads goes ahead, and what changes
 * something asks.
 */
export type PermissionHeld = {
  readonly answer: PermissionChoice | null
  readonly from: PermissionSource | null
}

export type PermissionView = {
  readonly on: PermissionPlace
  /** The name of the service or the machine; `null` when it names none, or one gone from sight. */
  readonly name: string | null
  /** The answer set at this level; `null` for as above. */
  readonly answer: PermissionChoice | null
  /** What holds when this level says nothing. */
  readonly above: PermissionHeld
  /** What holds now. */
  readonly holds: PermissionHeld
}

export type PermissionsView = {
  readonly permissions: readonly PermissionView[]
  /** The actions that ask whatever is answered, because they erase for ever. */
  readonly alwaysAsked: readonly string[]
  /** Whether the person was told what YOLO means, which Wica says once. */
  readonly warned: boolean
  /** How many answers of this level, each for less than everything, are stricter than YOLO. */
  readonly stricter: number
}

/**
 * Sets one answer; `above` leaves it to the level above. With `alone`, a YOLO for everything also
 * removes the stricter answers the level has for one service, one machine or one action.
 */
export type PermissionBody = PermissionPlace & {
  readonly answer: PermissionChoice | 'above'
  readonly alone?: boolean
}

/** A program connected to Wica that acts for the person. */
export type ProgramView = {
  /** How a permission names it: `client:<id>` when signed in, `key:<id>` with an API key. */
  readonly program: string
  readonly name: string
  readonly way: 'signed-in' | 'key'
  readonly rights: readonly string[]
}

/** What the person lets a program do without asking each time, when they connect it (ADR 0056). */
export const PROGRAM_TOOLS = ['send_to_conversation', 'set_agent_timer'] as const

/**
 * Takes a conversation out of the trash. `name` renames the agent as it comes back, which Wica
 * asks for when another agent of the person took its name meanwhile (ADR 0034).
 */
export type RestoreBody = { readonly name?: string }

/**
 * What the sheet of a call showed the person as they answered it (ADR 0074): its input, and who it
 * is for, an organization or, for `null`, the person.
 */
export type ShownCall = {
  readonly input: unknown
  readonly organizationId: string | null
}

export type SendBody = {
  readonly parts: readonly Part[]
  readonly reasoning?: ReasoningLevel
  /**
   * The model of this message and of the agent's next calls, `<provider>/<model>` among those
   * `models` lists; absent, the agent keeps the model it has.
   */
  readonly model?: string
  /**
   * The action's identifier, computed by the client from the message: Wica delivers a message
   * sent again under the same identifier once, and writes it on the item, in the `wake` metadata,
   * so the client recognizes its message when it comes back through the stream (ADR 0011).
   */
  readonly id?: string
  /**
   * The call that waits in the page as the person wrote this in place of its button (ADR 0074):
   * their sentence is about the sheet as it showed then, with what they had changed on it.
   */
  readonly answers?: {
    readonly callId: string
    readonly shown: ShownCall
    readonly changes?: Readonly<Record<string, unknown>>
  }
  /**
   * The step of the room's sheet this answers (ADR 0102): when someone else wrote it, what the
   * message asks for is asked by them too.
   */
  readonly step?: string
  /**
   * Who wrote it (ADR 0105): Wica refuses it with `Unauthenticated` when the session is another
   * person's, so that a message that waited for the network never leaves as someone else.
   */
  readonly as?: string
  /**
   * It was sent under `id` before, and Wica did not say it took it (ADR 0105): Wica first looks
   * for it in the whole thread, which may have begun anew since.
   */
  readonly again?: true
  /**
   * The last item its writer had before them as they wrote, in the conversation and in each seat
   * of a channel (ADR 0105): the message answers no request that came after. Absent, it answers
   * what waits as it arrives.
   */
  readonly seen?: readonly string[]
}

export type DecisionBody = {
  readonly callId: string
  readonly decision:
    | {
        readonly answer: 'allow'
        readonly joint?: true
        /**
         * What the person changed in the call as they agreed to it, such as the name of a new
         * agent (ADR 0074); refused for a field the call does not let them change.
         */
        readonly changes?: Readonly<Record<string, unknown>>
        /**
         * What the sheet showed, which the making of a new agent needs (ADR 0074): the answer is
         * refused with `Changed` when it is not so any more.
         */
        readonly shown?: ShownCall
      }
    | { readonly answer: 'deny'; readonly reason: string }
}

/** What a call would send, its secrets included; `null` when it no longer waits. */
export type WaitingCallView = { readonly call: { readonly input: unknown } | null }

/**
 * What the lasting answers to a call that waits for the person's permission set for them (ADR
 * 0096): what “Always allow” sets to YOLO and what “Always refuse” sets to No, on the same thing.
 * `null` for an answer that would not hold for the next call like it.
 */
export type LastingView = {
  readonly allow: PermissionPlace | null
  readonly refuse: PermissionPlace | null
  /**
   * The names of those, besides the owner of the Wicamarade, who asked for the call (ADR 0082); such
   * a call is allowed one time only, so `allow` is then `null`.
   */
  readonly askedBy: readonly string[]
  /** Whether the person was told what YOLO means, which Wica says once. */
  readonly warned: boolean
}

export type AnswerBody = { readonly callId: string; readonly answer: AskUserAnswer }

/** A timer: at a date, after a delay, or repeating. */
export type TimerBody = {
  readonly note: string
  readonly at?: string
  readonly inMinutes?: number
  readonly everyMinutes?: number
}

/**
 * Moves the next time of a timer from `from`, the `nextAt` that was read, to `at`, both ISO 8601
 * dates; the times after it keep their hours. In the same minute as the time after it, it becomes
 * one with it.
 */
export type PostponeTimerBody = { readonly from: string; readonly at: string }

/** A new conversation without agent. */
/** A new conversation without agent; with no title, it takes one from its first message. */
/** A message that holds the words of a search (ADR 0099). */
export type FoundMessageView = {
  readonly conversation: string
  readonly title: string
  /** The journal that holds it, which may be an earlier conversation of the same room. */
  readonly journal: string
  /** The item of the journal that holds it. */
  readonly message: string
  readonly at: string
  /** Who wrote it: a person, whoever answers in the conversation, or another agent. */
  readonly by: 'person' | 'answer' | 'agent'
  /** The person who is not the conversation's owner, or the other agent, by their id. */
  readonly sender: string | null
  /** What it says around the words, on one line. */
  readonly text: string
}
export type MessagesFoundView = {
  /** The newest first. */
  readonly messages: readonly FoundMessageView[]
  /** Whether some conversations were not read yet: the same search asked again goes on. */
  readonly more: boolean
}

/** A new conversation: its title, and the organization it spends for, when not the person. */
export type NewConversationBody = {
  readonly title?: string
  readonly organizationId?: string | null
}

/** What can change on a conversation. */
export type ConversationPatchBody = { readonly title?: string; readonly stopped?: boolean }

/** Where the card of a Wiconseil stands (ADR 0107); its words are in the channel. */
export type WiconseilView = {
  /** Who was asked to write the card, and from whose answers; `null` until someone was. */
  readonly asked: { readonly writer: string; readonly of: readonly string[] } | null
  readonly written: boolean
}

/** A new Wiconseil (ADR 0107): its question, and the agents it asks by id, in the order chosen. */
export type NewWiconseilBody = {
  /** Names this start, so that one sent twice counts once. */
  readonly action?: string
  readonly question: string
  readonly agents: readonly string[]
}

/** A new channel (ADR 0057): its name, and its agents by id. */
export type NewChannelBody = {
  readonly name: string
  readonly agents: readonly string[]
}

/** What changes in a channel; what is left out stays. */
export type ChannelPatchBody = {
  readonly name?: string
  readonly add?: readonly string[]
  readonly remove?: readonly string[]
}

/** How the person arranges a conversation in their list (ADR 0057); left out stays. */
export type ArrangementBody = {
  /** The folder by its name; empty takes it out of its folder. */
  readonly folder?: string
  readonly favorite?: boolean
  readonly hidden?: boolean
}

/**
 * An earlier message of the person, edited, or a reply made again: Wica rewrites the conversation
 * in place from that message (ADR 0033). `id` names the action, as in `SendBody`, so that the edit
 * sent again rewrites once.
 */
export type EditBody = {
  /**
   * The person's message the edit replaces. Without `parts`, it may also be an item of a reply,
   * which answers the person's last message before it.
   */
  readonly itemId: string
  /** The edited message; absent, the message stays as it was and its answer is made again. */
  readonly parts?: readonly Part[]
  readonly reasoning?: ReasoningLevel
  /** The model that answers, among those the person's access reaches, as in `SendBody`. */
  readonly model?: string
  readonly id?: string
}

/**
 * An API key for a provider of models, encrypted and never sent back. `env` holds the values some
 * providers need besides the key, such as `CLOUDFLARE_ACCOUNT_ID`.
 */
export type ModelKeyBody = {
  readonly key: string
  readonly env?: Readonly<Record<string, string>>
}

/** The person's answer to a sign-in's prompt: the text, or the `id` of the chosen option. */
export type ModelSignInAnswerBody = { readonly answer: string }

/**
 * A new Connector, from an entry of the catalog or from a server's address, the Streamable HTTP
 * endpoint. Its name and the label of its first account are lowercase letters, digits and
 * dashes, 32 at most. From the catalog, the name is the entry's id unless given; the label is the
 * name unless given. Without an owner it is the person's. Its owner alone, or the members of the
 * organization that owns it, has it until it is shared.
 */
export type NewConnectorBody = (
  | { readonly catalogId: string; readonly name?: string }
  | { readonly name: string; readonly url: string }
) & {
  readonly label?: string
  /**
   * A machine to reach the server through, by its identifier or its name, among the machines the
   * person may use. Wica keeps the machine it names now, by its identifier.
   */
  readonly machine?: string
  readonly owner?: OwnerView
}

/** A new account on a Connector, whose label prefixes its tools. */
export type NewConnectorAccountBody = { readonly label: string }

/** What can change on an account. */
export type ConnectorAccountPatchBody = { readonly label?: string }

/** What can change on a Connector. A new address drops the credentials Wica held for it. */
export type ConnectorPatchBody = {
  readonly name?: string
  readonly url?: string
  /** A machine to go through, as in `NewConnectorBody`, or `null` to reach the server directly. */
  readonly machine?: string | null
}

/**
 * A new skill. Its name is 1 to 64 lowercase letters, digits and single hyphens, unique among its
 * owner's skills; its description is 1 to 1024 characters. Without an owner it is the person's.
 * Its owner alone, or the members of the organization that owns it, has it until it is shared.
 */
export type NewSkillBody = {
  readonly name: string
  readonly description: string
  readonly body: string
  readonly owner?: OwnerView
}

/** What can change on a skill; absent fields stay as they are. */
export type SkillPatchBody = {
  readonly name?: string
  readonly description?: string
  readonly body?: string
}

/** A key the server accepts, sent as `authorization: Bearer <key>`; never sent back. */
export type ConnectorKeyBody = { readonly value: string }

/**
 * What a call of one of Wica's services waits for from the person (ADR 0056). Wica's interface
 * shows it and collects it itself; the agent or the program that called only learns the result.
 */
export type Wait =
  /** The person's agreement to this one call. */
  | {
      readonly for: 'agreement'
      /**
       * The two answers the person may give when a change of permission goes with the call, such as
       * giving the agent the service it connects: both, or the call alone.
       */
      readonly joint?: {
        readonly both: string
        readonly alone: string
        readonly bothIn?: InOthers
        readonly aloneIn?: InOthers
      }
      /**
       * “Always allow” would spare the person the next calls like it (`LastingView`); absent, an
       * answer above or below theirs would still ask.
       */
      readonly lasting?: true
    }
  /** A sign-in of the person at the service `name`, started from a button. */
  | {
      readonly for: 'sign-in'
      readonly connector: string
      readonly account: string
      readonly name: string
      /** The sign-in also signs in the other services of its suite that wait for it (ADR 0062). */
      readonly suite?: true
    }
  /** A sign-in of the person at a provider of models, for the access of `owner`. */
  | {
      readonly for: 'model-sign-in'
      readonly provider: string
      /** The name of the sign-in, such as a subscription's. */
      readonly name: string
      readonly owner: { readonly kind: 'person' | 'organization' | 'instance'; readonly id: string }
    }
  /** The values of fields that neither an agent nor a program sees. */
  | { readonly for: 'secret'; readonly fields: readonly SecretField[] }
  /** The person's answer to a change of permission, which only they make. */
  | ({ readonly for: 'proposal' } & ProposalView)

/** A change of permission an agent proposes to its person. */
export type ProposalView = {
  /** What would change and for whom, in plain words that Wica writes itself. */
  readonly says: string
  readonly saysIn?: InOthers
  /** Why the agent proposes it, in its own words. */
  readonly why?: string
  /** When the change ends by itself, as an ISO 8601 date; absent, it lasts until changed again. */
  readonly until?: string
  /** What the person fills in to accept, which the agent never sees. */
  readonly fields?: readonly SecretField[]
}

/** The two tools an agent reaches every service of Wica with: it finds one, then uses it. */
export const FIND_TOOLS = 'find_wica_tools'
export const USE_TOOL = 'use_wica_tool'

/** The tool a call reaches and what it sends it, through `use_wica_tool` or by its own name. */
export function calledTool(
  tool: string,
  input: unknown,
): { readonly tool: string; readonly input: unknown } {
  if (tool !== USE_TOOL || typeof input !== 'object' || input === null) return { tool, input }
  const { tool: named, input: sent } = input as { tool?: unknown; input?: unknown }
  return { tool: typeof named === 'string' ? named : '', input: sent ?? {} }
}

/** The type of the question a conversation holds while a call of a service waits. */
export const WAIT_QUESTION = 'wica_wait'

/** That question, as the conversation's journal holds it. */
export type WaitQuestion = {
  readonly type: typeof WAIT_QUESTION
  readonly service: string
  readonly wait: Wait
}

export type SecretField = {
  readonly name: string
  /** What the person reads beside the field. */
  readonly label: string
  readonly labelIn?: InOthers
  /** The person may leave it empty. */
  readonly optional?: true
  /** The answers it takes, when it is a choice: the person makes it, with none chosen ahead. */
  readonly options?: readonly {
    readonly value: string
    readonly label: string
    readonly labelIn?: InOthers
  }[]
}

const fieldIn = (language: Language, { labelIn, options, ...field }: SecretField): SecretField => ({
  ...field,
  label: inLanguage(language, field.label, labelIn),
  ...(options === undefined
    ? {}
    : {
        options: options.map(({ value, label, labelIn: others }) => ({
          value,
          label: inLanguage(language, label, others),
        })),
      }),
})

/**
 * What a call waits for, in the words of `language` alone (ADR 0098). A call waits until someone
 * reads it, in a language nobody knew when it began, so Wica keeps its words in each of them.
 */
export function waitIn(language: Language, wait: Wait): Wait {
  switch (wait.for) {
    case 'agreement': {
      if (wait.joint === undefined) return wait
      const { both, alone, bothIn, aloneIn } = wait.joint
      const joint = {
        both: inLanguage(language, both, bothIn),
        alone: inLanguage(language, alone, aloneIn),
      }
      return { ...wait, joint }
    }
    case 'secret':
      return { ...wait, fields: wait.fields.map((field) => fieldIn(language, field)) }
    case 'proposal': {
      const { saysIn, ...proposal } = wait
      return {
        ...proposal,
        says: inLanguage(language, wait.says, saysIn),
        ...(wait.fields === undefined
          ? {}
          : { fields: wait.fields.map((field) => fieldIn(language, field)) }),
      }
    }
    default:
      return wait
  }
}

/** A call of one of Wica's services that waits for the person. */
export type RequestView = {
  /**
   * Who calls: `agent:<conversation>`, `program:<person>:<program>`, or
   * `check:<conversation>:<check>` for the script of an agent's check.
   */
  readonly caller: string
  /** The name a program was connected under; absent for an agent, or for a program now gone. */
  readonly program?: string
  /** The check whose script calls, with its agent (ADR 0076). */
  readonly check?: { readonly conversation: string; readonly agent: string; readonly note: string }
  readonly callId: string
  /** The service it calls, and what it sends. */
  readonly service: string
  /** What it sends, without its secrets (`HIDDEN`): the person reads them by asking for the call. */
  readonly input: unknown
  /** The name of each thing the input gives by its identifier, when the person may see it. */
  readonly names: Readonly<Record<string, string>>
  /** The names of those, besides the owner of the agent, who asked it for the call (ADR 0082). */
  readonly askedBy?: readonly string[]
  readonly wait: Wait
  readonly at: string
}

/** The person's answer to a call that waits: their decision, or the secrets it asked for. */
export type RequestAnswerBody = {
  readonly caller: string
  readonly callId: string
} & (
  | {
      readonly decision:
        | {
            readonly answer: 'allow'
            readonly secrets?: Readonly<Record<string, string>>
            readonly joint?: true
          }
        | { readonly answer: 'deny'; readonly reason: string }
    }
  | { readonly secrets: Readonly<Record<string, string>> }
)

/**
 * What an answer brings back for the person alone, such as a new API key or a webhook address: it
 * is shown once, and the agent never receives it. Absent, nothing is to be shown.
 */
export type RequestAnswered = { readonly secret?: unknown }

/**
 * The answers to a question an MCP server asked while one of its tools ran (MCP elicitation),
 * one per key of the question's requests.
 */
export type ToolAnswerBody = {
  readonly callId: string
  readonly answer: Readonly<
    Record<
      string,
      | {
          readonly action: 'accept'
          readonly content?: Readonly<Record<string, string | number | boolean | string[]>>
        }
      | { readonly action: 'decline' }
      | { readonly action: 'cancel' }
    >
  >
}

/** Accepts a text of the association, in the version the person read. */
export type ConsentBody = { readonly version: string }

// ---------------------------------------------------------------------------------------------
// Reading

/**
 * A stream read from a position over HTTP: the changes after it, or the whole state when Wica
 * no longer holds them all. A client that can open a WebSocket follows the stream instead.
 */
export type StreamRead =
  | { readonly kind: 'changes'; readonly head: number; readonly changes: readonly Change[] }
  | { readonly kind: 'reload'; readonly head: number; readonly entries: readonly Entry[] }

/** The value of an entry of a conversation's stream: an item and its place in the journal. */
export type ConversationEntry = { readonly seq: number; readonly item: Item }

/** The value of an agent's entry, keyed `agent:<id>`, in its person's index stream. */
export type IndexAgent = Arranged & {
  readonly id: string
  readonly kind: 'agent'
  readonly name: string
  readonly model: string | null
  /** The thinking level that goes with `model` (ADR 0065); absent, the provider chooses. */
  readonly reasoning?: ReasoningLevel
  readonly organizationId: string | null
  readonly stopped: boolean
  readonly hasWebhook: boolean
  /** The journal to show, as `journalId` names it; absent from entries written before rewrites. */
  readonly journal?: string
  /**
   * The journals of the earlier conversations of the thread, oldest first, as `journalId` names
   * them (ADR 0057); absent from entries written before threads.
   */
  readonly earlier?: readonly string[]
  /** The branches a rewrite made in the thread (ADR 0061); absent from entries written before. */
  readonly branches?: readonly BranchRecord[]
  /** An ISO 8601 date. */
  readonly createdAt: string
  /**
   * When the agent went in the trash, an ISO 8601 date; `null` outside it. Absent from the
   * entries written before Wica had a trash.
   */
  readonly deletedAt?: string | null
  /** What its crab wears and what its room holds (ADR 0108); absent when nobody chose anything. */
  readonly look?: LookView
}

/** The key of the item metadata in which Wica records what it measured of a model call. */
export const MODEL_CALL_META = 'call'

/**
 * What Wica measured of one model call, on the item of the response that carries the call's
 * usage, under `MODEL_CALL_META`. The times count from Wica's last write before the call.
 */
export type ModelCallMeta = {
  /**
   * The model that answered, `<provider>/<model>`, a default one included; `null` when Wica did not
   * note which default model it was, as in the replies written before it did.
   */
  readonly model: string | null
  /** Milliseconds until the first text the model wrote; absent when it wrote none as it went. */
  readonly firstTextMs?: number
  /**
   * Milliseconds from the first to the last piece of reasoning the model sent as it went; absent
   * when it sent fewer than two.
   */
  readonly reasoningMs?: number
  /** Milliseconds until the response was written. */
  readonly durationMs: number
}

/** The key of the item metadata in which Wica records who stopped a reply (ADR 0060). */
export const STOPPED_BY_META = 'stoppedBy'

/**
 * Who stopped a reply, under `STOPPED_BY_META` on the item of the reply that carries `stopped`: the
 * person, another agent such as the one that started this one, or Wica, because the person has no
 * access any more (ADR 0081).
 */
export type Stopper =
  | { readonly kind: 'person' }
  | { readonly kind: 'agent'; readonly agentId: string }
  | { readonly kind: 'access' }

/** The key of the item metadata in which Wica records what it measured of a tool's run. */
export const TOOL_RUN_META = 'run'

/**
 * What Wica measured of one run of a tool, on the item of its result, under `TOOL_RUN_META`. A
 * result that came from elsewhere, such as an answer of the person, has none.
 */
export type ToolRunMeta = {
  /** Milliseconds from Wica's last write before the run until the result was written. */
  readonly durationMs: number
}

/**
 * What stands in place of each secret in what a call sent or received, in everything Wica sends to
 * be read (ADR 0013).
 */
export const HIDDEN = 'hidden by Wica'

/**
 * The key of the item metadata that marks the context Wica writes when the person rewrites a
 * conversation (ADR 0033): `opening` on the note that opens the new journal, which the interface
 * leaves out, and `ran` on the note that lists the tool calls that ran in the part cut.
 */
export const REWRITE_META = 'rewrite'

/** The key prefix of agents in an index stream. */
export const INDEX_AGENT_PREFIX = 'agent:'

/** The value of a conversation without agent's entry, keyed `conversation:<id>`, in the index. */
export type IndexConversation = Arranged & {
  readonly id: string
  readonly title: string
  readonly organizationId: string | null
  readonly model: string | null
  /** The thinking level that goes with `model` (ADR 0065); absent, the provider chooses. */
  readonly reasoning?: ReasoningLevel
  readonly stopped: boolean
  /** The journal to show, as `journalId` names it; absent from entries written before rewrites. */
  readonly journal?: string
  /**
   * The journals of the earlier conversations of the thread, oldest first, as `journalId` names
   * them (ADR 0057); absent from entries written before threads.
   */
  readonly earlier?: readonly string[]
  /** The branches a rewrite made in the thread (ADR 0061); absent from entries written before. */
  readonly branches?: readonly BranchRecord[]
  /** An ISO 8601 date. */
  readonly createdAt: string
  /**
   * When the conversation went in the trash, an ISO 8601 date; `null` outside it. Absent from the
   * entries written before Wica had a trash.
   */
  readonly deletedAt?: string | null
  /**
   * Set on the conversation in which Wica's house crab sets Wica up with the person, which setup
   * shows and no list of conversations does.
   */
  readonly house?: true
  /**
   * Set on a conversation in which the person makes a new agent (ADR 0074), which no list shows:
   * the agent it made, which ends it, or `null` until then.
   */
  readonly newcomer?: { readonly made: string | null }
}

/**
 * The key prefix of conversations without agent in an index stream. Giving one an agent replaces
 * its entry with the agent's.
 */
export const INDEX_CONVERSATION_PREFIX = 'conversation:'

/**
 * The value of a channel's entry, keyed `channel:<id>`, in its person's index stream (ADR 0057): a
 * conversation of the person and several agents, or of two agents, `between`.
 */
export type IndexChannel = Arranged & {
  readonly id: string
  readonly title: string
  /** Its agents, in the order they joined. */
  readonly members: readonly string[]
  /** A conversation between two agents, which the first of them began. */
  readonly between: boolean
  /**
   * The agents replied to each other as many times as Wica lets them without the person: they wait
   * until the person lets them go on, or writes there.
   */
  readonly held: boolean
  /** Set for a channel that is a Wiconseil (ADR 0107). */
  readonly wiconseil?: WiconseilView
  readonly organizationId: string | null
  readonly stopped: boolean
  /** The journal to show, as `journalId` names it. */
  readonly journal: string
  /** The journals of the earlier conversations of the thread, oldest first (ADR 0057). */
  readonly earlier?: readonly string[]
  /** The branches a rewrite made in the thread (ADR 0061). */
  readonly branches?: readonly BranchRecord[]
  /** An ISO 8601 date. */
  readonly createdAt: string
  /** When the channel went in the trash, an ISO 8601 date; `null` outside it. */
  readonly deletedAt: string | null
}

/** The key prefix of channels in an index stream. */
export const INDEX_CHANNEL_PREFIX = 'channel:'

/**
 * The value of a seat's entry, keyed `seat:<id>` with the identifier `seatId` builds, in its
 * person's index stream: the journal the agent keeps of a channel now, which a rewrite by the
 * person or a silence moves (ADR 0057, 0061). It is in no list: the person reads the channel. Absent
 * for a seat that did not change since Wica writes these entries: it is read as a seat whose first
 * journal is still its own, until it next changes.
 */
export type IndexSeat = {
  readonly id: string
  readonly journal: string
  /** The journals of its earlier conversations of the channel, oldest first. */
  readonly earlier?: readonly string[]
}

/** The key prefix of seats in an index stream. */
export const INDEX_SEAT_PREFIX = 'seat:'

/** The name under which a person marks as seen that somebody shares a room with them. */
export const givenMark = (roomId: string) => `share:${roomId}`
/** The room such a mark is about; `null` for the mark of a journal. */
export const roomGivenIn = (journal: string): string | null =>
  journal.startsWith('share:') ? journal.slice('share:'.length) : null

/**
 * What a person has seen of one journal (ADR 0075), by the place of its items in it, the first one
 * at 1. A mark only grows.
 */
export type SeenMark = {
  /** The journal, as `journalId` names it. */
  readonly journal: string
  /** Every item up to this place was seen. */
  readonly upTo: number
  /** The places seen beyond it, in order. */
  readonly alone: readonly number[]
}

/** The key prefix, in a person's index stream, of what they have seen of each journal. */
export const INDEX_SEEN_PREFIX = 'seen:'

/** How many marks one request takes, and how many places one mark holds beyond `upTo`. */
export const SEEN_MARKS_MAX = 200
export const SEEN_ALONE_MAX = 1000

/** Both marks of a journal in one: what either says was seen was seen. */
export function mergeSeen(a: SeenMark | null, b: SeenMark): SeenMark {
  const upTo = Math.max(a?.upTo ?? 0, b.upTo)
  const alone = [...new Set([...(a?.alone ?? []), ...b.alone])]
    .filter((place) => place > upTo)
    .toSorted((x, y) => x - y)
  return { journal: b.journal, upTo, alone }
}

/** Whether the mark says that the item at `place` was seen. */
export const isSeen = (mark: SeenMark | null, place: number): boolean =>
  mark !== null && (place <= mark.upTo || mark.alone.includes(place))

/**
 * The value of the entry of a timer that waits, keyed `timer:<conversationId>/<id>`, in its person's
 * index stream. It goes once the timer fired for the last time or was cancelled.
 */
export type IndexTimer = {
  readonly id: string
  /** The agent it wakes. */
  readonly agentId: string
  /** The conversation it wakes it in, which its service calls name: the agent's own, or its seat. */
  readonly conversationId: string
  /** The channel of that seat (ADR 0057). */
  readonly channelId?: string
  /** What it is for, without the secrets Wica knows. */
  readonly note: string
  /** An ISO 8601 date. */
  readonly nextAt: string
  /** How long after `nextAt` it fires again, and so on; `null` for once. */
  readonly everyMs: number | null
  /** When it would have fired next, had this one time not been moved; the times after count from it. */
  readonly movedFrom?: string
}

/**
 * The first time after `now` of a timer that repeats every `everyMs` and whose next time is `from`,
 * without `from` itself: the latest that one can move to. All are in milliseconds.
 */
export const regularAfter = (from: number, everyMs: number, now: number): number =>
  from + (Math.max(0, Math.floor((now - from) / everyMs)) + 1) * everyMs

/** The key prefix of timers in an index stream. */
export const INDEX_TIMER_PREFIX = 'timer:'

/**
 * A check of an agent (ADR 0076), under the key `check:<conversation>/<check>`. What it answered is
 * not here, because it changes at each run: the list of timers of the conversation gives it.
 */
export type IndexCheck = {
  readonly id: string
  /** The agent it wakes. */
  readonly agentId: string
  /** The conversation it wakes the agent in, which names it with `id`. */
  readonly conversationId: string
  /** The channel of that conversation, when the agent watches from its seat there. */
  readonly channelId?: string
  /** What it watches for, in the agent's words. */
  readonly note: string
  readonly everyMs: number
  /**
   * `watching`, `waiting` for the person's answer to one of its calls, or `stopped` after its
   * failures or a refusal, until its agent repairs it.
   */
  readonly state: 'watching' | 'waiting' | 'stopped'
}

export const INDEX_CHECK_PREFIX = 'check:'

/** What the voice can do in a conversation for the person who asks (ADR 0103). */
export type VoiceView = { readonly dictates: boolean; readonly reads: boolean }
export type DictatedView = { readonly text: string }

/** The sheet on the wall of a room of the person (ADR 0102), under `sheet:<conversation>`. */
export type IndexSheet = { readonly conversationId: string; readonly sheet: SheetView }

export const INDEX_SHEET_PREFIX = 'sheet:'

/**
 * The key of the item metadata that marks a message of a channel (ADR 0057), the person's or an
 * agent's, as Wica wrote it there for everyone in the channel.
 */
export const SAID_IN_CHANNEL_META = 'channel'

// ---------------------------------------------------------------------------------------------
// Paths

const segment = encodeURIComponent
const withQuery = (path: string, asked: Readonly<Record<string, string>>) => {
  const query = new URLSearchParams(asked).toString()
  return query === '' ? path : `${path}?${query}`
}

const modelAccessOf = (owner: ModelAccessOwner) =>
  owner.kind === 'person'
    ? '/models/access/person'
    : owner.kind === 'organization'
      ? `/models/access/organizations/${segment(owner.id)}`
      : '/models/access/instance'

/**
 * The pages of the interface Wica sends a browser to, outside its own routes, with the query each
 * one receives. The interface serves them, and Wica names them from here.
 */
export const interfacePages = {
  /** Where a browser lands after signing in. */
  home: '/',
  /** Receives `?error=<tag>` after a failure and `?next=` to go on. */
  signIn: '/sign-in',
  /** The approval of an OAuth client, which receives `?request=<id>`. */
  consent: '/oauth/consent',
  /** The approval of a machine's pairing, which receives `?code=<code>`. */
  pair: '/pair',
  /**
   * Where the browser comes back from an OAuth sign-in for a program that cannot receive the
   * answer itself, such as the command line over SSH: it shows `?code=` for the person to paste
   * into the program, or `?error=` when the person refused.
   */
  signInCode: '/sign-in/code',
  /** Where a link that lets in or confirms an address leads, with its token after `#`. */
  enter: '/enter',
  /**
   * Where the browser lands after a model provider's sign-in, which receives `?state=`, the
   * sign-in's state: the page asks Wica how the sign-in ended.
   */
  modelSignIn: '/sign-in/model',
  /** The Connectors, after a sign-in: `?connected=<id>`, or `?error=<tag>`. */
  connectors: '/settings/connectors',
  /** The notifications, after an address is confirmed: `?confirmed=<target>`, or `?error=<tag>`. */
  notifications: '/settings/notifications',
} as const

/**
 * The pages of `interfacePages` at the interface's public address, its origin and base path, such
 * as `https://wica.app/space` (ADR 0041); `''` for the root of Wica's own origin.
 */
export function interfacePagesAt(address: string): {
  readonly [Page in keyof typeof interfacePages]: string
} {
  const at = address.replace(/\/+$/u, '')
  const page = (path: string) => (at === '' ? path : path === '/' ? `${at}/` : `${at}${path}`)
  return Object.fromEntries(
    Object.entries(interfacePages).map(([name, path]) => [name, page(path)]),
  ) as { readonly [Page in keyof typeof interfacePages]: string }
}

/** The first segments of Wica's own routes, which its server answers and not the interface. */
export const serverFirstSegments = [
  'api',
  'auth',
  'oauth',
  '.well-known',
  'mcp',
  'machines',
  'agents',
  'health',
  'scim',
  'embed',
] as const

/**
 * The first segments of the addresses that lead to no room of the interface: Wica's own routes,
 * the interface's fixed pages, and its earlier addresses. The address of a room starts with the id
 * of the person or the organization that owns it (ADR 0041), so no organization takes one of these
 * as its id. The interface's router, Wica's server and their tests all read this list.
 */
export const fixedFirstSegments = [
  ...serverFirstSegments,
  'settings',
  'trash',
  'sign-in',
  'pair',
  'enter',
  'open',
  'copy',
  'contacts',
  'spending',
  'new',
  'new-wicamarade',
  'a',
  'c',
] as const

/** A note as a list or a write gives it (ADR 0058): its path, its root first, and its version. */
export type NoteHeadView = {
  readonly path: string
  readonly version: number
  readonly updated: string
  readonly links?: readonly string[]
}

/** A note with its text. */
export type NoteView = NoteHeadView & { readonly text: string }

/** A folder of notes: its notes, and the folders under it, each by its path. */
export type NotesView = {
  readonly notes?: readonly NoteHeadView[]
  readonly folders: readonly (string | { readonly folder: string; readonly what: string })[]
}

/**
 * The notes a person may have changed (ADR 0111), those of each of their agents, then those all of
 * them read, whose `agent` is `null`.
 */
export type GatheredNotesView = {
  readonly groups: readonly {
    readonly agent: { readonly id: string; readonly name: string } | null
    readonly notes: readonly NoteHeadView[]
  }[]
}

/** The passage `old` of a note, which starts at the character `at`, replaced in one version of it. */
export type EditNoteBody = {
  readonly at: number
  readonly old: string
  readonly new: string
  readonly version: number
  /** Whether it only puts back a passage just taken out. */
  readonly back?: boolean
}

/** A file kept with a conversation (ADR 0072). */
export type FileView = {
  readonly id: string
  readonly conversationId: string
  /** What brought it: a call of a tool, or the person. */
  readonly origin: 'call' | 'person'
  readonly name: string
  readonly mediaType: string
  /** In bytes, as it is kept; one a call returned is read without the secrets Wica knows. */
  readonly size: number
  readonly createdAt: string
}

/** What begins the address of a file in a journal, when Wica keeps the file apart (ADR 0072). */
const FILE_URI = 'wica-file:'

/** The address by which a journal names the kept file `id`. */
export const fileUri = (id: string): string => `${FILE_URI}${id}`

/** The kept file `uri` names; `null` for any other address, such as a file held in the journal. */
export const fileOfUri = (uri: string): string | null =>
  uri.startsWith(FILE_URI) ? uri.slice(FILE_URI.length) : null

/** What is on the shelf of a room (ADR 0073). */
export type ThingKind = 'text' | 'page' | 'file' | 'folder'

/** Who last wrote a text or changed a page: the person, or a Wicamarade by its identifier. */
export type ThingWriter =
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: 'agent'; readonly id: string }

/** A thing of a shelf without what it holds, as the shelf's stream gives it. */
export type ThingView = {
  readonly id: string
  /** The conversation whose shelf holds it. */
  readonly room: string
  readonly kind: ThingKind
  readonly name: string
  /** The folder it is in; `null` for one that lies on the shelf itself. */
  readonly folder: string | null
  /** What it was kept from: `call:<id>` for a page a call showed, `file:<id>` for a file. */
  readonly source: string | null
  /** The version of a text, one more at each change; 0 for anything else. */
  readonly version: number
  readonly by: ThingWriter
  /** The first words of a text. */
  readonly excerpt: string
  /** The kept file, for a thing that is one. */
  readonly file: { readonly id: string; readonly mediaType: string; readonly size: number } | null
  readonly createdAt: string
  /** When what it holds last changed. */
  readonly updatedAt: string
  /** When it was taken off the shelf; `null` while it is there. */
  readonly takenAt: string | null
}

/** A page kept on a shelf, with the last data its Wicamarade gave it. */
export type KeptPageView = { readonly html: string; readonly data?: Record<string, unknown> }

/** A thing with what it holds. */
export type ThingContentView = ThingView & {
  readonly text?: string
  readonly page?: KeptPageView
}

/** What saving a text gives back: the text as it now is, with what others wrote meanwhile. */
export type SavedTextView = ThingContentView & {
  readonly text: string
  /** Both changed the same words, so both versions of the paragraph stay. */
  readonly twice: boolean
}

export type TextVersionView = {
  readonly version: number
  readonly by: ThingWriter
  readonly at: string
}

export type ShelfView = { readonly things: readonly ThingView[] }

/** Whose keys, and which days: `from` and `to` are days such as `2026-12-29`, in the zone named. */
export type SpendingAsked = {
  readonly organization?: string
  readonly instance?: true
  readonly from?: string
  readonly to?: string
  readonly zone?: string
}

export const apiPaths = {
  /** Who a thing is shared with (ADR 0082). */
  access: (kind: SharedKindView, id: string) => `${API_PREFIX}/access/${kind}/${segment(id)}`,
  /** Its links (ADR 0087), or one of them. */
  accessLinks: (kind: SharedKindView, id: string, link?: string) =>
    `${API_PREFIX}/access/${kind}/${segment(id)}/links${link === undefined ? '' : `/${segment(link)}`}`,
  /** The shelf of a room (ADR 0073): list it, or put a text on it. */
  shelf: (room: string) => `${API_PREFIX}/conversations/${segment(room)}/shelf`,
  shelfFolders: (room: string) => `${API_PREFIX}/conversations/${segment(room)}/shelf/folders`,
  shelfPages: (room: string) => `${API_PREFIX}/conversations/${segment(room)}/shelf/pages`,
  shelfFiles: (room: string) => `${API_PREFIX}/conversations/${segment(room)}/shelf/files`,
  /** What the person has open on it. */
  shelfOpen: (room: string) => `${API_PREFIX}/conversations/${segment(room)}/shelf/open`,
  thing: (id: string) => `${API_PREFIX}/shelf/${segment(id)}`,
  thingText: (id: string) => `${API_PREFIX}/shelf/${segment(id)}/text`,
  thingVersions: (id: string) => `${API_PREFIX}/shelf/${segment(id)}/versions`,
  thingVersion: (id: string, version: number) =>
    `${API_PREFIX}/shelf/${segment(id)}/versions/${version}`,
  /** Takes it off the shelf, or puts it back. */
  thingOff: (id: string) => `${API_PREFIX}/shelf/${segment(id)}/off`,
  thingMessages: (id: string) => `${API_PREFIX}/shelf/${segment(id)}/messages`,
  /** The files of a conversation: list them, or send one, named by `?name=`, as the body. */
  files: (conversationId: string) => `${API_PREFIX}/conversations/${segment(conversationId)}/files`,
  /** The bytes of one file. */
  file: (fileId: string) => `${API_PREFIX}/files/${segment(fileId)}`,
  agents: () => `${API_PREFIX}/agents`,
  agent: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}`,
  /** What its crab wears and what its room holds (ADR 0108). */
  look: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/look`,
  lookCrab: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/look/crab`,
  lookRoom: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/look/room`,
  lookPicture: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/look/picture`,
  lookUndo: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/look/undo`,
  channels: () => `${API_PREFIX}/channels`,
  channel: (channelId: string) => `${API_PREFIX}/channels/${segment(channelId)}`,
  goOn: (channelId: string) => `${API_PREFIX}/channels/${segment(channelId)}/go-on`,
  wiconseils: () => `${API_PREFIX}/wiconseils`,
  wiconseilCard: (channelId: string) => `${API_PREFIX}/wiconseils/${segment(channelId)}/card`,
  /** What the person has seen of their conversations (ADR 0075). */
  seen: () => `${API_PREFIX}/seen`,
  sheet: (conversationId: string) => `${API_PREFIX}/conversations/${segment(conversationId)}/sheet`,
  sheetSteps: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/sheet/steps`,
  sheetStep: (conversationId: string, step: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/sheet/steps/${segment(step)}`,
  sheetOff: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/sheet/off`,
  /** The voice of a conversation, or of a question not begun yet that `organization` pays for. */
  voice: (conversationId: string | null, organizationId: string | null = null) =>
    conversationId === null
      ? withQuery(
          `${API_PREFIX}/voice`,
          organizationId === null ? {} : { organization: organizationId },
        )
      : `${API_PREFIX}/conversations/${segment(conversationId)}/voice`,
  dictation: (conversationId: string | null, organizationId: string | null = null) =>
    conversationId === null
      ? withQuery(
          `${API_PREFIX}/voice/dictation`,
          organizationId === null ? {} : { organization: organizationId },
        )
      : `${API_PREFIX}/conversations/${segment(conversationId)}/voice/dictation`,
  reading: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/voice/reading`,
  arrangement: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/arrangement`,
  /** The conversations without agent: start one, or search them by title. */
  conversations: () => `${API_PREFIX}/conversations`,
  /** The messages that hold some words, in every conversation of the person or in one. */
  foundMessages: (query: string, conversationId?: string) =>
    `${API_PREFIX}${conversationId === undefined ? '' : `/conversations/${segment(conversationId)}`}/found?query=${segment(query)}`,
  conversation: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}`,
  messages: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/messages`,
  /** Edits an earlier message, or makes a reply again: rewrites the conversation in place. */
  rewrite: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/rewrite`,
  /** The branch of the conversation the person sees and its agent continues (ADR 0061). */
  branch: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/branch`,
  /** Gives a conversation without agent an agent. */
  conversationAgent: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/agent`,
  /** A call that waits for the person's permission, whole. */
  waitingCall: (conversationId: string, callId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/calls/${segment(callId)}`,
  /** The rule that would allow calls like a waiting one without asking, when one would. */
  lastingPermission: (conversationId: string, callId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/calls/${segment(callId)}/lasting`,
  decisions: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/decisions`,
  answers: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/answers`,
  toolAnswers: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/tool-answers`,
  interrupt: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/interrupt`,
  resume: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/resume`,
  /** The page a call of a Connector brought (ADR 0059). */
  page: (conversationId: string, callId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/pages/${segment(callId)}`,
  /** What that page asks of its server. */
  pageRequests: (conversationId: string, callId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/pages/${segment(callId)}/requests`,
  /** What that page sends its Wicamarade. */
  pageMessages: (conversationId: string, callId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/pages/${segment(callId)}/messages`,
  /** The person's trash: what they deleted, which Wica erases after 30 days (ADR 0027). */
  trash: () => `${API_PREFIX}/trash`,
  /** A conversation of the trash: erasing it erases it at once. */
  trashed: (conversationId: string) => `${API_PREFIX}/trash/${segment(conversationId)}`,
  /** Takes a conversation out of the trash. */
  restore: (conversationId: string) => `${API_PREFIX}/trash/${segment(conversationId)}/restore`,
  timers: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/timers`,
  timer: (agentId: string, timerId: string) =>
    `${API_PREFIX}/agents/${segment(agentId)}/timers/${segment(timerId)}`,
  restoreTimer: (agentId: string, timerId: string) =>
    `${API_PREFIX}/agents/${segment(agentId)}/timers/${segment(timerId)}/restore`,
  notes: () => `${API_PREFIX}/notes`,
  note: () => `${API_PREFIX}/notes/note`,
  gatheredNotes: () => `${API_PREFIX}/notes/gathered`,
  webhook: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/webhook`,
  budget: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/budget`,
  wakeLimit: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/wake-limit`,
  notifications: () => `${API_PREFIX}/settings/notifications`,
  notificationKey: () => `${API_PREFIX}/settings/notifications/key`,
  notificationsWaiting: () => `${API_PREFIX}/settings/notifications/waiting`,
  notificationsTest: () => `${API_PREFIX}/settings/notifications/test`,
  notificationDevices: () => `${API_PREFIX}/settings/notifications/devices`,
  notificationChannels: () => `${API_PREFIX}/settings/notification-channels`,

  /** What an agent's person may give it of each kind (ADR 0040). */
  agentGrants: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/grants`,
  agentGrant: (agentId: string, kind: GrantKind, id: string) =>
    `${API_PREFIX}/agents/${segment(agentId)}/grants/${kind}/${segment(id)}`,
  agentResources: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/resources`,
  /** What may go ahead without asking, as set at one level (ADR 0084). */
  permissionsAt(at: PermissionLevelAt): string {
    switch (at.level) {
      case 'person':
        return `${API_PREFIX}/settings/permissions`
      case 'agent':
        return `${API_PREFIX}/agents/${segment(at.id)}/permissions`
      case 'program':
        return `${API_PREFIX}/settings/programs/${segment(at.id)}/permissions`
      case 'organization':
        return `${API_PREFIX}/admin/organizations/${segment(at.id)}/permissions`
      case 'instance':
        return `${API_PREFIX}/admin/instance/permissions`
    }
  },
  /** The secrets of the person, by default, or of an organization or the instance. */
  /** The models the person's access reaches, or the access of an organization they spend for. */
  models: (organizationId?: string, room?: string) => {
    const asked = [
      ...(organizationId === undefined ? [] : [`organization=${segment(organizationId)}`]),
      ...(room === undefined ? [] : [`room=${segment(room)}`]),
    ]
    return `${API_PREFIX}/models${asked.length === 0 ? '' : `?${asked.join('&')}`}`
  },
  /** The models the instance offers everyone, for its administrators. */
  everyonesModels: () => `${API_PREFIX}/models/everyone`,
  /** The providers of models at one level of access: the person's, by default. */
  modelAccess: (owner: ModelAccessOwner = { kind: 'person' }) =>
    `${API_PREFIX}${modelAccessOf(owner)}`,
  /** A provider's connection at one level: removing it disconnects the provider. */
  modelConnection: (provider: string, owner: ModelAccessOwner = { kind: 'person' }) =>
    `${API_PREFIX}${modelAccessOf(owner)}/${segment(provider)}`,
  modelKey: (provider: string, owner: ModelAccessOwner = { kind: 'person' }) =>
    `${API_PREFIX}${modelAccessOf(owner)}/${segment(provider)}/key`,
  /** Starts a provider's sign-in; the answer is a stream of server-sent `ModelSignInEvent`s. */
  modelSignIn: (provider: string, owner: ModelAccessOwner = { kind: 'person' }) =>
    `${API_PREFIX}${modelAccessOf(owner)}/${segment(provider)}/sign-in`,
  /** The model a level uses by default (ADR 0065): the person's, by default. */
  defaultModel: (owner: ModelAccessOwner = { kind: 'person' }) =>
    `${API_PREFIX}${modelAccessOf(owner)}/default`,
  /** The model servers of one level, where a manager adds one. */
  modelServers: (owner: ModelAccessOwner = { kind: 'person' }) =>
    `${API_PREFIX}${modelAccessOf(owner)}/servers`,
  modelServer: (serverId: string, owner: ModelAccessOwner = { kind: 'person' }) =>
    `${API_PREFIX}${modelAccessOf(owner)}/servers/${segment(serverId)}`,
  /** Where a provider sends the browser back after a sign-in that Wica started. */
  modelSignInCallback: () => `${API_PREFIX}/models/sign-ins/callback`,
  /** How the sign-in whose state is `state` ended, which the state alone proves. */
  modelSignInBack: (state: string) =>
    `${API_PREFIX}/models/sign-ins/back?state=${encodeURIComponent(state)}`,
  modelSignInAnswer: (signInId: string) =>
    `${API_PREFIX}/models/sign-ins/${segment(signInId)}/answer`,
  connectors: () => `${API_PREFIX}/connectors`,
  connector: (connectorId: string) => `${API_PREFIX}/connectors/${segment(connectorId)}`,
  /** The known servers a person connects with a sign-in and no address. */
  connectorCatalog: () => `${API_PREFIX}/connectors/catalog`,
  connectorAccounts: (connectorId: string) =>
    `${API_PREFIX}/connectors/${segment(connectorId)}/accounts`,
  connectorAccount: (connectorId: string, accountId: string) =>
    `${API_PREFIX}/connectors/${segment(connectorId)}/accounts/${segment(accountId)}`,
  /** The calls that wait for the person, and where they answer one (ADR 0056). */
  requests: () => `${API_PREFIX}/requests`,
  /** One call that waits for the person, whole for them alone when they ask to see it. */
  waitingRequest: (caller: string, callId: string) =>
    `${API_PREFIX}/requests/${segment(caller)}/${segment(callId)}`,
  /** Starts the OAuth sign-in of an account; the answer names where the person signs in. */
  connectorSignIn: (connectorId: string, accountId: string) =>
    `${API_PREFIX}/connectors/${segment(connectorId)}/accounts/${segment(accountId)}/sign-in`,
  connectorKey: (connectorId: string, accountId: string) =>
    `${API_PREFIX}/connectors/${segment(connectorId)}/accounts/${segment(accountId)}/key`,
  /** The credential Wica holds for an account, which removing signs it out. */
  connectorCredential: (connectorId: string, accountId: string) =>
    `${API_PREFIX}/connectors/${segment(connectorId)}/accounts/${segment(accountId)}/credential`,
  /** Where an authorization server sends the person back after a Connector's sign-in. */
  connectorCallback: () => `${API_PREFIX}/connectors/callback`,
  /** The person's account: their name, their roles, and its deletion. */
  me: () => `${API_PREFIX}/me`,
  myFiles: () => `${API_PREFIX}/me/files`,
  theme: () => `${API_PREFIX}/me/theme`,
  language: () => `${API_PREFIX}/me/language`,
  textSize: () => `${API_PREFIX}/me/text-size`,
  buttons: () => `${API_PREFIX}/me/buttons`,
  buttonsIn: (conversationId: string) =>
    `${API_PREFIX}/conversations/${segment(conversationId)}/buttons`,
  button: (id: string) => `${API_PREFIX}/me/buttons/${encodeURIComponent(id)}`,
  /** The person's answers to the association's texts. */
  myConsents: () => `${API_PREFIX}/me/consents`,
  /** Ends the setup of the person's first visit, finished or skipped. */
  setup: () => `${API_PREFIX}/me/setup`,
  /** Opens the conversation in which the house crab sets Wica up with the person. */
  setupConversation: () => `${API_PREFIX}/setup/conversation`,
  /** Opens the conversation in which the person makes a new agent. */
  newAgentConversation: () => `${API_PREFIX}/agents/new/conversation`,
  /** The username others find the person by. */
  username: () => `${API_PREFIX}/me/username`,
  /** Everything the account holds, as one JSON file. */
  myExport: () => `${API_PREFIX}/me/export`,
  /** Renames the person; only from a browser session. */
  person: () => '/auth/person',
  /** The person's API keys; only from a browser session. */
  apiKeys: () => '/auth/api-keys',
  apiKey: (keyId: string) => `/auth/api-keys/${segment(keyId)}`,
  /** The skills the person may use or manage. */
  skills: () => `${API_PREFIX}/skills`,
  skill: (skillId: string) => `${API_PREFIX}/skills/${segment(skillId)}`,
  /** The programs connected to Wica that act for the person. */
  programs: () => `${API_PREFIX}/settings/programs`,
  program: (program: string) => `${API_PREFIX}/settings/programs/${segment(program)}`,
  /** The association's texts the person has not accepted in their current version. */
  consents: () => `${API_PREFIX}/settings/consents`,
  consent: (consentId: string) => `${API_PREFIX}/settings/consents/${segment(consentId)}`,
  /** The administration of organizations, their members and the instance's admins (ADR 0020). */
  organizations: () => `${API_PREFIX}/admin/organizations`,
  organization: (organizationId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}`,
  member: (organizationId: string, personId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/members/${segment(personId)}`,
  /** Adds a member by the email address they sign in with. */
  members: (organizationId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/members`,
  /** The accounts an organization's admins may add. */
  candidates: (organizationId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/candidates`,
  /** The caller's own membership, which removing leaves the organization. */
  membership: (organizationId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/membership`,
  /** The usage limits of an organization and its members, and what they spent this month. */
  organizationLimits: (organizationId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/limits`,
  organizationCap: (organizationId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/cap`,
  memberCap: (organizationId: string, personId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/members/${segment(personId)}/cap`,
  /** What the keys of the person, of an organization or of this Wica spent. */
  spending: (asked: SpendingAsked) =>
    withQuery(`${API_PREFIX}/me/spending`, {
      ...(asked.organization === undefined ? {} : { organization: asked.organization }),
      ...(asked.instance ? { owner: 'instance' } : {}),
      ...(asked.from === undefined ? {} : { from: asked.from }),
      ...(asked.to === undefined ? {} : { to: asked.to }),
      ...(asked.zone === undefined ? {} : { zone: asked.zone }),
    }),
  /** The credit left behind a key, where its provider tells it. */
  keyCredit: (provider: string, asked: Pick<SpendingAsked, 'organization' | 'instance'>) =>
    withQuery(`${API_PREFIX}/me/spending/credit/${segment(provider)}`, {
      ...(asked.organization === undefined ? {} : { organization: asked.organization }),
      ...(asked.instance ? { owner: 'instance' } : {}),
    }),
  modelPrices: () => `${API_PREFIX}/me/spending/prices`,
  banks: () => `${API_PREFIX}/banks`,
  bank: (id: string) => `${API_PREFIX}/banks/${segment(id)}`,
  bankCredit: (id: string) => `${API_PREFIX}/banks/${segment(id)}/credit`,
  /** Someone who waits for credit on a bank. */
  creditAsk: (id: string, personId: string) =>
    `${API_PREFIX}/banks/${segment(id)}/asks/${segment(personId)}`,
  /** What pays for a Wicamarade or a question of the person. */
  payer: (roomId: string) => `${API_PREFIX}/banks/payers/${segment(roomId)}`,
  /** The usage limits of the instance and every account, and what they spent this month. */
  instanceLimits: () => `${API_PREFIX}/admin/instance/limits`,
  instanceCap: () => `${API_PREFIX}/admin/instance/cap`,
  personCap: (personId: string) => `${API_PREFIX}/admin/people/${segment(personId)}/cap`,
  instanceAdmins: () => `${API_PREFIX}/admin/instance/admins`,
  /** The accounts of the instance, for its admins. */
  accounts: () => `${API_PREFIX}/admin/accounts`,
  /** The access of a person, which an administrator gives back. */
  accountAccess: (personId: string) => `${API_PREFIX}/admin/accounts/${segment(personId)}/access`,
  /** Makes a link that lets the person of an account in. */
  accountLink: (personId: string) => `${API_PREFIX}/admin/accounts/${segment(personId)}/link`,
  instanceAdmin: (personId: string) => `${API_PREFIX}/admin/instance/admins/${segment(personId)}`,
  /** Makes the signed-in person an administrator with the setup token (ADR 0040). */
  instanceSetup: () => `${API_PREFIX}/admin/setup`,
  /** An account, which an administrator deletes (ADR 0027, 0040). */
  account: (personId: string) => `${API_PREFIX}/admin/accounts/${segment(personId)}`,
  /** Who may create an account, and the invited addresses (ADR 0036). */
  /** The settings of the instance (ADR 0080), or one of them. */
  instanceSettings: (...names: readonly string[]) =>
    [`${API_PREFIX}/admin/instance/settings`, ...names.map(segment)].join('/'),
  signUp: () => `${API_PREFIX}/admin/sign-up`,
  invitations: () => `${API_PREFIX}/admin/sign-up/invitations`,
  invitation: (email: string) => `${API_PREFIX}/admin/sign-up/invitations/${segment(email)}`,
  /** What a guest asks for, an account of their own (ADR 0097). */
  ownAccountRequest: () => `${API_PREFIX}/me/account-request`,
  /** The guests who ask for an account, and the answer to those of one address. */
  accountRequests: () => `${API_PREFIX}/admin/sign-up/requests`,
  accountRequest: (email: string, answer: 'accept' | 'refuse') =>
    `${API_PREFIX}/admin/sign-up/requests/${segment(email)}/${answer}`,
  /** Opens what a link leads to, for anyone who has it (ADR 0087). */
  openLink: () => '/auth/links',
  /** Reads what a link that gives a copy of a Wicamarade holds, for anyone who has it (ADR 0109). */
  copyOffer: () => '/auth/copies',
  /** The links by which the person gives a copy of one of their Wicamarades. */
  copyLinksOf: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/copies`,
  copyLinks: () => `${API_PREFIX}/copies`,
  copyLink: (id: string) => `${API_PREFIX}/copies/${segment(id)}`,
  /** Makes the person's own copy. */
  copyTaken: () => `${API_PREFIX}/copies/taken`,
  /** Someone, by their username. */
  someone: (username: string) => `${API_PREFIX}/people/${segment(username)}`,
  contacts: () => `${API_PREFIX}/contacts`,
  contact: (username: string, step?: 'accept' | 'refuse' | 'request') =>
    `${API_PREFIX}/contacts/${segment(username)}${step === undefined ? '' : `/${step}`}`,
  block: (username: string) => `${API_PREFIX}/blocks/${segment(username)}`,
  /** What the Wicamarades of a channel do in it now. */
  channelNow: (id: string) => `${API_PREFIX}/conversations/${segment(id)}/now`,
  /** Everyone and everything of others around the person. */
  around: () => `${API_PREFIX}/around`,
  /** The authentication module's answer: who the request acts as. */
  session: () => '/auth/session',
  /** The session of `personId` opened at `signedInAt`, for ending that one and no later one. */
  sessionOf: (personId: string, signedInAt: string) =>
    `/auth/session?person=${encodeURIComponent(personId)}&signedInAt=${encodeURIComponent(signedInAt)}`,
  /** How people come in to this server. */
  wayIn: () => '/auth/way',
  /** A step of the sign-in by Wica itself, such as `password/enter`. */
  wicaSignIn: (step: string) => `/auth/wica/${step}`,
  /** Where a browser starts the sign-in through the SSO. */
  ssoSignIn: () => '/auth/sso/start',
  /** The link that ties an account to the SSO: read, then followed. */
  ssoLink: (step?: 'read') => `/auth/sso/link${step ? '/read' : ''}`,
  /** What lets the person in. */
  myWaysIn: () => '/auth/ways',
  myPasskey: (passkeyId: string) => `/auth/ways/passkeys/${segment(passkeyId)}`,
  myPassword: () => '/auth/ways/password',
  otherAccess: () => '/auth/ways/others',
  oauthRequest: (requestId: string) => `/oauth/requests/${segment(requestId)}`,
  machines: () => '/machines',
  machine: (machineId: string) => `/machines/${segment(machineId)}`,
  /** Shares a machine with an organization of its person or with the instance, or with nobody. */
  approvePairing: () => '/machines/pairings/approve',
  /** The machines Wica reaches at their address. */
  machineEndpoints: () => '/machines/endpoints',
  machineEndpoint: (endpointId: string) => `/machines/endpoints/${segment(endpointId)}`,
  /** The programs the person's machines start. */
  /** The computer a local Wica runs on: its folders and its terminal. */
  thisComputer: (change: 'folders/open' | 'folders/close' | 'terminal/open' | 'terminal/close') =>
    `/machines/this-computer/${change}`,
  localServers: () => '/machines/local-servers',
  localServer: (name: string) => `/machines/local-servers/${segment(name)}`,
  stream: (stream: string) => `${API_PREFIX}/streams/${segment(stream)}`,
  socket: (stream: string) => `${API_PREFIX}/streams/${segment(stream)}/socket`,
}

// ---------------------------------------------------------------------------------------------
// The pages Wica did not write (ADR 0059)

/** The addresses a page reaches, by kind, each an origin. */
export type PageAddresses = {
  readonly connectDomains: readonly string[]
  readonly resourceDomains: readonly string[]
  readonly frameDomains: readonly string[]
  readonly baseUriDomains: readonly string[]
}

/** A page of a Connector, ready for the closed frame. */
export type PageView = {
  readonly html: string
  readonly csp: PageAddresses
  /** The addresses its server declared that it does not reach, and why. */
  readonly refused: readonly {
    readonly directive: string
    readonly address: string
    readonly reason: string
  }[]
  /** The Connector that brought it. */
  readonly by: string
  readonly prefersBorder?: boolean
}

/** Why the server of a page did not give or do what was asked; `message` is for a reader. */
export type PageFailure = {
  readonly _tag: string
  readonly message: string
  readonly code?: number
}

export type PageRead = { readonly page: PageView } | { readonly failure: PageFailure }

/** A request of a page, as the interface passes it on. */
export type PageRequestBody = {
  readonly request: { readonly method: string; readonly params?: Record<string, unknown> }
  /** The person agreed to it outside the page. */
  readonly agreed?: boolean
}

/**
 * What a request of a page came back as: the server's answer, why it did not reach it, the permissions'
 * refusal, or a call they leave to the person, who has not agreed yet.
 */
export type PageAnswer =
  | { readonly result: unknown }
  | { readonly failure: PageFailure }
  | { readonly refused: string }
  | { readonly ask: { readonly tool: string; readonly input: Record<string, unknown> } }

/** The tool by which an agent shows a page it wrote, and the one by which it gives it new data. */
export const SHOW_PAGE = 'show_page'
export const UPDATE_PAGE = 'update_page'

/**
 * The tool by which an agent in a channel chooses not to answer the message of another agent: what
 * it writes in that turn is posted nowhere (ADR 0057).
 */
export const STAY_SILENT = 'stay_silent'

/** The `display` of a call to `show_page`: the page the agent wrote, and the data it starts with. */
export type AgentPageDisplay = {
  readonly type: 'wica_page'
  readonly html: string
  readonly data?: Record<string, unknown>
}

/** The `display` of a call to `update_page`: new data for the page `page`, the call that showed it. */
export type AgentPageData = {
  readonly type: 'wica_page_data'
  readonly page: string
  readonly data: Record<string, unknown>
}

export const isAgentPageDisplay = (display: unknown): display is AgentPageDisplay =>
  typeof display === 'object' &&
  display !== null &&
  (display as { type?: unknown }).type === 'wica_page' &&
  typeof (display as { html?: unknown }).html === 'string'

export const isAgentPageData = (display: unknown): display is AgentPageData =>
  typeof display === 'object' &&
  display !== null &&
  (display as { type?: unknown }).type === 'wica_page_data' &&
  typeof (display as { page?: unknown }).page === 'string'
