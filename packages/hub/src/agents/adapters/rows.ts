// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values.

import { indexStream } from '@workers-intelligence-commons/wica-hub-client/protocol'
import type { ToolRun } from '@workers-intelligence-commons/harness'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { ChangeInput, Json } from '../../sync/port.ts'
import type {
  Agent,
  AgentChange,
  HeldNotification,
  LineageQuestion,
  NotificationSettings,
  QueuedWake,
  Timer,
  Urgency,
  Wake,
} from '../port.ts'

export type AgentRow = {
  id: string
  owner: string
  organizationId: string | null
  kind: string
  parentId: string | null
  name: string
  instructions: string
  model: string | null
  toolMode: string
  stopped: boolean
  webhookToken: string | null
  promotedTo: string | null
  createdAt: Date
}

export const toAgent = (row: AgentRow): Agent => ({
  id: row.id,
  owner: row.owner,
  organizationId: row.organizationId,
  kind: row.kind as Agent['kind'],
  parentId: row.parentId,
  name: row.name,
  instructions: row.instructions,
  model: row.model,
  toolMode: row.toolMode as Agent['toolMode'],
  stopped: row.stopped,
  webhookToken: row.webhookToken,
  promotedTo: row.promotedTo,
  createdAt: row.createdAt,
})

/** The columns a new agent's row starts with, beyond the agent itself. */
export const newAgentRow = (agent: Agent) => ({
  ...agent,
  memory: '',
  queueSeq: 0,
  claimHolder: null,
  claimUntil: null,
  stopRequested: false,
})

/** The columns `change` sets; absent fields stay as they are. */
export const changedColumns = (change: AgentChange) =>
  Object.fromEntries(Object.entries(change).filter(([, v]) => v !== undefined)) as AgentChange

/**
 * The change to the person's index stream an agent leads to, or none for a loose thread, which is
 * kept without being listed. Sub-agents are in it with their parent, which they are shown under.
 * The webhook address stays out: the index is read by every client of the person.
 */
export function indexChange(agent: Agent): { stream: string; change: ChangeInput } | null {
  if (agent.kind === 'thread') return null
  const value: Json = {
    id: agent.id,
    kind: agent.kind,
    parentId: agent.parentId,
    name: agent.name,
    model: agent.model,
    organizationId: agent.organizationId,
    stopped: agent.stopped,
    hasWebhook: agent.webhookToken !== null,
    createdAt: agent.createdAt.toISOString(),
  }
  return { stream: indexStream(agent.owner), change: { key: `agent:${agent.id}`, value } }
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
