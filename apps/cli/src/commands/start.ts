// `wica start`: the local hub, this machine connected to it, and the interface in the browser.
// A second start while a local hub runs only opens the browser on it.

import { existsSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'
import { tickForever } from '@workers-intelligence-commons/wica-hub'
import { defaultModel } from '@workers-intelligence-commons/wica-hub/platform/models'
import type { KeyStore } from '@workers-intelligence-commons/wica-machine'
import { randomBytes, toBase64Url } from '@workers-intelligence-commons/wica-machine/protocol'
import { openBrowser } from '../browser.ts'
import { readLocalHubSettings, SUITES } from '../config.ts'
import { forgetLocalPairing, startLocalMachine } from '../local-machine.ts'
import { localHub, missingModel, openHubDatabase, serveLoopback } from '../local-hub.ts'
import {
  launchSession,
  launchUrl,
  removeLocalHub,
  runningLocalHub,
  writeLocalHub,
} from '../local-record.ts'
import type { CliPaths } from '../paths.ts'

export type StartOptions = {
  readonly paths: CliPaths
  readonly env: Readonly<Record<string, string | undefined>>
  readonly home: string
  readonly port: number
  readonly browser: boolean
  /** Where the machine keeps its private keys first; `null` for files only. */
  readonly keychain: KeyStore | null
  readonly log: (line: string) => void
  /** Resolves when the person asks the hub to stop. */
  readonly stopped: Promise<void>
}

const NO_MODEL =
  'No model is configured for the local hub: start it with WICA_MODEL_URL and WICA_MODEL set.'

export async function start(options: StartOptions): Promise<number> {
  const { paths, log } = options
  const running = await runningLocalHub(paths.localHub)
  if (!running.ok) {
    log(`Could not read ${paths.localHub}.`)
    return 1
  }
  if (running.value !== null) {
    log(`The local hub already runs at ${running.value.url}.`)
    if (options.browser) await openBrowser(launchUrl(running.value))
    return 0
  }

  const settings = readLocalHubSettings(options.env)
  const { keychain } = options
  const fresh = !existsSync(paths.hubDatabase)
  mkdirSync(dirname(paths.hubDatabase), { recursive: true, mode: 0o700 })
  const database = openHubDatabase(paths.hubDatabase)
  const launchToken = toBase64Url(randomBytes(32))
  const hub = localHub({
    db: database.db,
    launchToken,
    model: settings.model ? defaultModel(settings.model) : missingModel(NO_MODEL),
    suites: SUITES,
    suite: settings.suite,
    web: settings.web,
  })
  const server = serveLoopback(hub.app, options.port)
  const record = { url: server.url, launchToken, pid: process.pid }
  const stopTicking = tickForever(hub.agents)
  const written = await writeLocalHub(paths.localHub, record)
  if (!written.ok) log(`Could not write ${paths.localHub}: wica acp will not find this hub.`)
  if (!settings.model) log(NO_MODEL)
  if (!existsSync(settings.web)) log(`The web interface is not built in ${settings.web}.`)

  const machineOptions = {
    hub: server.url,
    statePath: paths.localMachineState,
    keysFolder: paths.machine.keys,
    keychain,
    suites: SUITES,
    env: options.env,
    home: options.home,
  }
  // A new database knows no machine: the pairing with the hub it replaced is gone.
  if (fresh) await forgetLocalPairing(machineOptions)
  const session = await launchSession(record)
  const machine = session.ok
    ? await startLocalMachine({ ...machineOptions, cookie: session.value })
    : ({ ok: false, failure: session.failure } as const)
  if (!machine.ok) log(`This machine is not connected to the local hub: ${machine.failure._tag}.`)

  const address = launchUrl(record)
  log(`The local hub runs at ${server.url}. To open it: ${address}`)
  if (options.browser && !(await openBrowser(address))) log('No browser could open.')

  await options.stopped
  if (machine.ok) await machine.value.stop()
  stopTicking()
  await removeLocalHub(paths.localHub)
  await server.stop()
  database.close()
  return 0
}
