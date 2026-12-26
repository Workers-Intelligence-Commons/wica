import type { Principal } from '../auth/port.ts'
import { type Authorization, ownerIdOf } from '../authz/port.ts'
import {
  conversationStream,
  indexStream,
  journalOf,
  shelfStream,
} from '@workers-intelligence-commons/wica-client/protocol'
import { type Agents, conversationResource } from '../agents/port.ts'
import { fail, ok } from '../result.ts'
import type { StreamRights } from '../sync/port.ts'

const CONVERSATION = conversationStream('')
const SHELF = shelfStream('')

/**
 * Who reads which stream, as the authorization decides: the index of a person, by whoever may see
 * that person's conversations, and a journal of a conversation, with an agent or none, by whoever
 * may see the conversation, and so for its shelf (ADR 0073). Any other stream is read by no one.
 */
export function agentStreamRights(
  agents: Pick<Agents, 'find'>,
  authorization: Authorization,
): StreamRights<Principal> {
  return {
    async canRead(viewer, stream) {
      const owner = ownerIdOf(viewer)
      if (stream === indexStream(owner)) {
        const allowed = await authorization.may(viewer, 'conversation.see', {
          kind: 'person',
          id: owner,
        })
        return allowed.ok
          ? allowed
          : fail({ _tag: 'RightsUnavailable', cause: allowed.failure.cause })
      }
      const journal = stream.startsWith(CONVERSATION)
        ? journalOf(stream.slice(CONVERSATION.length))
        : stream.startsWith(SHELF)
          ? { conversationId: stream.slice(SHELF.length), rewrites: 0 }
          : null
      if (journal === null) return ok(false)
      const found = await agents.find(journal.conversationId)
      if (!found.ok)
        return fail({
          _tag: 'RightsUnavailable',
          cause: 'cause' in found.failure ? found.failure.cause : found.failure,
        })
      const conversation = found.value
      // A journal the conversation has yet to hold is no one's to read.
      if (conversation === null || journal.rewrites > conversation.rewrites) return ok(false)

      const allowed = await authorization.may(
        viewer,
        'conversation.see',
        conversationResource(conversation),
      )
      return allowed.ok
        ? allowed
        : fail({ _tag: 'RightsUnavailable', cause: allowed.failure.cause })
    },
  }
}
