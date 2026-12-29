// The room whose shelf or sheet a call reaches (ADR 0073, 0093): what hangs in a room is its own,
// whichever conversation of it one is in, and a Wicamarade has it in its own room and in the
// channels it is in.

import type { Action, Authorization } from '../authz/port.ts'
import { type Input, Refusal, type ServiceCall } from '../services/port.ts'
import type { Conversation } from './port.ts'

export type RoomOptions = {
  readonly authorization: Pick<Authorization, 'isGuest'>
  /** The conversation a call names, once its caller may do `action` on it. */
  readonly conversationOf: (
    call: ServiceCall,
    id: unknown,
    action: Action,
  ) => Promise<Conversation | Refusal>
  /** Whether a Wicamarade may read what is said in the conversation. */
  readonly readableBy: (agentId: string, conversation: Conversation) => boolean
}

/** The conversation a Wicamarade calls from: its own, or its seat in a channel. */
export const placeOf = ({ principal }: ServiceCall) =>
  principal.kind === 'agent' ? (principal.conversationId ?? principal.agentId) : undefined

/** Whether the room of the conversation is the Wicamarade's own: its room, or its channel. */
export const isOwn = (agentId: string, { id, place }: Conversation) =>
  id === agentId || (place?.kind === 'channel' && place.members.includes(agentId))

export type Reached = (call: ServiceCall, input: Input) => Promise<Conversation | Refusal>

export type Room = ReturnType<typeof roomWith>

export function roomWith(options: RoomOptions) {
  return {
    /** The room of the conversation `id`: a seat's is the channel it is in. */
    async named(call: ServiceCall, id: unknown, action: Action) {
      const named = id ?? placeOf(call)
      let conversation = await options.conversationOf(call, named, action)
      if (conversation instanceof Refusal) return conversation
      if (conversation.place?.kind === 'seat')
        conversation = await options.conversationOf(call, conversation.place.channel, action)
      if (conversation instanceof Refusal) return conversation
      if (
        call.principal.kind === 'agent' &&
        !isOwn(call.principal.agentId, conversation) &&
        !options.readableBy(call.principal.agentId, conversation)
      )
        return new Refusal('UnknownConversation')
      if (action === 'conversation.see') return conversation
      const guest = await options.authorization.isGuest(call.person)
      if (!guest.ok) return new Refusal('StorageUnavailable')
      if (guest.value) return new Refusal('Forbidden', 'Sign in to keep things in this room.')
      return conversation.deletedAt === null ? conversation : new Refusal('InTrash')
    },
    /** The right a service needs, and whether an agent's call of it changes only its own room. */
    reaching: (reached: Reached) => ({
      right: async (call: ServiceCall, input: Input) => {
        const room = await reached(call, input)
        return room instanceof Refusal ? room : null
      },
      own: async (call: ServiceCall, input: Input) => {
        if (call.principal.kind !== 'agent') return false
        const room = await reached(call, input)
        return !(room instanceof Refusal) && isOwn(call.principal.agentId, room)
      },
    }),
  }
}
