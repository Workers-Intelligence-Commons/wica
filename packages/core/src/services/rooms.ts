// The room whose shelf or sheet a call reaches (ADR 0073, 0102): what hangs in a room is its own,
// whichever conversation of it one is in, and a Wicamarade has it in its own room and in the
// channels it is in.

import type { Action, Authorization } from '../authz/port.ts'
import { Refusal, type ServiceCall } from './contract.ts'
import type { Input } from './schema.ts'

/** What of a conversation says which room it is in. */
type InRoom = {
  readonly id: string
  readonly place:
    | { readonly kind: 'seat'; readonly channel: string }
    | {
        readonly kind: 'channel'
        readonly members: readonly string[]
        readonly wiconseil?: object
      }
    | { readonly kind: 'house' | 'newcomer' }
    | null
  readonly deletedAt: Date | null
}

export type RoomOptions<Conversation extends InRoom> = {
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

/**
 * Whether the room of the conversation is the Wicamarade's own: its room, or its channel. A Wiconseil
 * is not, since what one keeps there would tell the others what it thinks (ADR 0107).
 */
export const isOwn = (agentId: string, { id, place }: InRoom) =>
  id === agentId ||
  (place?.kind === 'channel' && place.wiconseil === undefined && place.members.includes(agentId))

export type Reached = (call: ServiceCall, input: Input) => Promise<InRoom | Refusal>

export type Room<Conversation extends InRoom> = ReturnType<typeof roomWith<Conversation>>

export function roomWith<Conversation extends InRoom>(options: RoomOptions<Conversation>) {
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
