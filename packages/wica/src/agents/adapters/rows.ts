// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values.

import {
  INDEX_AGENT_PREFIX,
  INDEX_CONVERSATION_PREFIX,
} from '@workers-intelligence-commons/wica-client/api'
import { indexStream } from '@workers-intelligence-commons/wica-client/protocol'
import type { ToolRun } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { ChangeInput, Json } from '../../sync/port.ts'
import type {
  Conversation,
  ConversationChange,
  HeldNotification,
  LineageQuestion,
  NotificationSettings,
  QueuedWake,
  Timer,
  Urgency,
  Wake,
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
  branchedFrom: string | null
  branchedAt: string | null
  createdAt: Date
  deletedAt: Date | null
}

export const toConversation = ({
  branchedFrom,
  branchedAt,
  ...row
}: ConversationRow): Conversation => ({
  ...row,
  agent: row.agent as Conversation['agent'],
  toolMode: row.toolMode as Conversation['toolMode'],
  branchedFrom:
    branchedFrom === null ? null : { conversationId: branchedFrom, itemId: branchedAt ?? '' },
})

/** The columns of a conversation's row that hold the conversation itself. */
export const conversationColumns = ({
  branchedFrom,
  ...conversation
}: Conversation): ConversationRow => ({
  ...conversation,
  branchedFrom: branchedFrom?.conversationId ?? null,
  branchedAt: branchedFrom?.itemId ?? null,
})

/** The columns a new conversation's row starts with, beyond the conversation itself. */
export const newConversationRow = (conversation: Conversation) => ({
  ...conversationColumns(conversation),
  memory: '',
  queueSeq: 0,
  claimHolder: null,
  claimUntil: null,
  stopRequested: false,
})

/** The columns `change` sets; absent fields stay as they are. */
export const changedColumns = (change: ConversationChange) =>
  Object.fromEntries(
    Object.entries(change).filter(([, v]) => v !== undefined),
  ) as ConversationChange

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
    createdAt: conversation.createdAt.toISOString(),
  }
  const deletedAt = conversation.deletedAt?.toISOString() ?? null
  const value: Json =
    conversation.agent === null
      ? {
          ...shared,
          title: conversation.title,
          branchedFrom: conversation.branchedFrom,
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
  JSON.stringify({ source: wake.source, input: wake.input })

export const toQueuedWake = (row: {
  agentId: string
  seq: number
  key: string | null
  wake: string
  queuedAt: Date
}): QueuedWake => {
  const wake = JSON.parse(row.wake) as Pick<Wake, 'source' | 'input'>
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
