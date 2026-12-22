// Composes a machine from its files: the settings give the policy, the state gives Wica and the
// key, and the connection serves the machine's tools to Wica.

import { homedir, platform } from 'node:os'
import { dirname } from 'node:path'
import type { Transport } from '@modelcontextprotocol/client'
import { type AttachFailure, type Attachment, AttachedTools } from './attach/attached.ts'
import { type ListenFailure, type ListenOptions, listenForTools } from './attach/socket.ts'
import { machinePaths } from './config/paths.ts'
import {
  LiveSettings,
  readSettings,
  realFolder,
  type SettingsFailure,
  type SettingsWriteFailure,
} from './config/settings.ts'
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
import { closedSpace, type WhenNotKept } from './tools/closed-space.ts'
import { describeMachine } from './tools/description.ts'
import { type ForwarderOptions, httpForwarder } from './tools/forward.ts'
import { LocalServers, stdioLocalServer } from './tools/local-servers.ts'
import { type Ask, type Confirm, settingsGuard } from './tools/outcome.ts'
import { Processes, runs } from './tools/processes.ts'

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
  /**
   * Asks the person about a request the settings neither allow nor deny (ADR 0048); absent,
   * nobody is asked and such a request is refused.
   */
  readonly ask?: Ask
  /** Hears that the rule of an "always" answer could not be added to settings.json. */
  readonly onSettingsFailure?: (failure: SettingsWriteFailure) => void
  /** How forwarded requests resolve names and reach destinations; the system's by default. */
  readonly forwarding?: ForwarderOptions
  readonly keychain?: KeyStore | null
  /**
   * Keeps the commands and the Local servers away from Wica's own files and the machine's key,
   * where the computer can. Where it cannot, `ask` has the person asked about each of them, with
   * the reason, and about each call of an attached program's tool, as on the computer of a local
   * Wica (ADR 0056); `run` runs them as without it. Absent, nothing is kept away.
   */
  readonly closed?: WhenNotKept
  readonly openSocket?: OpenSocket
  readonly onEvent?: (event: ConnectionEvent) => void
  /**
   * The socket where other programs of this computer attach their tools while the machine runs,
   * such as `attachSocketPath(statePath)`; absent, only this process attaches tools.
   */
  readonly attachPath?: string
  /** Hears that the machine takes no tools at `attachPath`; it runs without the socket. */
  readonly onListenFailure?: (failure: ListenFailure) => void
  /** Hears that the folder of `attachPath` was open to others and is now closed to them. */
  readonly onAttachFolderTightened?: ListenOptions['onFolderTightened']
}

export type RunningMachine = {
  readonly connection: MachineConnection
  /**
   * Adds the tools of the MCP server at the other end of `transport`, from this process, until
   * the attachment is detached or its transport closes.
   */
  readonly attach: (transport: Transport) => Promise<Result<Attachment, AttachFailure>>
  /** Closes the connection, stops the processes, the Local servers and the attached tools. */
  readonly stop: () => Promise<void>
}

/** Starts a paired machine: reads its settings and state, and connects it to its server. */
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

  // The settings may be a link to a file kept elsewhere, such as with the person's dotfiles.
  const own = [dirname(paths.state), dirname(paths.settings), paths.settings]
  const closed = (await Promise.all(own.map((path) => realFolder(path, home)))).filter(
    (path) => path !== null,
  )
  const settings = new LiveSettings(paths.settings, home, policy.value, closed)
  const guard = settingsGuard(settings, {
    confirm: options.confirm,
    ask: options.ask,
    onAddFailure: options.onSettingsFailure,
  })
  const env = options.env ?? process.env
  const space = options.closed
    ? await closedSpace({ hidden: closed, home, env: { ...process.env, ...env }, runs })
    : undefined
  const whenNotKept = options.closed ?? 'run'
  const processes = new Processes(guard, { space, whenNotKept })
  const localServers = new LocalServers(
    guard,
    stdioLocalServer(policy.value.folders[0]?.path),
    space,
    whenNotKept,
  )
  const attached = new AttachedTools(guard, { askEachCall: options.closed === 'ask' })
  let listening: { close: () => Promise<void> } | null = null
  if (options.attachPath !== undefined) {
    const listened = await listenForTools(
      options.attachPath,
      attached,
      options.onAttachFolderTightened ? { onFolderTightened: options.onAttachFolderTightened } : {},
    )
    if (listened.ok) listening = listened.value
    else options.onListenFailure?.(listened.failure)
  }
  const connection = connectMachine({
    statePath,
    state: state.value,
    keyStores: keyStores(
      paths.keys,
      options.keychain === undefined ? systemKeychain() : options.keychain,
    ).byKind,
    suites: options.suites,
    description: await describeMachine(),
    services: { guard, processes, localServers, attached },
    forward: httpForwarder(guard, options.forwarding),
    ...(options.openSocket ? { openSocket: options.openSocket } : {}),
    ...(options.onEvent ? { onEvent: options.onEvent } : {}),
  })
  return ok({
    connection,
    attach: (transport) => attached.attach(transport),
    stop: async () => {
      await connection.stop()
      await listening?.close()
      await attached.detachAll()
      processes.stopAll()
      await localServers.closeAll()
      await space?.close()
    },
  })
}
