// The JSON of Wica's public API (ADR 0008): the bodies of its actions, the records it answers
// with and its errors. Wica serves this contract and the client speaks it, so it lives in the
// published client and Wica imports it from here, as it does the sync protocol.

import type { Item, Part, ReasoningLevel, ToolMode } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { AskUserAnswer } from '@workers-intelligence-commons/question-tools'
import type { Change, Entry } from '../sync/protocol.ts'

export type { AskUserAnswer, Item, Part, PermissionRule, ReasoningLevel, ToolMode }

/** Where the API lives on Wica. */
export const API_PREFIX = '/api'

/**
 * Why Wica refused an action. Each one has its HTTP status:
 * - `InvalidRequest` (400): the body or a parameter does not have the expected shape;
 * - `Unauthenticated` (401): the request carries no valid credential;
 * - `Forbidden` (403): the credential does not reach this resource, or lacks the right;
 * - `UnknownAgent` (404): no such agent, or not one of the person's;
 * - `NotAnAgent` (409): the action needs an agent and the identifier names a loose thread;
 * - `AgentStopped` (409): the agent is stopped and takes no input;
 * - `InvalidTimer` and `InvalidLimit` (422): Wica refused the timer or the limit;
 * - `NotOffered` (404): this server does not run the feature, such as secrets on a server without a
 *   master key, or the contributor setting outside the official instance;
 * - `OutdatedVersion` (409): the person answered a text that changed since they read it;
 * - `UnknownOrganization` (404) and `OrganizationExists` (409): an administration route named an
 *   organization that does not exist, or created one whose id is taken;
 * - `LastOwner` (409): the change would leave an organization without an owner;
 * - `DailyLimitReached` (429): a guest sent its messages of the day;
 * - `UnknownConnector` (404): no such Connector, or not one the person may see;
 * - `NameTaken` (409): the owner already has a Connector or a skill of this name;
 * - `UnknownSkill` (404): no such skill, or not one the person may see;
 * - `UnknownConfirmation` (404): no notification target of the person waits for this link;
 * - `SignInFailed` (502): the Connector's authorization server refused the sign-in, or answered
 *   what Wica cannot follow;
 * - `StorageUnavailable` (503): Wica could not reach its storage; trying later may succeed.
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
  | 'NotAMember'
  | 'AlreadyPromoted'
  | 'NotOffered'
  | 'OutdatedVersion'
  | 'UnknownOrganization'
  | 'OrganizationExists'
  | 'LastOwner'
  | 'DailyLimitReached'
  | 'UnknownConnector'
  | 'NameTaken'
  | 'UnknownSkill'
  | 'UnknownConfirmation'
  | 'UnknownMachine'
  | 'UnknownPairing'
  | 'PairingClosed'
  | 'SignInFailed'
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
  NotAMember: 403,
  AlreadyPromoted: 409,
  NotOffered: 404,
  OutdatedVersion: 409,
  UnknownOrganization: 404,
  OrganizationExists: 409,
  LastOwner: 409,
  DailyLimitReached: 429,
  UnknownConnector: 404,
  NameTaken: 409,
  UnknownSkill: 404,
  UnknownConfirmation: 404,
  UnknownMachine: 404,
  UnknownPairing: 404,
  PairingClosed: 410,
  SignInFailed: 502,
  StorageUnavailable: 503,
}

/** The body of every refusal. `reason` explains it to a person, never to code. */
export type ApiError = { readonly error: ApiErrorTag; readonly reason?: string }

/**
 * The header of the fingerprint of a guest's browser, which a page computes once the guest agreed
 * to it: a guest's messages count under its browser as well as its key, so new guest keys give no
 * more messages.
 */
export const GUEST_FINGERPRINT_HEADER = 'x-wica-fingerprint'

/** The header of a guest's key: its identifier, a dot, its secret. */
export const GUEST_HEADER = 'x-wica-guest'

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
    readonly passes: Urgency
  } | null
}

/** The most an agent may spend per period: an amount, or a share of its person's cap. */
export type Cap =
  | { readonly kind: 'amount'; readonly amount: number }
  | { readonly kind: 'share'; readonly share: number }

/**
 * Whose secrets a call reaches: the person's own, an organization's, which its admins write, or
 * the instance's, which its admins write.
 */
export type SecretOwner =
  | { readonly kind: 'person' }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'instance' }

/** A secret, as anyone may see it: everything but its value (ADR 0013). */
export type SecretView = {
  readonly name: string
  readonly kind: 'key' | 'oauth'
  /** ISO 8601 dates. */
  readonly createdAt: string
  readonly updatedAt: string
}

/** A text the person accepts, at the version they read. */
export type ConsentTextView = {
  readonly id: string
  readonly version: string
  readonly title: string
  readonly body: string
}

/** The contributor setting (ADR 0015): shown only on the official instance. */
export type ContributorView =
  | { readonly shown: false }
  | { readonly shown: true; readonly on: boolean; readonly text: ConsentTextView }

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

/** A member of an organization and their role. */
export type MemberView = { readonly personId: string; readonly role: RoleName }

