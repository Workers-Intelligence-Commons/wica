// The commands that join this computer to a Wica, for a terminal or a script: `wica pair` makes it
// one of its machines (ADR 0012), `wica machine` connects it, and the others change and say what it
// offers and how it stands.

import { homedir, hostname } from 'node:os'
import { resolve } from 'node:path'
import {
  describeMachine,
  type KeyStore,
  keyStores,
  type OfferFailure,
  type OfferView,
  openOffer,
  pair as pairMachine,
  type PairingPrompt,
  readSettings,
} from '@workers-intelligence-commons/wica-machine'
import {
  causeOf,
  openBrowser,
  pairingFailure,
  type PlaceFailure,
  startFailure,
  SUITES,
  wicaAt,
  type WicaPlace,
} from '@workers-intelligence-commons/wica-machine/programs'
import type { OpenedFolder } from './config.ts'
import { terminalQuestions } from './confirm.ts'
import { type Env, holdConnection, type Standing, standing, standingLine } from './connection.ts'
import type { CliPaths } from './paths.ts'
import type { Startup } from './startup/index.ts'

export type Log = (line: string) => void

/** What every command works with. */
export type Computer = {
  readonly paths: CliPaths
  readonly env: Env
  readonly home: string
  /** The system keychain, `null` for files only. */
  readonly keychain: KeyStore | null
  readonly startup: Startup
}

const PLACE_FAILURES: Readonly<Record<PlaceFailure, string>> = {
  'not-an-address': 'is not an address. Write one such as https://wica.example',
  unreachable: 'does not answer. Check the address, and that this computer is online',
  'not-wica':
    'answers, but not as Wica: Wica may be down, a proxy in front of it may not reach it, or the address may be wrong',
}

/** The Wica at an address as a person gives it, or the sentence that says why there is none. */
export async function placeAt(
  address: string,
): Promise<{ ok: true; value: WicaPlace } | { ok: false; why: string }> {
  const found = await wicaAt(address, (url, init) => fetch(url, init))
  return found.ok ? found : { ok: false, why: `${address} ${PLACE_FAILURES[found.failure]}.` }
}

const signalOf = (stopped: Promise<void>) => {
  const controller = new AbortController()
  void stopped.then(() => controller.abort())
  return controller.signal
}

