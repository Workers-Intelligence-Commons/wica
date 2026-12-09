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
