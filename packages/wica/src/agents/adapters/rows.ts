// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values.

import {
  INDEX_AGENT_PREFIX,
  INDEX_CONVERSATION_PREFIX,
} from '@workers-intelligence-commons/wica-client/api'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { ToolRun } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { Grants } from '../../authz/port.ts'
import type { ChangeInput, Json } from '../../sync/port.ts'
import {
  currentJournal,
  journalsOf,
  type Conversation,
  type ConversationChange,
  type HeldNotification,
  type LineageQuestion,
  type NotificationSettings,
  type QueuedWake,
  type Stopper,
  type Timer,
  type Urgency,
  type Wake,
} from '../port.ts'

export type ConversationRow = {
  id: string
  owner: string
  organizationId: string | null
  agent: string | null
  parentId: string | null
  title: string
  instructions: string
  model: string | null
  toolMode: string
  stopped: boolean
  webhookToken: string | null
  rewrites: number
  /** JSON lists of identifiers, or `null` (ADR 0040). */
  connectors: string | null
  machines: string | null
  skills: string | null
  models: string | null
  /** The grants that end by themselves, as JSON text, or `null` for none (ADR 0056). */
  temporaryGrants: string | null
  /** The agent's own rules as JSON text, or `null` for none. */
  rules: string | null
  toolsChanged: boolean
  createdAt: Date
  deletedAt: Date | null
}

const listOf = (column: string | null): readonly string[] | null =>
  column === null ? null : (JSON.parse(column) as string[])

export const toConversation = ({
  connectors,
  machines,
  skills,
  models,
  temporaryGrants,
  rules,
  ...row
}: ConversationRow): Conversation => ({
  ...row,
  agent: row.agent as Conversation['agent'],
  toolMode: row.toolMode as Conversation['toolMode'],
  grants: {
    connector: listOf(connectors),
    machine: listOf(machines),
    skill: listOf(skills),
    model: listOf(models),
    ...(temporaryGrants === null
      ? {}
      : { temporary: JSON.parse(temporaryGrants) as Grants['temporary'] & object }),
  },
  rules: rules === null ? [] : (JSON.parse(rules) as PermissionRule[]),
})

/** The column a list of identifiers is kept in. */
const listColumn = (list: readonly string[] | null) => (list === null ? null : JSON.stringify(list))

/** The columns of a conversation's grants and rules. */
const grantColumns = (grants: Grants) => ({
  connectors: listColumn(grants.connector),
  machines: listColumn(grants.machine),
  skills: listColumn(grants.skill),
  models: listColumn(grants.model),
  temporaryGrants: grants.temporary?.length ? JSON.stringify(grants.temporary) : null,
})
const rulesColumn = (rules: readonly PermissionRule[]) =>
  rules.length === 0 ? null : JSON.stringify(rules)

/** The columns of a conversation's row that hold the conversation itself. */
export const conversationColumns = ({
  grants,
  rules,
  ...conversation
}: Conversation): ConversationRow => ({
  ...conversation,
  ...grantColumns(grants),
  rules: rulesColumn(rules),
})

/**
 * The journal heads erasing conversations removes: those of the identifiers asked for, and of
 * every journal the conversations found may hold (ADR 0033).
 */
export const journalHeads = (ids: readonly string[], erased: readonly Conversation[]): string[] => [
  ...new Set([...ids, ...erased.flatMap(journalsOf)]),
]

/** The text a stop request keeps of who asked; the person, who asks most often, is `null`. */
export const stopByColumn = (by: Stopper): string | null =>
  by.kind === 'person' ? null : JSON.stringify(by)

/** Who asked for a stop, from the columns of a request that exists. */
export const stopperOf = (stopBy: string | null): Stopper =>
  stopBy === null ? { kind: 'person' } : (JSON.parse(stopBy) as Stopper)

/** The columns a new conversation's row starts with, beyond the conversation itself. */
export const newConversationRow = (conversation: Conversation) => ({
  ...conversationColumns(conversation),
  memory: '',
  queueSeq: 0,
  claimHolder: null,
  claimUntil: null,
  stopRequested: false,
  stopBy: null,
})

