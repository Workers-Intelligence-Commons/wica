// React hooks over @workers-intelligence-commons/wica-client, the same on React DOM and React
// Native: they use no API of either.

/** The package's published name. */
export const packageName = '@workers-intelligence-commons/wica-react'

export { type ActionState, useAction } from './action.ts'
export { WicaProvider, useWicaClient } from './context.ts'
export {
  type AgentsState,
  type ConversationState,
  type ConversationsState,
  type SessionState,
  useAgents,
  useConversation,
  useConversations,
  useEdit,
  useRegenerate,
  useGiveAgent,
  useSend,
  useSession,
} from './hooks.ts'
export {
  type Loaded,
  type ModelSignInState,
  useModelAccess,
  useModels,
  useModelSignIn,
} from './models.ts'
export {
  type ConnectorsState,
  type Loaded as LoadedConnectors,
  useConnectorCatalog,
  useConnectors,
} from './connectors.ts'
export {
  type Resource,
  type ResourceState,
  useAccount,
  useAdminAccounts,
  useApiKeys,
  useConnectorClients,
  useConsentAnswers,
  useContributions,
  useInstanceLimits,
  useOrganization,
  useOrganizationCandidates,
  useOrganizationLimits,
  useResource,
  useSkills,
  useTrash,
} from './resource.ts'
export { type StreamSnapshot, streamStore } from './stream.ts'
