import type {
  AgentView,
  SecretView,
  TimerView,
} from '@workers-intelligence-commons/wica-hub-client/api'
import type { Agent, NotificationSettings, Timer } from '../agents/port.ts'
import type { SecretInfo } from '../secrets/port.ts'

/** An agent as the API shows it: its webhook's secret stays on the hub. */
export const agentView = (agent: Agent): AgentView => ({
  id: agent.id,
  kind: agent.kind,
  parentId: agent.parentId,
  name: agent.name,
  instructions: agent.instructions,
  model: agent.model,
  organizationId: agent.organizationId,
  toolMode: agent.toolMode,
  stopped: agent.stopped,
  hasWebhook: agent.webhookToken !== null,
  promotedTo: agent.promotedTo,
  createdAt: agent.createdAt.toISOString(),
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
