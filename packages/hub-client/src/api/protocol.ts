// The JSON of the hub's public API (ADR 0008): the bodies of its actions, the records it answers
// with and its errors. The hub serves this contract and the client speaks it, so it lives in the
// published client and the hub imports it from here, as it does the sync protocol.

import type { Item, Part, ReasoningLevel, ToolMode } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { AskUserAnswer } from '@workers-intelligence-commons/question-tools'
import type { Change, Entry } from '../sync/protocol.ts'

export type { AskUserAnswer, Item, Part, PermissionRule, ReasoningLevel, ToolMode }

/** Where the API lives on the hub. */
export const API_PREFIX = '/api'

/**
 * Why the hub refused an action. Each one has its HTTP status:
 * - `InvalidRequest` (400): the body or a parameter does not have the expected shape;
 * - `Unauthenticated` (401): the request carries no valid credential;
 * - `Forbidden` (403): the credential does not reach this resource, or lacks the right;
 * - `UnknownAgent` (404): no such agent, or not one of the person's;
 * - `NotAnAgent` (409): the action needs an agent and the identifier names a loose thread;
 * - `AgentStopped` (409): the agent is stopped and takes no input;
 * - `InvalidTimer` and `InvalidLimit` (422): the hub refused the timer or the limit;
 * - `StorageUnavailable` (503): the hub could not reach its storage; trying later may succeed.
 */
export type ApiErrorTag =
  | 'InvalidRequest'
  | 'Unauthenticated'
  | 'Forbidden'
  | 'UnknownAgent'
  | 'NotAnAgent'
  | 'AgentStopped'
  | 'InvalidTimer'
  | 'InvalidLimit'
  | 'StorageUnavailable'

export const API_ERROR_STATUS: Record<ApiErrorTag, number> = {
  InvalidRequest: 400,
  Unauthenticated: 401,
  Forbidden: 403,
  UnknownAgent: 404,
  NotAnAgent: 409,
  AgentStopped: 409,
  InvalidTimer: 422,
  InvalidLimit: 422,
  StorageUnavailable: 503,
}

/** The body of every refusal. `reason` explains it to a person, never to code. */
export type ApiError = { readonly error: ApiErrorTag; readonly reason?: string }

/** The right an API credential needs; a person's sessions hold every right. */
export const AGENTS_RIGHT = 'agents'

// ---------------------------------------------------------------------------------------------
// Records

/** An agent or a loose thread, as the API shows it. */
export type AgentView = {
  readonly id: string
  readonly kind: 'agent' | 'sub-agent' | 'thread'
  readonly parentId: string | null
  readonly name: string
  readonly instructions: string
  readonly model: string | null
  readonly organizationId: string | null
  readonly toolMode: ToolMode
  readonly stopped: boolean
  readonly hasWebhook: boolean
  readonly promotedTo: string | null
  /** An ISO 8601 date. */
  readonly createdAt: string
}

export type TimerView = {
  readonly id: string
  readonly setBy: 'agent' | 'person'
  readonly note: string
  /** An ISO 8601 date. */
  readonly nextAt: string
  readonly everyMs: number | null
}

export type Urgency = 'low' | 'normal' | 'high'

/** Where notifications go, and which pass when. */
export type NotificationSettings = {
  readonly targets: readonly (
    | {
        readonly channel: 'web-push'
        readonly endpoint: string
        readonly keys: { readonly p256dh: string; readonly auth: string }
        readonly minimum: Urgency
      }
    | { readonly channel: 'email'; readonly address: string; readonly minimum: Urgency }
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
    readonly passes: Urgency
  } | null
}

/** The most an agent may spend per period: an amount, or a share of its person's cap. */
export type Cap =
  | { readonly kind: 'amount'; readonly amount: number }
  | { readonly kind: 'share'; readonly share: number }

// ---------------------------------------------------------------------------------------------
// Bodies of the actions

export type NewAgentBody = {
  readonly name: string
  readonly instructions?: string
  readonly model?: string | null
  readonly organizationId?: string | null
  readonly toolMode?: ToolMode
}

/** What can change on an agent; absent fields stay as they are. */
export type AgentPatchBody = { readonly name?: string; readonly stopped?: boolean }

export type SendBody = { readonly parts: readonly Part[]; readonly reasoning?: ReasoningLevel }

export type DecisionBody = {
  readonly callId: string
  readonly decision:
    | { readonly answer: 'allow' }
    | { readonly answer: 'deny'; readonly reason: string }
}

export type AnswerBody = { readonly callId: string; readonly answer: AskUserAnswer }

/** A timer: at a date, after a delay, or repeating. */
export type TimerBody = {
  readonly note: string
  readonly at?: string
  readonly inMinutes?: number
  readonly everyMinutes?: number
}

export type ThreadBody = { readonly title: string }

// ---------------------------------------------------------------------------------------------
// Reading

/**
 * A stream read from a position over HTTP: the changes after it, or the whole state when the hub
 * no longer holds them all. A client that can open a WebSocket follows the stream instead.
 */
export type StreamRead =
  | { readonly kind: 'changes'; readonly head: number; readonly changes: readonly Change[] }
  | { readonly kind: 'reload'; readonly head: number; readonly entries: readonly Entry[] }

/** The value of an entry of a conversation's stream: an item and its place in the journal. */
export type ConversationEntry = { readonly seq: number; readonly item: Item }

/** The value of an agent's entry, keyed `agent:<id>`, in its person's index stream. */
export type IndexAgent = {
  readonly id: string
  readonly kind: 'agent' | 'sub-agent'
  readonly parentId: string | null
  readonly name: string
  readonly model: string | null
  readonly organizationId: string | null
  readonly stopped: boolean
  readonly hasWebhook: boolean
  /** An ISO 8601 date. */
  readonly createdAt: string
}

/** The key prefix of agents in an index stream. */
export const INDEX_AGENT_PREFIX = 'agent:'

// ---------------------------------------------------------------------------------------------
// Paths

const segment = encodeURIComponent

export const apiPaths = {
  agents: () => `${API_PREFIX}/agents`,
  agent: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}`,
  children: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/children`,
  messages: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/messages`,
  decisions: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/decisions`,
  answers: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/answers`,
  interrupt: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/interrupt`,
  resume: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/resume`,
  timers: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/timers`,
  timer: (agentId: string, timerId: string) =>
    `${API_PREFIX}/agents/${segment(agentId)}/timers/${segment(timerId)}`,
  memory: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/memory`,
  webhook: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/webhook`,
  budget: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/budget`,
  wakeLimit: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/wake-limit`,
  threads: () => `${API_PREFIX}/threads`,
  promote: (threadId: string) => `${API_PREFIX}/threads/${segment(threadId)}/promote`,
  notifications: () => `${API_PREFIX}/settings/notifications`,
  permissions: () => `${API_PREFIX}/settings/permissions`,
  /** The authentication module's answer: who the request acts as. */
  session: () => '/auth/session',
  stream: (stream: string) => `${API_PREFIX}/streams/${segment(stream)}`,
  socket: (stream: string) => `${API_PREFIX}/streams/${segment(stream)}/socket`,
}
