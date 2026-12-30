// React hooks over @workers-intelligence-commons/wica-client, the same on React DOM and React
// Native: they use no API of either.

/** The package's published name. */
export const packageName = '@workers-intelligence-commons/wica-react'

export { type ActionState, useAction } from './action.ts'
export { type Around, AroundProvider, useAround } from './around.ts'
export { WicaProvider, useWicaClient } from './context.ts'
export {
  type AgentsState,
  type ChannelsState,
  type ConversationState,
  type ConversationsState,
  type ThreadState,
  useAgents,
  useSeenRows,
  useChannels,
  useSeatsElsewhere,
  useChecksWaiting,
  useConversation,
  useConversations,
  useEdit,
  useRegenerate,
  useGiveAgent,
  useJournalItems,
  usePlanned,
  useWatching,
  useSheets,
  messageParts,
  useSend,
  type KeptMessage,
  useThread,
  useShelf,
  type ShelfState,
} from './hooks.ts'
export { useConnection } from './connection.ts'
export { type SessionState, useSession } from './session.ts'
export { type ModelSignInState, useModelAccess, useModels, useModelSignIn } from './models.ts'
export { type ConnectorsState, useConnectorCatalog, useConnectors } from './connectors.ts'
export {
  type Resource,
  type ResourceState,
  useAccount,
  useAdminAccounts,
  useApiKeys,
  useConsentAnswers,
  useInstanceLimits,
  useOrganization,
  useOrganizationCandidates,
  useOrganizationLimits,
  useResource,
  useWayIn,
  useSkills,
  useTrash,
} from './resource.ts'
export { type StreamSnapshot, streamStore } from './stream.ts'
