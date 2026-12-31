// The conversation a call names (ADR 0040, 0056), once its caller may do what the call asks of it:
// the one place that says when a conversation looks unknown.

import { filesFull } from '../files/port.ts'
import type { Principal } from '../auth/port.ts'
import type { Action, Rights } from '../authz/port.ts'
import { idOf, Refusal } from '../services/port.ts'
import { type AgentFailure, type Agents, type Conversation, conversationResource } from './port.ts'

/** The refusal of a failure of the agents module. Someone else's conversation looks unknown. */
export function agentRefusal(failure: AgentFailure): Refusal {
  switch (failure._tag) {
    case 'Forbidden':
      return new Refusal('UnknownConversation')
    case 'InvalidTimer':
    case 'TimerMoved':
    case 'TooManyChecks':
    case 'InvalidLimit':
    case 'NotOffered':
    case 'DailyLimitReached':
      return new Refusal(failure._tag, failure.reason)
    case 'NotTheirMessage':
      return new Refusal(
        'Forbidden',
        'Only whoever wrote a message changes it or has it answered again, or someone who manages this.',
      )
    case 'OutsidePlace':
      return new Refusal('Forbidden', 'What you make works where you work: name no organization.')
    case 'NameTaken':
      return new Refusal('NameTaken', `You already have an agent named "${failure.name}".`)
    case 'FilesFull':
      return filesFull(failure, true)
    default:
      return new Refusal(failure._tag)
  }
}

/**
 * The conversation `id` names once the caller may do `action` on it, or the refusal: one it may not
 * even see looks unknown. An agent that names none means its own.
 */
export type Reach = (
  principal: Principal,
  id: unknown,
  action: Action,
) => Promise<Conversation | Refusal>

export const reachOf =
  (agents: Pick<Agents, 'find'>, { may }: Pick<Rights, 'may'>): Reach =>
  async (principal, id, action) => {
    const named = id === undefined && principal.kind === 'agent' ? principal.agentId : idOf(id)
    const found = await agents.find(named)
    if (!found.ok) return agentRefusal(found.failure)
    const conversation = found.value
    if (conversation === null) return new Refusal('UnknownConversation')
    const resource = conversationResource(conversation)
    const seen = await may(principal, 'conversation.see', resource)
    if (seen === null) return new Refusal('StorageUnavailable')
    if (!seen) return new Refusal('UnknownConversation')
    if (action === 'conversation.see') return conversation
    const allowed = await may(principal, action, resource)
    if (allowed === null) return new Refusal('StorageUnavailable')
    return allowed ? conversation : new Refusal('Forbidden')
  }

/** The same, for what only a conversation with an agent has. */
export const reachAgentOf =
  (reach: Reach): Reach =>
  async (principal, id, action) => {
    // Whether it has an agent is told to whoever sees it, before what they may do with it.
    const seen = await reach(principal, id, 'conversation.see')
    if (seen instanceof Refusal) return seen
    if (seen.agent === null) return new Refusal('NotAnAgent')
    return action === 'conversation.see' ? seen : reach(principal, id, action)
  }

/**
 * Whether the agent may read what is said in the conversation: its own, a channel it is in, its seat
 * there, or one without agent. Its person reads the other ones, and it does not (ADR 0057), nor the
 * conversation of setup (ADR 0068).
 */
export function readableBy(agentId: string, { id, agent, place, madeBy }: Conversation): boolean {
  if (id === agentId) return true
  // The agents of a Wiconseil never read what the others answer, and the one that started it reads it
  // with the card (ADR 0107).
  if (place?.kind === 'channel' && place.wiconseil !== undefined)
    return place.wiconseil.written && madeBy === agentId && !place.members.includes(agentId)
  if (place?.kind === 'channel') return place.members.includes(agentId)
  if (place?.kind === 'seat') return place.agent === agentId
  return agent === null && place === null
}