export type NewOrganizationBody = {
  readonly id: string
  readonly name: string
  /** The person who becomes its owner; absent, the admin who creates it. */
  readonly owner?: string
}

/** A conversation given to the commons, under a version of the contributor text (ADR 0015). */
export type ContributionView = {
  readonly conversationId: string
  readonly version: string
  /** An ISO 8601 date. */
  readonly contributedAt: string
}

/**
 * The person's account as they see it: who they are, whether they administer the instance, and
 * their role in each organization they belong to (ADR 0020).
 */
export type AccountView = {
  readonly id: string
  readonly name: string
  /** Whether the person administers the instance. */
  readonly administrator: boolean
  readonly organizations: readonly {
    readonly id: string
    readonly name: string
    readonly role: RoleName
  }[]
}

/** The version of a text the person accepted and did not withdraw, and when (ADR 0015). */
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
}

/** A new API key: its name, and its rights, every right of the person when absent. */
export type NewApiKeyBody = { readonly name: string; readonly rights?: readonly string[] }

/** An account of the instance, as its admins see it. */
export type AdminAccountView = {
  readonly id: string
  readonly name: string
  /** ISO 8601 dates; `deactivatedAt` is set when the directory removed the person. */
  readonly createdAt: string
  readonly deactivatedAt: string | null
  readonly administrator: boolean
  /** The sign-in methods of the account's identities. */
  readonly signIn: readonly string[]
  /** Whether an admin may set its password, on an instance that sends no email. */
  readonly passwordReset: boolean
}

/** A way to sign in that Wica's operator turned on (ADR 0016). */
export type SignInMethodView = {
  readonly id: string
  readonly label: string
  /**
   * `redirect`: the browser goes to the method's start address; `password`: a username and a
   * password; `accounts`: Wica's own accounts, with an email and a password.
   */
  readonly flow: 'redirect' | 'password' | 'accounts'
  /**
   * Whether the method sends links by email: a link to sign in without a password, the
   * confirmation of a new account's address, and a link to choose a new password.
   */
  readonly emailLinks: boolean
}

/** How people sign in: one person without sign-in (ADR 0003), or the methods turned on. */
export type SignInMethods = {
  readonly mode: 'single-person' | 'sign-in'
  readonly methods: readonly SignInMethodView[]
}

/** A machine paired with the person (ADR 0012). */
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
}

/** Who a resource belongs to (ADR 0004). */
export type OwnerView =
  | { readonly kind: 'person'; readonly id: string }
  | { readonly kind: 'organization'; readonly id: string }
  | { readonly kind: 'instance' }

/** Who may use a resource besides its owner. */
export type VisibilityView =
  | { readonly level: 'private' }
  | { readonly level: 'organization'; readonly organizationId: string }
  | { readonly level: 'instance' }

/**
 * A remote MCP server a person or an organization connected, whose tools agents use (ADR 0017).
 * `status` is `sign-in` when Wica holds no credential the server accepts.
 */
export type ConnectorView = {
  readonly id: string
  /** Prefixes its tools: `<name>__<tool>`. */
  readonly name: string
  readonly url: string
  readonly owner: OwnerView
  readonly visibility: VisibilityView
  readonly auth: 'none' | 'key' | 'oauth'
  readonly status: 'ready' | 'sign-in'
  /** Whether the person may change it, sign it in or remove it. */
  readonly manage: boolean
  /** ISO 8601 dates. */
  readonly createdAt: string
  readonly updatedAt: string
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
  readonly createdBy: string
  /** Whether the person may change it or remove it. */
  readonly manage: boolean
  /** ISO 8601 dates. */
  readonly createdAt: string
  readonly updatedAt: string
}

/** An application that asks to act for the person, as the OAuth consent page shows it. */
export type OAuthRequestView = {
  readonly client: { readonly id: string; readonly name: string }
  readonly redirectUri: string
  readonly rights: readonly string[]
}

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

export type SendBody = {
  readonly parts: readonly Part[]
  readonly reasoning?: ReasoningLevel
  /**
   * The action's identifier, computed by the client from the message: Wica delivers a message
   * sent again under the same identifier once, and writes it on the item, in the `wake` metadata,
   * so the client recognizes its message when it comes back through the stream (ADR 0011).
   */
  readonly id?: string
}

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

/** A secret's value, which Wica encrypts and never sends back. */
export type SecretBody = { readonly value: string }

/**
 * A new Connector. Its name is lowercase letters, digits and dashes, 32 at most; its address is
 * the server's Streamable HTTP endpoint. Without an owner it is the person's, and without a
 * visibility it is private, or visible to its organization when an organization owns it.
 */
export type NewConnectorBody = {
  readonly name: string
  readonly url: string
  readonly owner?: OwnerView
  readonly visibility?: VisibilityView
}

/** What can change on a Connector. A new address drops the credential Wica held for it. */
export type ConnectorPatchBody = {
  readonly name?: string
  readonly url?: string
  readonly visibility?: VisibilityView
}

/**
 * A new skill. Its name is 1 to 64 lowercase letters, digits and single hyphens, unique among its
 * owner's skills; its description is 1 to 1024 characters. Without an owner it is the person's,
 * and without a visibility it is private, or visible to its organization when an organization
 * owns it.
 */
