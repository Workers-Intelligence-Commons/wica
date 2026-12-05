// Composes a machine from its files: the settings give the policy, the state gives the hub and the
// key, and the connection serves the machine's tools to the hub.

import { homedir, platform } from 'node:os'
import { machinePaths } from './config/paths.ts'
import { readSettings, type SettingsFailure } from './config/settings.ts'
import { readState, type StateFailure } from './config/state.ts'
import {
  type ConnectionEvent,
  connectMachine,
  type MachineConnection,
} from './connection/connection.ts'
import type { OpenSocket } from './connection/socket.ts'
import { fileKeyStore } from './keys/adapters/file.ts'
import { macKeychainKeyStore, secretToolKeyStore } from './keys/adapters/keychain.ts'
import type { KeyStore } from './keys/port.ts'
import { fail, ok, type Result } from './result.ts'
import type { Suite } from './suites/port.ts'
import { describeMachine } from './tools/description.ts'
import { LocalServers, stdioLocalServer } from './tools/local-servers.ts'
import { type Confirm, noOneToConfirm } from './tools/outcome.ts'
import { Processes } from './tools/processes.ts'

/** The system keychain of this platform, or `null` when the machine knows none for it. */
export function systemKeychain(os: NodeJS.Platform = platform()): KeyStore | null {
  if (os === 'linux') return secretToolKeyStore()
  if (os === 'darwin') return macKeychainKeyStore()
  return null
}

/** A store that holds nothing, for a reference to a keychain this platform lacks. */
const noKeychain: KeyStore = {
  kind: 'keychain',
  put: async () =>
    fail({ _tag: 'KeyStoreUnavailable', cause: 'this platform has no known keychain' }),
  get: async () =>
    fail({ _tag: 'KeyStoreUnavailable', cause: 'this platform has no known keychain' }),
  remove: async () => ok(undefined),
}

/** The key stores a machine uses, the keychain first when the platform has one. */
export function keyStores(keysFolder: string, keychain: KeyStore | null = systemKeychain()) {
  const file = fileKeyStore(keysFolder)
  return {
    byKind: { keychain: keychain ?? noKeychain, file } as const,
    preferred: keychain ? [keychain, file] : [file],
  }
}

export type StartFailure =
  | SettingsFailure
  | StateFailure
  /** The machine has no state.json: it must pair first. */
  | { readonly _tag: 'NotPaired' }

export type StartOptions = {
  readonly env?: Readonly<Record<string, string | undefined>>
  readonly home?: string
  /** The state to start from; absent, the state.json of the XDG paths. */
  readonly statePath?: string
  readonly suites: readonly Suite[]
  readonly confirm?: Confirm
  readonly keychain?: KeyStore | null
  readonly openSocket?: OpenSocket
  readonly onEvent?: (event: ConnectionEvent) => void
}

export type RunningMachine = {
  readonly connection: MachineConnection
  /** Closes the connection, stops the processes and the Local servers. */
  readonly stop: () => Promise<void>
}

/** Starts a paired machine: reads its settings and state, and connects it to its hub. */
export async function startMachine(
  options: StartOptions,
): Promise<Result<RunningMachine, StartFailure>> {
  const home = options.home ?? homedir()
  const paths = machinePaths(options.env ?? process.env, home)
  const policy = await readSettings(paths.settings, home)
  if (!policy.ok) return policy
  const statePath = options.statePath ?? paths.state
  const state = await readState(statePath)
  if (!state.ok) return state
  if (state.value === null) return fail({ _tag: 'NotPaired' })

  const processes = new Processes()
  const localServers = new LocalServers(
    policy.value,
    stdioLocalServer(policy.value.folders[0]?.path),
  )
  const connection = connectMachine({
    statePath,
    state: state.value,
    keyStores: keyStores(
      paths.keys,
      options.keychain === undefined ? systemKeychain() : options.keychain,
    ).byKind,
    suites: options.suites,
    description: await describeMachine(),
    services: {
      guard: { policy: policy.value, confirm: options.confirm ?? noOneToConfirm },
      processes,
      localServers,
    },
    ...(options.openSocket ? { openSocket: options.openSocket } : {}),
    ...(options.onEvent ? { onEvent: options.onEvent } : {}),
  })
  return ok({
    connection,
    stop: async () => {
      await connection.stop()
      processes.stopAll()
      await localServers.closeAll()
    },
  })
}
