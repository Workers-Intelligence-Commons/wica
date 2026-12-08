import type {
  AgentView,
  ConversationView,
  SecretView,
  TimerView,
} from '@workers-intelligence-commons/wica-client/api'
import type { Conversation, NotificationSettings, Timer } from '../agents/port.ts'
import type { SecretInfo } from '../secrets/port.ts'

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
  branchedFrom: conversation.branchedFrom,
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

export const secretView = (secret: SecretInfo): SecretView => ({
  name: secret.name,
  kind: secret.kind,
  createdAt: secret.createdAt.toISOString(),
  updatedAt: secret.updatedAt.toISOString(),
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
