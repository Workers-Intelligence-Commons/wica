// `wica start`: the local server, this machine connected to it, and the interface in the browser.
// A second start while a local server runs only opens the browser on it.

import { existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { repeatForever, tickForever } from '@workers-intelligence-commons/wica-core'
import { defaultModel } from '@workers-intelligence-commons/wica-core/platform/models'
import { smtpSender } from '@workers-intelligence-commons/wica-core/platform/smtp'
import {
  attachSocketPath,
  fileKeyStore,
  type KeyStore,
  type MachineOffer,
  readSettings,
  type RunningMachine,
} from '@workers-intelligence-commons/wica-machine'
import { randomBytes, toBase64Url } from '@workers-intelligence-commons/wica-core/protocol'
import { openBrowser } from '../browser.ts'
import { readLocalServerSettings, SUITES } from '../config.ts'
import { terminalQuestions } from '../confirm.ts'
import { forgetLocalPairing, startLocalMachine } from '../local-machine.ts'
import {
  connectionLine,
  attachFolderTightened,
  listenFailure,
  pairingFailure,
  settingsWriteFailure,
  startFailure,
} from '../messages.ts'
import {
  localServer,
  localMasterKey,
  masterKeyPlace,
  MASTER_KEY_ENTRY,
  moveOldDatabase,
  openWicaDatabase,
  serveLoopback,
} from '../local-server.ts'
import {
  launchSession,
  type LocalServerRecord,
  launchUrl,
  removeLocalServer,
  runningLocalServer,
  writeLocalServer,
} from '../local-record.ts'
import type { CliPaths } from '../paths.ts'

export type LocalServerRunOptions = {
  readonly paths: CliPaths
  readonly env: Readonly<Record<string, string | undefined>>
  readonly home: string
  readonly port: number
  /** Where the machine keeps its private keys first; `null` for files only. */
  readonly keychain: KeyStore | null
  readonly log: (line: string) => void
}

export type StartOptions = LocalServerRunOptions & {
  readonly browser: boolean
  /** Resolves when the person asks Wica to stop. */
  readonly stopped: Promise<void>
}

const NO_MODEL =
  'No model is configured for the local server: agents use the Test provider until you connect ' +
  'one in the settings, or start the server with WICA_MODEL_URL and WICA_MODEL set.'

/** A local server this process runs, with this machine connected to it. */
export type RunningLocalServer = {
  readonly record: LocalServerRecord
  /** This machine, connected to Wica, or `null` when it could not connect. */
  readonly machine: RunningMachine | null
  /** Stops the machine and Wica, and removes Wica's record. */
  readonly stop: () => Promise<void>
}

/**
 * Runs the local server, records it for the other commands, and connects this machine to it. The
 * caller checked that no local server runs.
 */
export async function runLocalServer(options: LocalServerRunOptions): Promise<RunningLocalServer> {
  const { paths, log } = options
  const settings = readLocalServerSettings(options.env)
  const { keychain } = options
  moveOldDatabase(paths.wicaDatabase, paths.oldWicaDatabase)
  const fresh = !existsSync(paths.wicaDatabase)
  mkdirSync(dirname(paths.wicaDatabase), { recursive: true, mode: 0o700 })
  const database = openWicaDatabase(paths.wicaDatabase)
  const launchToken = toBase64Url(randomBytes(32))
  const keys = join(dirname(paths.wicaDatabase), 'keys')
  // The secrets' master key stays in the system keychain, or in a file beside the database.
  const place = await masterKeyPlace(
    keychain,
    fileKeyStore(keys),
    join(keys, `${MASTER_KEY_ENTRY}.key`),
  )
  // The machine starts after the server it connects to.
  let offer: MachineOffer | null = null
  let machineId: string | null = null
  const wica = localServer({
    computer: {
      machine: () => machineId,
      view: () => offer?.view() ?? null,
      folder: (path) => offer?.folder(path) ?? null,
      openFolder: (path, write) => offer?.openFolder(path, write) ?? null,
      closeFolder: (path) => offer?.closeFolder(path) ?? null,
      setShell: (open) => offer?.setShell(open) ?? null,
    },
    db: database.db,
    files: join(dirname(paths.wicaDatabase), 'files'),
    launchToken,
    ...(settings.model ? { model: defaultModel(settings.model) } : {}),
    ...(settings.defaultChoice ? { instanceDefault: settings.defaultChoice } : {}),
    modelWays: settings.modelWays,
    connectorClients: settings.connectorClients,
    suites: SUITES,
    suite: settings.suite,
    web: settings.web,
    // `bun run dev:web` serves the interface from Expo's own origin; the server allows that page.
    ...(options.env.WICA_INTERFACE_URL ? { interfaceAddress: options.env.WICA_INTERFACE_URL } : {}),
    masterKey: localMasterKey(place.store, place.older),
    ...(settings.smtp ? { email: smtpSender(settings.smtp) } : {}),
  })
  const server = serveLoopback(wica.app, options.port)
  const record = { url: server.url, launchToken, pid: process.pid }
  const stopTicking = tickForever(wica.agents)
  const stopTidying = repeatForever(wica.tidyFiles, 3_600_000)
  const written = await writeLocalServer(paths.localServer, record)
  if (!written.ok) log(`Could not write ${paths.localServer}: wica acp will not find this server.`)
  if (!settings.model) log(NO_MODEL)
  if (typeof settings.web === 'string' && !existsSync(settings.web))
    log(`The web interface is not built in ${settings.web}.`)
  log(place.said)

  const machineOptions = {
    wica: server.url,
    statePath: paths.localMachineState,
    keysFolder: paths.machine.keys,
    keychain,
    suites: SUITES,
    env: options.env,
    home: options.home,
    ...terminalQuestions(),
    onSettingsFailure: (failure: Parameters<typeof settingsWriteFailure>[0]) =>
      log(settingsWriteFailure(failure)),
    // `wica acp` adds the editor's tools here while a session lasts (ADR 0017).
    attachPath: attachSocketPath(paths.localMachineState),
    onListenFailure: (failure: Parameters<typeof listenFailure>[0]) => log(listenFailure(failure)),
    onAttachFolderTightened: (folder: string, previousMode: number) =>
      log(attachFolderTightened(folder, previousMode)),
    onEvent: (event: Parameters<typeof connectionLine>[0]) => {
      if (event.type === 'connected') return log(connected)
      const line = connectionLine(event, 'the local server')
      if (line !== null) log(line)
    },
  }
  const policy = await readSettings(paths.machine.settings, options.home)
  const connected =
    policy.ok &&
    policy.value.folders.length === 0 &&
    policy.value.shell === null &&
    policy.value.localServers.length === 0
      ? `This computer is connected to the local server as a machine, but offers its agents nothing yet: open folders to them in Wica's settings, under Machines, or in ${paths.machine.settings}. See: wica help machine`
      : `This computer is connected to the local server as a machine, and offers its agents what ${paths.machine.settings} names.`
  // A new database knows no machine: the pairing with Wica it replaced is gone.
  if (fresh) await forgetLocalPairing(machineOptions)
  const session = await launchSession(record)
  const machine = session.ok
    ? await startLocalMachine({ ...machineOptions, cookie: session.value })
    : ({ ok: false, failure: session.failure } as const)
  if (!machine.ok) {
    const failure = machine.failure
    const why =
      failure._tag === 'WicaUnreachable' || failure._tag === 'LaunchRefused'
        ? `the local server refused its session (${failure._tag === 'LaunchRefused' ? `status ${failure.status}` : 'unreachable'})`
        : 'path' in failure || failure._tag === 'NotPaired'
          ? startFailure(failure as Parameters<typeof startFailure>[0])
          : pairingFailure(failure, server.url, paths.localMachineState)
    log(`This computer is not connected to the local server as a machine: ${why}`)
  }

  if (machine.ok) ({ offer, machineId } = machine.value)

  return {
    record,
    machine: machine.ok ? machine.value : null,
    async stop() {
      if (machine.ok) await machine.value.stop()
      stopTicking()
      stopTidying()
      await removeLocalServer(paths.localServer)
      await server.stop()
      database.close()
    },
  }
}

export async function start(options: StartOptions): Promise<number> {
  const { paths, log } = options
  const running = await runningLocalServer(paths.localServer)
  if (!running.ok) {
    log(`Could not read ${paths.localServer}: remove it if no wica start runs, then start again.`)
    return 1
  }
  if (running.value !== null) {
    log(
      `The local server already runs at ${running.value.url} (pid ${running.value.pid}). To open it: ${launchUrl(running.value)}`,
    )
    if (options.browser) await openBrowser(launchUrl(running.value))
    return 0
  }

  const wica = await runLocalServer(options)
  const address = launchUrl(wica.record)
  log(`The local server runs at ${wica.record.url}. To open it: ${address}`)
  if (options.browser && !(await openBrowser(address))) log('No browser could open.')

  await options.stopped
  await wica.stop()
  return 0
}