export type NewSkillBody = {
  readonly name: string
  readonly description: string
  readonly body: string
  readonly owner?: OwnerView
  readonly visibility?: VisibilityView
}

/** What can change on a skill; absent fields stay as they are. */
export type SkillPatchBody = {
  readonly name?: string
  readonly description?: string
  readonly body?: string
  readonly visibility?: VisibilityView
}

/** A key the server accepts, sent as `authorization: Bearer <key>`; never sent back. */
export type ConnectorKeyBody = { readonly value: string }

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

/** Turns contributing on, with the version of the text the person read, or off. */
export type ContributorBody =
  | { readonly on: true; readonly version: string }
  | { readonly on: false }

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

const secretsOf = (owner: SecretOwner) =>
  owner.kind === 'person'
    ? '/settings/secrets'
    : owner.kind === 'organization'
      ? `/organizations/${segment(owner.id)}/secrets`
      : '/instance/secrets'

export const apiPaths = {
  agents: () => `${API_PREFIX}/agents`,
  agent: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}`,
  children: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/children`,
  messages: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/messages`,
  decisions: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/decisions`,
  answers: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/answers`,
  toolAnswers: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/tool-answers`,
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
  notificationChannels: () => `${API_PREFIX}/settings/notification-channels`,
  permissions: () => `${API_PREFIX}/settings/permissions`,
  /** The secrets of the person, by default, or of an organization or the instance. */
  secrets: (owner: SecretOwner = { kind: 'person' }) => `${API_PREFIX}${secretsOf(owner)}`,
  secret: (name: string, owner: SecretOwner = { kind: 'person' }) =>
    `${API_PREFIX}${secretsOf(owner)}/${segment(name)}`,
  connectors: () => `${API_PREFIX}/connectors`,
  connector: (connectorId: string) => `${API_PREFIX}/connectors/${segment(connectorId)}`,
  /** Starts the OAuth sign-in of a Connector; the answer names where the person signs in. */
  connectorSignIn: (connectorId: string) =>
    `${API_PREFIX}/connectors/${segment(connectorId)}/sign-in`,
  connectorKey: (connectorId: string) => `${API_PREFIX}/connectors/${segment(connectorId)}/key`,
  /** The credential Wica holds for a Connector, which removing signs it out. */
  connectorCredential: (connectorId: string) =>
    `${API_PREFIX}/connectors/${segment(connectorId)}/credential`,
  /** Where an authorization server sends the person back after a Connector's sign-in. */
  connectorCallback: () => `${API_PREFIX}/connectors/callback`,
  /** The person's account: their name, their roles, and its deletion. */
  me: () => `${API_PREFIX}/me`,
  /** The person's answers to the association's texts. */
  myConsents: () => `${API_PREFIX}/me/consents`,
  /** The conversations the person gave to the commons. */
  myContributions: () => `${API_PREFIX}/me/contributions`,
  /** Takes over the loose threads of the guest key sent with the person's credential. */
  guestThreads: () => `${API_PREFIX}/me/guest-threads`,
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
  contributor: () => `${API_PREFIX}/settings/contributor`,
  /** The association's texts the person has not accepted in their current version. */
  consents: () => `${API_PREFIX}/settings/consents`,
  consent: (consentId: string) => `${API_PREFIX}/settings/consents/${segment(consentId)}`,
  contribution: (agentId: string) => `${API_PREFIX}/agents/${segment(agentId)}/contribution`,
  /** The administration of organizations, their members and the instance's admins (ADR 0020). */
  organizations: () => `${API_PREFIX}/admin/organizations`,
  organization: (organizationId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}`,
  member: (organizationId: string, personId: string) =>
    `${API_PREFIX}/admin/organizations/${segment(organizationId)}/members/${segment(personId)}`,
  instanceAdmins: () => `${API_PREFIX}/admin/instance/admins`,
  /** The accounts of the instance, for its admins. */
  accounts: () => `${API_PREFIX}/admin/accounts`,
  /** Sets the password of an account, on an instance that sends no email. */
  accountPassword: (personId: string) =>
    `${API_PREFIX}/admin/accounts/${segment(personId)}/password`,
  instanceAdmin: (personId: string) => `${API_PREFIX}/admin/instance/admins/${segment(personId)}`,
  /** The authentication module's answer: who the request acts as. */
  session: () => '/auth/session',
  signInMethods: () => '/auth/methods',
  signInMethod: (methodId: string, path: string) => `/auth/methods/${segment(methodId)}/${path}`,
  oauthRequest: (requestId: string) => `/oauth/requests/${segment(requestId)}`,
  machines: () => '/machines',
  machine: (machineId: string) => `/machines/${segment(machineId)}`,
  /** Shares a machine with an organization of its person or with the instance, or with nobody. */
  machineVisibility: (machineId: string) => `/machines/${segment(machineId)}/visibility`,
  approvePairing: () => '/machines/pairings/approve',
  stream: (stream: string) => `${API_PREFIX}/streams/${segment(stream)}`,
  socket: (stream: string) => `${API_PREFIX}/streams/${segment(stream)}/socket`,
}
