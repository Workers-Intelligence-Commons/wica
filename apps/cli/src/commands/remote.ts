// The commands that join this machine and the command line to a remote server: `wica login` signs
// the command line in, `wica pair` pairs the machine (ADR 0012), and `wica machine` connects it.

import { hostname } from 'node:os'
import { createInterface } from 'node:readline'
import {
  attachSocketPath,
  describeMachine,
  type KeyStore,
  keyStores,
  pair as pairMachine,
  readSettings,
  readState,
  startMachine,
  systemKeychain,
} from '@workers-intelligence-commons/wica-machine'
import { COMMAND_LINE_CLIENT, interfacePages } from '@workers-intelligence-commons/wica-client/api'
import {
  saveTokens,
  SIGN_IN_TIMEOUT_MS,
  signIn,
} from '@workers-intelligence-commons/wica-oauth-client'
import { openBrowser } from '../browser.ts'
import { SUITES } from '../config.ts'
import { terminalQuestions } from '../confirm.ts'
import {
  connectionLine,
  attachFolderTightened,
  listenFailure,
  pairingFailure,
  settingsWriteFailure,
  signInFailure,
  startFailure,
} from '../messages.ts'
import type { CliPaths } from '../paths.ts'
import { claimPidFile } from '../single.ts'

type Common = {
  readonly paths: CliPaths
  readonly log: (line: string) => void
  /** Resolves when the person asks the command to stop. */
  readonly stopped: Promise<void>
}

type Env = Readonly<Record<string, string | undefined>>

const signalOf = (stopped: Promise<void>) => {
  const controller = new AbortController()
  void stopped.then(() => controller.abort())
  return controller.signal
}

/** Why no browser of this computer can open, or `null` when one may. */
export function noBrowserHere(env: Env, os: NodeJS.Platform = process.platform): string | null {
  if (env.SSH_CONNECTION || env.SSH_TTY) return 'this is an SSH session'
  if (os === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) return 'this computer has no display'
  return null
}

/** A line the person types on standard input, or `null` when it closes or the wait ends. */
export function readLine(prompt: string, log: (line: string) => void) {
  return (signal: AbortSignal) =>
    new Promise<string | null>((resolve) => {
      log(prompt)
      const lines = createInterface({ input: process.stdin })
      let done = false
      const finish = (line: string | null) => {
        if (done) return
        done = true
        signal.removeEventListener('abort', closed)
        lines.close()
        resolve(line)
      }
      const closed = () => finish(null)
      signal.addEventListener('abort', closed, { once: true })
      lines.once('line', (line) => finish(line))
      lines.once('close', closed)
    })
}

/** A wait as the person reads it: `10 minutes`, or `5 seconds` below a minute. */
export const duration = (ms: number) =>
  ms >= 60_000 ? `${Math.round(ms / 60_000)} minutes` : `${Math.round(ms / 1000)} seconds`

export async function login(
  options: Common & {
    readonly wica: string
    /** `false` for --no-browser. */
    readonly browser: boolean
    readonly env: Env
    /** Reads the code the person pastes; standard input by default. */
    readonly read?: (signal: AbortSignal) => Promise<string | null>
    readonly timeoutMs?: number
    readonly openBrowser?: (url: string) => Promise<boolean>
  },
): Promise<number> {
  const { log, wica } = options
  const timeoutMs = options.timeoutMs ?? SIGN_IN_TIMEOUT_MS
  const elsewhere = options.browser ? noBrowserHere(options.env) : 'you asked for --no-browser'
  if (options.browser && elsewhere !== null)
    log(`No browser opens here (${elsewhere}): you will paste a code instead.`)
  const signedIn = await signIn({
    wica,
    client: { id: COMMAND_LINE_CLIENT },
    show: (url) =>
      elsewhere === null
        ? log(
            `Allow the command line in the browser that opens. If none does, open: ${url}\n` +
              `Waiting up to ${duration(timeoutMs)}. Without a browser here, run: wica login ${wica} --no-browser`,
          )
        : log(
            `Open this address in a browser, sign in to ${wica} there, and allow the command line:\n  ${url}`,
          ),
    answer:
      elsewhere === null
        ? { kind: 'browser', openBrowser: options.openBrowser ?? openBrowser }
        : {
            kind: 'paste',
            page: interfacePages.signInCode,
            read:
              options.read ??
              readLine(
                `Then paste here the code the page shows (within ${duration(timeoutMs)}):`,
                log,
              ),
          },
    timeoutMs,
    signal: signalOf(options.stopped),
  })
  if (!signedIn.ok) {
    log(signInFailure(signedIn.failure, wica))
    return 1
  }
  const saved = await saveTokens(options.paths.credentials, wica, signedIn.value)
  if (!saved.ok) {
    log(`Could not save the credentials in ${options.paths.credentials}.`)
    return 1
  }
  log(`The command line is signed in to ${wica}. Editors reach it with: wica acp --server ${wica}`)
  return 0
}

