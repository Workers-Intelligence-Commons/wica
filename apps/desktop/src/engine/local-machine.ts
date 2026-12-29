// The machine the local server runs on. It pairs with the local server as any machine pairs with a server
// (ADR 0012), except that the application approves the code itself with the local session, since
// the person who started Wica is Wica's only person. Its pairing lives apart from a pairing
// with a remote server, so the same computer can serve both.

import { hostname } from 'node:os'
import {
  describeMachine,
  type KeyStore,
  keyStores,
  type MachineState,
  pair,
  type PairingFailure,
  readState,
  writeState,
  type RunningMachine,
  type StartFailure,
  startMachine,
  type StartOptions,
} from '@workers-intelligence-commons/wica-machine'
import type { Suite } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { removeFile } from '@workers-intelligence-commons/wica-machine/programs'

export type LocalPairingFailure =
  | PairingFailure
  | { readonly _tag: 'ApprovalRefused'; readonly status: number }

export type LocalMachineOptions = {
  /** The local server's address. */
  readonly wica: string
  /** The cookie of a session on the local server, which approves the pairing. */
  readonly cookie: string
  readonly statePath: string
  readonly keysFolder: string
  /** The system keychain, or `null` to keep keys in files only. */
  readonly keychain: KeyStore | null
  readonly suites: readonly Suite[]
  readonly env: Readonly<Record<string, string | undefined>>
  readonly home: string
  readonly computerDriver?: StartOptions['computerDriver']
  readonly notify?: StartOptions['notify']
  readonly onEvent?: StartOptions['onEvent']
  /** Asks the person to confirm the actions their settings name. */
  readonly confirm?: StartOptions['confirm']
  /** Asks the person about the requests their settings neither allow nor deny (ADR 0048). */
  readonly ask?: StartOptions['ask']
  readonly onSettingsFailure?: StartOptions['onSettingsFailure']
  /** Where other processes, such as `wica acp`, attach their tools to the machine. */
  readonly attachPath?: string
  readonly onListenFailure?: StartOptions['onListenFailure']
  readonly onAttachFolderTightened?: StartOptions['onAttachFolderTightened']
}

async function approve(wica: string, cookie: string, code: string): Promise<number> {
  const response = await fetch(`${wica}/machines/pairings/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ code }),
  }).catch(() => null)
  return response?.status ?? 0
}

/** Pairs this machine with the local server, approving the code at once. */
export async function pairLocally(
  options: LocalMachineOptions,
): Promise<{ ok: true; value: MachineState } | { ok: false; failure: LocalPairingFailure }> {
  const stop = new AbortController()
  let approval: Promise<number> = Promise.resolve(200)
  const paired = await pair({
    wica: options.wica,
    name: hostname(),
    description: await describeMachine(),
    suites: options.suites,
    keyStores: keyStores(options.keysFolder, options.keychain).preferred,
    statePath: options.statePath,
    show: ({ code }) => {
      approval = approve(options.wica, options.cookie, code).then((status) => {
        // A refused approval would leave the machine waiting until the code expires.
        if (status !== 200) stop.abort()
        return status
      })
    },
    pollMs: 100,
    signal: stop.signal,
  })
  const status = await approval
  if (status !== 200) return { ok: false, failure: { _tag: 'ApprovalRefused', status } }
  return paired
}

/**
 * Forgets the pairing with a local server whose database was started again from nothing, so that the
 * machine pairs with the new one. The key of the old pairing is removed with it.
 */
export async function forgetLocalPairing(
  options: Pick<LocalMachineOptions, 'statePath' | 'keysFolder' | 'keychain'>,
): Promise<void> {
  const state = await readState(options.statePath)
  if (state.ok && state.value !== null) {
    const stores = keyStores(options.keysFolder, options.keychain).byKind
    await stores[state.value.key.store].remove(state.value.key.id)
  }
  await removeFile(options.statePath)
}

/**
 * Pairs the machine with the local server when it never did, then connects it. The local server
 * takes a new port at each start unless told one, so the machine follows its current address.
 */
export async function startLocalMachine(
  options: LocalMachineOptions,
): Promise<
  { ok: true; value: RunningMachine } | { ok: false; failure: LocalPairingFailure | StartFailure }
> {
  const state = await readState(options.statePath)
  if (!state.ok) return state
  if (state.value === null) {
    const paired = await pairLocally(options)
    if (!paired.ok) return paired
  } else if (state.value.wica !== options.wica) {
    const moved = await writeState(options.statePath, { ...state.value, wica: options.wica })
    if (!moved.ok) return moved
  }
  return startMachine({
    env: options.env,
    home: options.home,
    statePath: options.statePath,
    suites: options.suites,
    keychain: options.keychain,
    ...(options.computerDriver ? { computerDriver: options.computerDriver } : {}),
    ...(options.notify ? { notify: options.notify } : {}),
    ...(options.onEvent ? { onEvent: options.onEvent } : {}),
    ...(options.confirm ? { confirm: options.confirm } : {}),
    ...(options.ask ? { ask: options.ask } : {}),
    ...(options.onSettingsFailure ? { onSettingsFailure: options.onSettingsFailure } : {}),
    ...(options.attachPath ? { attachPath: options.attachPath } : {}),
    ...(options.onListenFailure ? { onListenFailure: options.onListenFailure } : {}),
    ...(options.onAttachFolderTightened
      ? { onAttachFolderTightened: options.onAttachFolderTightened }
      : {}),
  })
}
