import type {
  AgentView,
  SecretView,
  TimerView,
} from '@workers-intelligence-commons/wica-hub-client/api'
import type { Agent, Timer } from '../agents/port.ts'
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