/**
 * What the machine's settings let Wica use, as lines for the person: a note when they expose
 * nothing, the exact problem when the file is not valid, or nothing when they expose something.
 */
async function settingsNote(paths: CliPaths, home: string): Promise<string | null> {
  const policy = await readSettings(paths.machine.settings, home)
  if (!policy.ok) return startFailure(policy.failure)
  const { folders, commands, localServers, destinations } = policy.value
  const allows =
    folders.length + commands.allow.length + localServers.length + destinations.allow.length
  if (allows > 0) return null
  return (
    `${paths.machine.settings} allows nothing yet, so this machine asks you on its terminal ` +
    `about each request from Wica, and refuses when no one is there to answer. Name there the ` +
    `"folders" it exposes, the "commands" it allows, the "localServers" it runs and the ` +
    `"destinations" it sends HTTP requests to. For example: {"folders": ["~/projects"]}. ` +
    `See: wica help machine`
  )
}

const timeOf = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export async function pair(
  options: Common & {
    readonly wica: string
    readonly machineName: string | null
    readonly browser: boolean
    readonly home: string
    /** The system keychain, `null` for files only; this platform's keychain by default. */
    readonly keychain?: KeyStore | null
  },
): Promise<number> {
  const { log, wica } = options
  const paired = await pairMachine({
    wica,
    name: options.machineName ?? hostname(),
    description: await describeMachine(),
    suites: SUITES,
    keyStores: keyStores(
      options.paths.machine.keys,
      options.keychain === undefined ? systemKeychain() : options.keychain,
    ).preferred,
    statePath: options.paths.machine.state,
    show: ({ code, url, expiresAt }) => {
      const until = timeOf(expiresAt)
      const left = Math.max(0, Math.round((Date.parse(expiresAt) - Date.now()) / 60_000))
      log(`Approve the code ${code} at: ${url}`)
      log(
        until === null
          ? 'The code expires in 10 minutes.'
          : `The code expires in ${left} minutes, at ${until}. Ctrl-C stops the pairing.`,
      )
    },
    ...(options.browser ? { openBrowser } : {}),
    signal: signalOf(options.stopped),
  })
  if (!paired.ok) {
    log(pairingFailure(paired.failure, wica, options.paths.machine.state))
    return 1
  }
  log(`This machine is paired with ${wica}. Connect it with: wica machine`)
  const note = await settingsNote(options.paths, options.home)
  if (note !== null) log(note)
  return 0
}

export async function machine(
  options: Common & {
    readonly env: Env
    readonly home: string
    /** The system keychain, `null` for files only; this platform's keychain by default. */
    readonly keychain?: KeyStore | null
  },
): Promise<number> {
  const { log, paths } = options
  const claim = await claimPidFile(paths.machinePid)
  if (!claim.ok) {
    log(`wica machine already runs (pid ${claim.pid}). Stop it first, or keep using it.`)
    return 1
  }
  try {
    const state = await readState(paths.machine.state)
    const wica = state.ok && state.value !== null ? state.value.wica : 'the server'
    const started = await startMachine({
      env: options.env,
      home: options.home,
      suites: SUITES,
      keychain: options.keychain === undefined ? systemKeychain() : options.keychain,
      // The commands do not reach the machine's key where the computer can keep them away from it
      // (ADR 0012), and run as they always did where it cannot.
      closed: 'run',
      ...terminalQuestions(),
      onSettingsFailure: (failure) => log(settingsWriteFailure(failure)),
      // `wica acp` adds the editor's tools here while a session lasts (ADR 0017).
      attachPath: attachSocketPath(paths.machine.state),
      onListenFailure: (failure) => log(listenFailure(failure)),
      onAttachFolderTightened: (folder, previousMode) =>
        log(attachFolderTightened(folder, previousMode)),
      onEvent: (event) => {
        const line = connectionLine(event, wica)
        if (line !== null) log(line)
      },
    })
    if (!started.ok) {
      log(startFailure(started.failure))
      return 1
    }
    const note = await settingsNote(paths, options.home)
    if (note !== null) log(note)
    await options.stopped
    await started.value.stop()
    return 0
  } finally {
    await claim.release()
  }
}
