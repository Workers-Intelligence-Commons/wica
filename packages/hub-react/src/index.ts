// React hooks over @workers-intelligence-commons/wica-hub-client, the same on React DOM and React
// Native: they use no API of either.

/** The package's published name. */
export const packageName = '@workers-intelligence-commons/wica-hub-react'

export { type ActionState, useAction } from './action.ts'
export { HubProvider, useHubClient } from './context.ts'
export {
  type AgentsState,
  type ConversationState,
  type SessionState,
  useAgents,
  useConversation,
  useSend,
  useSession,
} from './hooks.ts'
export { type StreamSnapshot, streamStore } from './stream.ts'
