import type { Item } from '@workers-intelligence-commons/harness'
import type {
  AgentView,
  ConversationView,
  TimerView,
} from '@workers-intelligence-commons/wica-client/api'
import {
  type Conversation,
  currentJournal,
  type NotificationSettings,
  type Timer,
} from '../agents/port.ts'

/**
 * An agent as the API shows it, from its conversation, which the routes of agents reach only when
 * it has an agent: its webhook's secret stays on Wica.
 */
export const agentView = (agent: Conversation): AgentView => ({
  id: agent.id,
  kind: agent.agent ?? 'agent',
  parentId: agent.parentId,
  name: agent.title,
  instructions: agent.instructions,
  model: agent.model,
  organizationId: agent.organizationId,
  toolMode: agent.toolMode,
  stopped: agent.stopped,
  hasWebhook: agent.webhookToken !== null,
  connectors: agent.grants.connector ?? [],
  machines: agent.grants.machine,
  skills: agent.grants.skill,
  models: agent.grants.model,
  temporary: agent.grants.temporary ?? [],
  journal: currentJournal(agent),
  createdAt: agent.createdAt.toISOString(),
  deletedAt: agent.deletedAt?.toISOString() ?? null,
})

/** A conversation, with an agent or none, as the API shows it. */
export const conversationView = (conversation: Conversation): ConversationView => ({
  id: conversation.id,
  title: conversation.title,
  agent: conversation.agent,
  organizationId: conversation.organizationId,
  model: conversation.model,
  stopped: conversation.stopped,
  journal: currentJournal(conversation),
  createdAt: conversation.createdAt.toISOString(),
  deletedAt: conversation.deletedAt?.toISOString() ?? null,
})

export const timerView = (timer: Timer): TimerView => ({
  id: timer.id,
  setBy: timer.setBy,
  note: timer.note,
  nextAt: timer.nextAt.toISOString(),
  everyMs: timer.everyMs,
})

/**
 * A person's notification settings as the API shows them: an address that asks for proof says
 * whether it has it, and never shows the secret of its link.
 */
export const notificationSettingsView = ({
  confirmationsSent: _sent,
  ...settings
}: NotificationSettings) => ({
  ...settings,
  targets: settings.targets.map((target) => {
    if (target.channel !== 'email' || target.confirmation === undefined) return target
    const { confirmation, ...rest } = target
    return { ...rest, confirmed: confirmation.state === 'confirmed' }
  }),
})

const partsText = (parts: readonly { type: string; text?: string }[]) =>
  parts.map((p) => (p.type === 'text' ? (p.text ?? '') : `[${p.type}]`)).join('')

/**
 * A plain view of an item for whoever is not the interface, which knows nothing of the harness's
 * journal. A message carries its id, by which it can be changed.
 */
export function itemView(seq: number, item: Item): Record<string, unknown> {
  switch (item.kind) {
    case 'message':
      return {
        position: seq,
        kind: 'message',
        id: item.id,
        from: 'person',
        text: partsText(item.parts),
      }
    case 'agent_message':
      return {
        position: seq,
        kind: 'message',
        id: item.id,
        from: item.agent,
        text: partsText(item.parts),
      }
    case 'context':
      return { position: seq, kind: 'context', text: partsText(item.parts) }
    case 'text':
      return { position: seq, kind: 'answer', text: item.text }
    case 'tool_call':
      return { position: seq, kind: 'tool_call', tool: item.tool, callId: item.callId }
    case 'tool_result':
    case 'tool_outcome':
      return {
        position: seq,
        kind: 'tool_result',
        callId: item.callId,
        text: partsText(item.output),
        ...(item.isError ? { isError: true } : {}),
      }
    case 'model_failed':
      return { position: seq, kind: 'failure', text: item.error }
    default:
      return { position: seq, kind: item.kind }
  }
}