/** The columns `change` sets; absent fields stay as they are. */
export const changedColumns = ({
  grants,
  rules,
  ...change
}: ConversationChange): Partial<ConversationRow> =>
  Object.fromEntries(
    Object.entries({
      ...change,
      ...(grants === undefined ? {} : grantColumns(grants)),
      ...(rules === undefined ? {} : { rules: rulesColumn(rules) }),
    }).filter(([, v]) => v !== undefined),
  ) as Partial<ConversationRow>

/** The key of a conversation's entry in its person's index stream. */
const indexKey = (conversation: Conversation) =>
  `${conversation.agent === null ? INDEX_CONVERSATION_PREFIX : INDEX_AGENT_PREFIX}${conversation.id}`

/**
 * The changes to the person's index stream a conversation leads to, from what it was `before`, if
 * anything. An agent or a sub-agent is an `agent:` entry, which sub-agents' clients show under
 * their parent; a conversation without agent is a `conversation:` entry, which giving it an agent
 * replaces. A conversation given to another owner leaves its former owner's index. The webhook
 * address stays out: the index is read by every client of the person. A conversation in the trash
 * keeps its entry, which names when it went in.
 */
export function indexChanges(
  conversation: Conversation,
  before?: Conversation,
): { stream: string; change: ChangeInput }[] {
  const stream = indexStream(conversation.owner)
  const shared = {
    id: conversation.id,
    organizationId: conversation.organizationId,
    model: conversation.model,
    stopped: conversation.stopped,
    journal: currentJournal(conversation),
    createdAt: conversation.createdAt.toISOString(),
  }
  const deletedAt = conversation.deletedAt?.toISOString() ?? null
  const value: Json =
    conversation.agent === null
      ? {
          ...shared,
          title: conversation.title,
          deletedAt,
        }
      : {
          ...shared,
          kind: conversation.agent,
          parentId: conversation.parentId,
          name: conversation.title,
          hasWebhook: conversation.webhookToken !== null,
          deletedAt,
        }
  const changes: { stream: string; change: ChangeInput }[] = [
    { stream, change: { key: indexKey(conversation), value } },
  ]
  if (
    before !== undefined &&
    (indexKey(before) !== indexKey(conversation) || before.owner !== conversation.owner)
  )
    changes.unshift({
      stream: indexStream(before.owner),
      change: { key: indexKey(before), value: null },
    })
  return changes
}

export const encodeWake = (wake: Wake): string =>
  JSON.stringify({
    source: wake.source,
    input: wake.input,
    ...(wake.rewrite === undefined ? {} : { rewrite: wake.rewrite }),
  })

export const toQueuedWake = (row: {
  agentId: string
  seq: number
  key: string | null
  wake: string
  queuedAt: Date
}): QueuedWake => {
  const wake = JSON.parse(row.wake) as Pick<Wake, 'source' | 'input' | 'rewrite'>
  return {
    ...wake,
    ...(row.key === null ? {} : { key: row.key }),
    seq: row.seq,
    agentId: row.agentId,
    queuedAt: row.queuedAt,
  }
}

export const toTimer = (row: {
  agentId: string
  id: string
  setBy: string
  note: string
  nextAt: Date
  everyMs: number | null
}): Timer => ({ ...row, setBy: row.setBy as Timer['setBy'] })

export const NO_SETTINGS: NotificationSettings = { targets: [], quietHours: null }

export const toSettings = (text: string | null | undefined): NotificationSettings =>
  text ? (JSON.parse(text) as NotificationSettings) : NO_SETTINGS

export const toRules = (text: string | null | undefined): PermissionRule[] =>
  text ? (JSON.parse(text) as PermissionRule[]) : []

export const toHeld = (row: {
  id: string
  personId: string
  agentId: string
  title: string
  text: string
  urgency: string
  until: Date
}): HeldNotification => ({ ...row, urgency: row.urgency as Urgency })

export const toQuestion = (row: {
  asker: string
  callId: string
  addressee: string
  mode: string
}): LineageQuestion => ({ ...row, mode: row.mode as LineageQuestion['mode'] })

export const toResult = (text: string): ToolRun => JSON.parse(text) as ToolRun

/** Words of a search, each matched case ignored as a part of the title. */
export const titleWords = (query: string): string[] =>
  query
    .toLowerCase()
    .split(/\s+/u)
    .filter((w) => w !== '')

/** A word as a `LIKE` pattern, with the pattern's own characters escaped by `\`. */
export const likePattern = (word: string): string => `%${word.replace(/[\\%_]/gu, '\\$&')}%`
