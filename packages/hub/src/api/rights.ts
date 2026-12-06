import type { Principal } from '../auth/port.ts'
import { type Authorization, ownerIdOf } from '../authz/port.ts'
import {
  conversationStream,
  indexStream,
} from '@workers-intelligence-commons/wica-hub-client/protocol'
import { agentResource, type Agents, seeing } from '../agents/port.ts'
import { fail, ok } from '../result.ts'
import type { StreamRights } from '../sync/port.ts'

const CONVERSATION = conversationStream('')

/**
 * Who reads which stream, as the authorization decides: the index of a person, by whoever may see
 * that person's agents, and the conversation of an agent or a loose thread, by whoever may see it.
 * Any other stream is read by no one.
 */
export function agentStreamRights(
  agents: Pick<Agents, 'find'>,
  authorization: Authorization,
): StreamRights<Principal> {
  return {
    async canRead(viewer, stream) {
      const owner = ownerIdOf(viewer)
      if (stream === indexStream(owner)) {
        const allowed = await authorization.may(viewer, 'agent.see', { kind: 'person', id: owner })
        return allowed.ok
          ? allowed
          : fail({ _tag: 'RightsUnavailable', cause: allowed.failure.cause })
      }
      if (!stream.startsWith(CONVERSATION)) return ok(false)
      const found = await agents.find(stream.slice(CONVERSATION.length))
      if (!found.ok)
        return fail({
          _tag: 'RightsUnavailable',
          cause: 'cause' in found.failure ? found.failure.cause : found.failure,
        })
      const agent = found.value
      if (agent === null) return ok(false)
      const allowed = await authorization.may(viewer, seeing(agent), agentResource(agent))
      return allowed.ok
        ? allowed
        : fail({ _tag: 'RightsUnavailable', cause: allowed.failure.cause })
    },
  }
}
