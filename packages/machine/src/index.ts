// The machine of ADR 0012: it pairs with a server, proves itself with a key, and runs file and
// terminal tools, processes, Local servers, the tools other programs attach to it and the HTTP
// requests it forwards (ADR 0047) for Wica, within the policy the person wrote.

export { AttachedTools, type AttachFailure, type Attachment } from './attach/attached.ts'
export {
  attachSocketPath,
  connectToMachine,
  type ListenFailure,
  type ListenOptions,
  listenForTools,
  SocketTransport,
} from './attach/socket.ts'
export { type AttachServer, attachInProcess, attachOverSocket } from './attach/routes.ts'
export { type MachinePaths, machinePaths } from './config/paths.ts'
export {
  LiveSettings,
  readSettings,
  type SettingsFailure,
  type SettingsWriteFailure,
  writtenPath,
} from './config/settings.ts'
export {
  type KeyRef,
  type MachineState,
  readState,
  type StateFailure,
  writeState,
} from './config/state.ts'
export {
  type ConnectionEvent,
  type ConnectionOptions,
  connectMachine,
  type MachineConnection,
  type RotationFailure,
} from './connection/connection.ts'
export {
  connectUrl,
  type OpenSocket,
  openWebSocket,
  type SocketEvents,
} from './connection/socket.ts'
export { fileKeyStore } from './keys/adapters/file.ts'
export {
  type CommandRunner,
  macKeychainKeyStore,
  secretToolKeyStore,
  spawnRunner,
} from './keys/adapters/keychain.ts'
export type { KeyStore, KeyStoreFailure } from './keys/port.ts'
export {
  keyStores,
  openOffer,
  type RunningMachine,
  type StartFailure,
  type StartOptions,
  startMachine,
  systemKeychain,
} from './machine.ts'
export {
  pair,
  type PairingFailure,
  type PairingPrompt,
  type PairOptions,
} from './pairing/pairing.ts'
export type { MachineOffer, OfferFailure, OfferView } from './config/offer.ts'
export { runningAccount } from './tools/processes.ts'
export {
  checkCommand,
  checkDestination,
  checkComputer,
  checkLocalServer,
  checkPath,
  checkProgram,
  closedPolicy,
  CONFIRMABLE,
  type ComputerUse,
  type ConfirmableAction,
  type Decision,
  type Destination,
  type Folder,
  parseDestination,
  type Policy,
  type PolicyRefusal,
  type SettingsAddition,
} from './policy/policy.ts'
export type { Result } from './result.ts'
export { describeMachine } from './tools/description.ts'
export { inRange, parseAddress, parseRange } from './policy/addresses.ts'
export { Computer, computerCommand, type ComputerDriver, computerLimits } from './tools/computer.ts'
export { LocalServers, type LocalServersStatus, stdioLocalServer } from './tools/local-servers.ts'
export {
  type ForwarderOptions,
  httpForwarder,
  type Resolve,
  systemResolve,
} from './tools/forward.ts'
export {
  type Answer,
  type Ask,
  authorize,
  settingsGuard,
  type Confirm,
  type Guard,
  noOneToAsk,
  noOneToConfirm,
  type ToolFailure,
} from './tools/outcome.ts'
export { Processes, type ProcessTask, type TaskStatus } from './tools/processes.ts'
export { type MachineServices, machineServer } from './tools/server.ts'
