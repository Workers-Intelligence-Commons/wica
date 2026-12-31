import { lookSeen } from '../look/port.ts'
import { sheetSeen, sheetView } from '../sheet/port.ts'
import type { Item } from '@workers-intelligence-commons/harness'
import type {
  AgentView,
  CheckView,
  ConversationView,
  TimerMoment,
  TimerView,
} from '@workers-intelligence-commons/wica-client/api'
import { fileOfUri } from '@workers-intelligence-commons/wica-client/api'
import { journalId } from '@workers-intelligence-commons/wica-client/protocol'
import {
  type Check,
  type Conversation,
  currentJournal,
  nameOfRoom,
  type NotificationSettings,
  type Timer,
  wiconseilOf,
} from '../agents/port.ts'
import { union } from '../authz/port.ts'
import { chosenBy, writtenBy } from '../services/port.ts'

/**
 * An agent as the API shows it, from its conversation, which the routes of agents reach only when
 * it has an agent: its webhook's secret stays on Wica.
 */
export const agentView = (agent: Conversation): AgentView =>
  chosenBy<AgentView>(
    {
      ...writtenBy(
        { instructions: agent.instructions },
        agent.instructions === '' ? [] : [agent.owner],
        ['instructions'],
      ),
      id: agent.id,
      kind: 'agent',
      madeBy: agent.madeBy,
      name: agent.title,
      model: agent.model,
      reasoning: agent.reasoning,
      organizationId: agent.organizationId,
      toolMode: agent.toolMode,
      stopped: agent.stopped,
      hasWebhook: agent.webhookToken !== null,
      connectors: agent.grants.connector ?? [],
      machines: agent.grants.machine,
      skills: agent.grants.skill,
      ...(agent.grants.shared === undefined ? {} : { sharedSkills: agent.grants.shared }),
      models: agent.grants.model,
      ...arrangedOf(agent),
      journal: currentJournal(agent),
      ...threadOf(agent),
      ...lookOf(agent),
      createdAt: agent.createdAt.toISOString(),
      deletedAt: agent.deletedAt?.toISOString() ?? null,
    },
    nameOfRoom(agent),
  )

/** What its crab wears and its room holds (ADR 0108), once someone chose something. */
const lookOf = ({ look }: Conversation) => {
  const shown = lookSeen(look)
  return shown === null ? {} : { look: shown }
}

const sheetOf = ({ sheet }: Conversation) => {
  const shown = sheetView(sheet)
  return shown === null ? {} : { sheet: sheetSeen(shown) }
}

/** How the person arranged it in their list (ADR 0057). */
export const arrangedOf = ({ folder, favorite, hidden }: Conversation) => ({
  folder,
  favorite,
  hidden,
})

/** The earlier conversations and the branches of a conversation's thread (ADR 0057, 0061). */
export const threadOf = (conversation: Conversation) => ({
  earlier: conversation.earlier.map((n) => journalId(conversation.id, n)),
  branches: conversation.branches,
})

/** A conversation, with an agent or none, as the API shows it. */
export const conversationView = (conversation: Conversation): ConversationView =>
  chosenBy<ConversationView>(
    {
      id: conversation.id,
      title: conversation.title,
      agent: conversation.agent,
      organizationId: conversation.organizationId,
      model: conversation.model,
      reasoning: conversation.reasoning,
      stopped: conversation.stopped,
      ...arrangedOf(conversation),
      ...(conversation.place?.kind === 'channel'
        ? {
            members: conversation.place.members,
            between: conversation.place.between,
            held: conversation.place.held !== null,
            ...wiconseilOf(conversation.place),
          }
        : {}),
      journal: currentJournal(conversation),
      ...threadOf(conversation),
      ...lookOf(conversation),
      ...sheetOf(conversation),
      createdAt: conversation.createdAt.toISOString(),
      deletedAt: conversation.deletedAt?.toISOString() ?? null,
    },
    nameOfRoom(conversation),
  )

/** Who asked for something is named only when they are someone else. */
const ASKER = { owner: null, fields: ['askedBy'] }

/** `askedBy`: the name of who asked for it, when that is not the agent's owner. */
export const timerView = (timer: Timer, askedBy: string | null): TimerView =>
  chosenBy<TimerView>(
    {
      ...writtenBy({}, timer.askedBy === null ? [] : [timer.askedBy], ['note']),
      id: timer.id,
      setBy: timer.setBy,
      note: timer.note,
      nextAt: timer.nextAt.toISOString(),
      everyMs: timer.everyMs,
      movedFrom: timer.movedFrom?.toISOString() ?? null,
      askedBy,
    },
    ASKER,
  )

/** When a timer that changed fires, without its note, which may hold a secret Wica hides. */
export const timerMoment = (timer: Timer): TimerMoment => ({
  id: timer.id,
  nextAt: timer.nextAt.toISOString(),
})

export const checkView = (
  { id, note, script, everyMs, nextAt, run, last, askedBy: asker }: Check,
  askedBy: string | null,
): CheckView => {
  const asked = asker === null ? [] : [asker]
  // A run that is held goes on at the next time, as a new one would begin.
  const state =
    run !== null && run.state !== 'held' ? run.state : nextAt === null ? 'stopped' : 'scheduled'
  return chosenBy<CheckView>(
    {
      ...writtenBy({}, asked, ['note', 'script', 'text']),
      id,
      note,
      askedBy,
      script,
      everyMs,
      state,
      nextAt: state === 'scheduled' ? (nextAt?.toISOString() ?? null) : null,
      last:
        last &&
        writtenBy(
          { at: last.at.toISOString(), answer: last.answer, text: last.text },
          union(asked, last.readFrom ?? []),
          ['text'],
        ),
    },
    ASKER,
  )
}

/**
 * A person's notification settings as the API shows them: an address that asks for proof says
 * whether it has it, and never shows the secret of its link.
 */
export const notificationSettingsView = ({
  confirmationsSent: _sent,
  testedAt: _testedAt,
  ...settings
}: NotificationSettings) => ({
  ...settings,
  targets: settings.targets.map((target) => {
    if (target.channel === 'web-push') {
      const { keys: _keys, takenBack: _takenBack, ...device } = target
      return device
    }
    if (target.channel !== 'email' || target.confirmation === undefined) return target
    const { confirmation, ...rest } = target
    return { ...rest, confirmed: confirmation.state === 'confirmed' }
  }),
})

const partsText = (parts: readonly { type: string; text?: string; uri?: string }[]) =>
  parts
    .map((p) => {
      if (p.type === 'text') return p.text ?? ''
      const kept = p.uri === undefined ? null : fileOfUri(p.uri)
      return kept === null ? `[${p.type}]` : `[${p.type} ${kept}]`
    })
    .join('')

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
    case 'function_call':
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
