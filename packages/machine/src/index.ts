// The machine of ADR 0012: it pairs with a server, proves itself with a key, and runs file and
// terminal tools, processes, Local servers and the tools other programs attach to it for Wica,
// within the policy the person wrote.

export { AttachedTools, type AttachFailure, type Attachment } from './attach/attached.ts'
export {
  attachSocketPath,
  connectToMachine,
  type ListenFailure,
  listenForTools,
  SocketTransport,
} from './attach/socket.ts'
export { type AttachServer, attachInProcess, attachOverSocket } from './attach/routes.ts'
export { type MachinePaths, machinePaths } from './config/paths.ts'
export { readSettings, type SettingsFailure } from './config/settings.ts'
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
export type { FrameSocket } from './protocol/wire.ts'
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
export {
  checkCommand,
  checkLocalServer,
  checkPath,
  closedPolicy,
  type ConfirmableAction,
  type Folder,
  type Policy,
  type PolicyRefusal,
} from './policy/policy.ts'
export type { Result } from './result.ts'
export { describeMachine } from './tools/description.ts'
export { LocalServers, type LocalServersStatus, stdioLocalServer } from './tools/local-servers.ts'
export { type Confirm, noOneToConfirm, type ToolFailure } from './tools/outcome.ts'
export { Processes, type ProcessTask, type TaskStatus } from './tools/processes.ts'
export { FAILURE_META, MACHINE_TOOLS } from './protocol/tools.ts'
export { type MachineServices, machineServer } from './tools/server.ts'
