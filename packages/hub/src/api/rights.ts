import {
  conversationStream,
  indexStream,
} from '@workers-intelligence-commons/wica-hub-client/protocol'
import type { Agents } from '../agents/port.ts'
import { fail, ok } from '../result.ts'
import type { StreamRights } from '../sync/port.ts'

const CONVERSATION = conversationStream('')

/**
 * Who reads which stream: a person reads their own index, and the conversation of each agent or
 * loose thread they own. Any other stream is read by no one.
 */
export function agentStreamRights(agents: Pick<Agents, 'get'>): StreamRights {
  return {
    async canRead(viewer, stream) {
      if (stream === indexStream(viewer)) return ok(true)
      if (!stream.startsWith(CONVERSATION)) return ok(false)
      const agent = await agents.get(viewer, stream.slice(CONVERSATION.length))
      if (agent.ok) return ok(true)
      return agent.failure._tag === 'StorageUnavailable'
        ? fail({ _tag: 'RightsUnavailable', cause: agent.failure.cause })
        : ok(false)
    },
  }
}
