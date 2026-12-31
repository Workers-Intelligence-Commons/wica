// What the other modules see of the services module (ADR 0056): the contract of a service and of
// its calls, the entry the routes use, and the tools the agents get.

export * from './contract.ts'
export { CALL_HEADER, SERVED, type ServiceEntry, serviceEntry } from './http.ts'
export {
  AGENT_TOOL_META,
  checkedTools,
  isOwnTool,
  kindOfTool,
  MACHINE_TOOL_META,
  pendingCall,
  SERVICE_META,
} from './tools.ts'
export type { Scripted } from './scripted.ts'
export * from './schema.ts'
export * from './words.ts'
export { chosenBy, inList, keyOf, type Whose, writtenBy } from './whose.ts'
export { waitingSeenBy } from './waiting.ts'
export * from './rooms.ts'
export * from './callers.ts'
