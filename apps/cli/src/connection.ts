// The connection of this computer to its Wica, held by one process at a time: `wica machine`, or
// the screens while they are open. It writes how it stands in a file, so that another `wica` says it.

import { unwatchFile, watchFile } from 'node:fs'
import {
  type Ask,
  attachSocketPath,
  type Confirm,
  type KeyStore,
  type MachineOffer,
  readState,
  startMachine,
} from '@workers-intelligence-commons/wica-machine'
import {
  attachFolderTightened,
  claimPidFile,
  connectionLine,
  isRecord,
  listenFailure,
  readJson,
  removeFile,
  runningPid,
  settingsWriteFailure,
  startFailure,
  SUITES,
  writeJson,
} from '@workers-intelligence-commons/wica-machine/programs'
import { line, say } from './language/language.ts'
import type { CliPaths } from './paths.ts'

export type Standing =
  /** This computer is one of the machines of no Wica. */
  | { readonly state: 'unpaired' }
  /** Paired, and no process holds the connection. */
  | { readonly state: 'stopped'; readonly wica: string }
  | { readonly state: 'connecting' | 'connected'; readonly wica: string }
  /** `why`: the line that says what happened. */
  | {
      readonly state: 'disconnected' | 'refused'
      readonly wica: string
      readonly why: string
    }

export type Env = Readonly<Record<string, string | undefined>>

export type ConnectionOptions = {
  readonly paths: CliPaths
  readonly env: Env
  readonly home: string
  /** The system keychain, `null` for files only. */
  readonly keychain: KeyStore | null
  readonly confirm: Confirm
  readonly ask: Ask
  readonly log: (line: string) => void
  readonly changed?: (standing: Standing) => void
}

export type Connection = {
  readonly wica: string
  readonly offer: MachineOffer
  readonly stop: () => Promise<void>
}

export type ConnectionFailure =
  /** Another process holds the connection. */
  | { readonly _tag: 'AlreadyRuns'; readonly pid: number }
  /** `why`: the line that says what to change. */
  | { readonly _tag: 'NotStarted'; readonly why: string }

/** How often the settings are looked at for what another program changed there. */
const SETTINGS_EVERY_MS = 1000

export async function holdConnection(
  options: ConnectionOptions,
): Promise<{ ok: true; value: Connection } | { ok: false; failure: ConnectionFailure }> {
  const { paths, log } = options
  const claim = await claimPidFile(paths.machinePid)
  if (!claim.ok) return { ok: false, failure: { _tag: 'AlreadyRuns', pid: claim.pid } }
  const state = await readState(paths.machine.state)
  const wica = state.ok && state.value !== null ? state.value.wica : ''
  let writing: Promise<unknown> = Promise.resolve()
  const tell = (now: Standing) => {
    options.changed?.(now)
    writing = writing.then(() => writeJson(paths.connection, now)).catch(() => undefined)
  }
  tell({ state: 'connecting', wica })
  const started = await startMachine({
    env: options.env,
    home: options.home,
    suites: SUITES,
    keychain: options.keychain,
    confirm: options.confirm,
    ask: options.ask,
    onSettingsFailure: (failure) => log(settingsWriteFailure(failure)),
    // `wica acp` adds the editor's tools here while a session lasts (ADR 0017).
    attachPath: attachSocketPath(paths.machine.state),
    onListenFailure: (failure) => log(listenFailure(failure)),
    onAttachFolderTightened: (folder, previousMode) =>
      log(attachFolderTightened(folder, previousMode)),
    onEvent: (event) => {
      const said = connectionLine(event, wica)
      if (said !== null) log(said)
      if (event.type === 'connected') tell({ state: 'connected', wica })
      if (event.type === 'disconnected' || event.type === 'refused')
        tell({ state: event.type, wica, why: said ?? '' })
    },
  })
  if (!started.ok) {
    await writing
    await removeFile(paths.connection)
    await claim.release()
    return { ok: false, failure: { _tag: 'NotStarted', why: startFailure(started.failure) } }
  }
  const machine = started.value
  const settingsChanged = () =>
    void machine.reload().then((read) => {
      if (!read.ok) log(`${startFailure(read.failure)} The earlier settings still hold.`)
    })
  watchFile(paths.machine.settings, { interval: SETTINGS_EVERY_MS }, settingsChanged)
  return {
    ok: true,
    value: {
      wica,
      offer: machine.offer,
      async stop() {
        unwatchFile(paths.machine.settings, settingsChanged)
        await machine.stop()
        await writing
        await removeFile(paths.connection)
        await claim.release()
      },
    },
  }
}

/** How this computer stands with its Wica, whichever process holds the connection. */
export async function standing(paths: CliPaths): Promise<Standing> {
  const state = await readState(paths.machine.state)
  if (!state.ok || state.value === null) return { state: 'unpaired' }
  const { wica } = state.value
  if ((await runningPid(paths.machinePid)) === null) return { state: 'stopped', wica }
  const read = await readJson(paths.connection)
  const said = read.ok && isRecord(read.value) ? read.value : {}
  switch (said['state']) {
    case 'connected':
      return { state: 'connected', wica }
    case 'disconnected':
    case 'refused':
      return { state: said['state'], wica, why: String(said['why'] ?? '') }
    default:
      return { state: 'connecting', wica }
  }
}

/** A standing as one line. */
export function standingLine(now: Standing): string {
  switch (now.state) {
    case 'unpaired':
      return say('commands', 'unpaired')
    case 'stopped':
      return say('commands', 'stopped', { wica: now.wica })
    case 'connecting':
      return say('commands', 'connecting', { wica: now.wica })
    case 'connected':
      return say('commands', 'connected', { wica: now.wica })
    default:
      return line(now.why)
  }
}