const timeOf = (iso: string) => {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? null
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

/** Why a folder did not open, in the person's words. */
export function offerFailure(failure: OfferFailure): string {
  switch (failure._tag) {
    case 'NotAFolder':
      return `${failure.path} is not a folder of this computer.${failure.near === null ? '' : ` Did you mean ${failure.near}?`}`
    case 'LinkedFolder':
      return `${failure.path} leads to another folder. Give that one instead: ${failure.real}`
    case 'DeniedFolder':
      return `${failure.path} never opens, because Wica keeps its own files there or your settings say so.`
    case 'AccountUnknown':
      return 'The system does not say which account wica runs under.'
    case 'SettingsInvalid':
    case 'SettingsUnreadable':
      return startFailure(failure)
    case 'SettingsUnwritable':
      return `Could not write ${failure.path} (${causeOf(failure.cause)}).`
  }
}

/** A path from the folder the command runs in; `~` is the home folder, as a shell would say. */
const fromHere = (path: string) => (path.startsWith('~') ? path : resolve(path))

/**
 * Makes this computer a machine of `wica`, and opens `folders` once Wica knows it. `null` when it is
 * done, or why it is not.
 */
export async function join(
  computer: Computer,
  options: {
    readonly wica: string
    readonly machineName: string | null
    readonly folders: readonly OpenedFolder[]
    readonly show: (prompt: PairingPrompt) => void
    readonly browser: boolean
    readonly signal: AbortSignal
    /** What the person does to try again. */
    readonly again: string
  },
): Promise<string | null> {
  const { paths } = computer
  // Checked first, so that a slip in a path does not cost an approval.
  const offer = await openOffer(computer)
  if (!offer.ok) return startFailure(offer.failure)
  for (const { path } of options.folders) {
    const found = await offer.value.folder(path)
    if (!found.ok) return offerFailure(found.failure)
  }
  const paired = await pairMachine({
    wica: options.wica,
    name: options.machineName ?? hostname(),
    description: await describeMachine(),
    suites: SUITES,
    keyStores: keyStores(paths.machine.keys, computer.keychain).preferred,
    statePath: paths.machine.state,
    show: options.show,
    ...(options.browser ? { openBrowser } : {}),
    signal: options.signal,
  })
  if (!paired.ok)
    return pairingFailure(paired.failure, options.wica, paths.machine.state, options.again)
  for (const { path, write } of options.folders) {
    const opened = await offer.value.openFolder(path, write)
    if (!opened.ok) return offerFailure(opened.failure)
  }
  return null
}

/** Whether the settings let Wica use nothing here yet. */
async function offersNothing({ paths, home }: Computer): Promise<boolean> {
  const policy = await readSettings(paths.machine.settings, home)
  if (!policy.ok) return false
  const { shell, localServers, destinations } = policy.value
  return (
    shell === null &&
    policy.value.folders.length + localServers.length + destinations.allow.length === 0
  )
}

const NOTHING_OPEN =
  'No folder is open to your Wicamarades yet. Open one with: wica folders add <path>'

export async function pair(
  computer: Computer,
  options: {
    readonly wica: string
    readonly machineName: string | null
    readonly folders: readonly OpenedFolder[]
    readonly startup: boolean
    readonly browser: boolean
    readonly log: Log
    /** Resolves when the person asks the command to stop. */
    readonly stopped: Promise<void>
  },
): Promise<number> {
  const { log, wica } = options
  const why = await join(computer, {
    ...options,
    folders: options.folders.map(({ path, write }) => ({ path: fromHere(path), write })),
    signal: signalOf(options.stopped),
    again: `run wica pair ${wica} again`,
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
  })
  if (why !== null) {
    log(why)
    return 1
  }
  if (await offersNothing(computer)) log(NOTHING_OPEN)
  if (!options.startup) {
    log(`This machine is paired with ${wica}. Connect it with: wica machine`)
    return 0
  }
  log(`This machine is paired with ${wica}.`)
  return startup(computer, { on: true, log })
}

export async function machine(
  computer: Computer,
  { log, stopped }: { readonly log: Log; readonly stopped: Promise<void> },
): Promise<number> {
  const held = await holdConnection({ ...computer, ...terminalQuestions(), log })
  if (!held.ok) {
    const { failure } = held
    log(
      failure._tag === 'AlreadyRuns'
        ? `This computer already holds its connection (pid ${failure.pid}). Stop it first, or keep using it.`
        : failure.why,
    )
    return 1
  }
  if (await offersNothing(computer)) log(NOTHING_OPEN)
  await stopped
  await held.value.stop()
  return 0
}

/** How long a connection that was just started has to say that it is made. */
const CONNECTED_WITHIN_MS = 20_000

/** How this computer stands, once its connection said more than that it is being made. */
export async function settled(paths: CliPaths, within = CONNECTED_WITHIN_MS): Promise<Standing> {
  const until = Date.now() + within
  for (;;) {
    const now = await standing(paths)
    if (!['connecting', 'stopped'].includes(now.state) || Date.now() > until) return now
    await new Promise((later) => setTimeout(later, 200))
  }
}

export async function startup(
  { startup: system, paths }: Computer,
  { on, log }: { readonly on: boolean | null; readonly log: Log },
): Promise<number> {
  if (on === null) {
    const state = await system.state()
    log(
      state === 'on'
        ? 'This computer connects to its Wica when it starts.'
        : state === 'off'
          ? 'This computer does not connect to its Wica when it starts. wica startup on changes it.'
          : 'Nothing here can start the connection with the computer.',
    )
    return state === 'unavailable' ? 1 : 0
  }
  if (on && (await standing(paths)).state === 'unpaired') {
    log('This computer is not connected to a Wica yet: run wica pair <address> first.')
    return 1
  }
  const done = await (on ? system.on() : system.off())
  if (!done.ok) {
    log(done.why)
    return 1
  }
  if (done.note !== null) log(done.note)
  if (!on) {
    log('This computer no longer connects to its Wica when it starts.')
    return 0
  }
  const now = await settled(paths)
  log(standingLine(now))
  return now.state === 'connected' ? 0 : 1
}

const folderLine = ({ path, write }: OfferView['folders'][number]) =>
  `${path} (${write ? 'read and change' : 'read'})`

export async function folders(
  computer: Computer,
  options: {
    readonly change:
      | null
      | ({ readonly do: 'add' } & OpenedFolder)
      | { readonly do: 'remove'; readonly path: string }
    readonly log: Log
    readonly print: Log
  },
): Promise<number> {
  const { change, log } = options
  const offer = await openOffer(computer)
  if (!offer.ok) {
    log(startFailure(offer.failure))
    return 1
  }
  if (change !== null) {
    const path = fromHere(change.path)
    const done = await (change.do === 'add'
      ? offer.value.openFolder(path, change.write)
      : offer.value.closeFolder(path))
    if (!done.ok) {
      log(offerFailure(done.failure))
      return 1
    }
  }
  const open = offer.value.view().folders
  if (open.length === 0) log(NOTHING_OPEN)
  for (const folder of open) options.print(folderLine(folder))
  return 0
}

export async function status(
  computer: Computer,
  options: { readonly json: boolean; readonly print: Log },
): Promise<number> {
  const now = await standing(computer.paths)
  const starts = await computer.startup.state()
  const offer = await openOffer(computer)
  const open = offer.ok ? offer.value.view().folders : []
  if (options.json)
    options.print(JSON.stringify({ ...now, startsWithComputer: starts === 'on', folders: open }))
  else {
    options.print(standingLine(now))
    options.print(
      starts === 'on'
        ? 'It connects when the computer starts.'
        : 'It does not connect when the computer starts.',
    )
    options.print(
      !offer.ok
        ? startFailure(offer.failure)
        : open.length === 0
          ? 'No folder is open to your Wicamarades.'
          : `Folders open to your Wicamarades: ${open.map(folderLine).join(', ')}.`,
    )
  }
  return now.state === 'connected' ? 0 : 1
}

export const homeOf = (env: Env) => env['HOME'] || homedir()
