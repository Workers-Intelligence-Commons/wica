// The Wica on this computer as the engine runs it: its database, its server on the loopback, and
// this computer connected to it as a machine.

import { join } from 'node:path'
import { randomBytes, toBase64Url } from '@workers-intelligence-commons/wica-core/protocol'
import { repeatForever, tickForever } from '@workers-intelligence-commons/wica-core'
import {
  attachSocketPath,
  fileKeyStore,
  type MachineOffer,
  systemKeychain,
} from '@workers-intelligence-commons/wica-machine'
import {
  connectionLine,
  listenFailure,
  pairingFailure,
  settingsWriteFailure,
  startFailure,
  SUITES,
} from '@workers-intelligence-commons/wica-machine/programs'
import { desktopPaths } from '../paths.ts'
import { openDatabase } from './database.ts'
import {
  launchSession,
  launchUrl,
  removeLocalServer,
  runningLocalServer,
  writeLocalServer,
} from './local-record.ts'
import { forgetLocalPairing, startLocalMachine } from './local-machine.ts'
import {
  localMasterKey,
  localServer,
  MASTER_KEY_ENTRY,
  masterKeyPlace,
  moveOldDatabase,
  serveLoopback,
} from './local-server.ts'
import type { EngineConfig, EngineFailure } from './port.ts'
import type { Engine, EngineOutput } from './engine.ts'
import { localScripts, localTurnScripts } from './scripts.ts'

export async function runHere(
  config: EngineConfig & { readonly wica: { readonly kind: 'here'; readonly port: number } },
  out: EngineOutput,
): Promise<{ ok: true; value: Engine } | { ok: false; failure: EngineFailure }> {
  const paths = desktopPaths(config.env, config.home)
  const other = await runningLocalServer(paths.localServer)
  // The number of a process that is gone may belong to another program: only Wica answers there.
  if (other.ok && other.value !== null && (await launchSession(other.value)).ok)
    return { ok: false, failure: { _tag: 'OtherRuns', pid: other.value.pid } }
  moveOldDatabase(paths.database, paths.oldDatabase)
  const opened = await openDatabase({
    path: paths.database,
    migrations: config.files.migrations,
    copies: paths.copies,
  })
  if (!opened.ok) return opened
  const database = opened.value
  const keychain = config.keychain ? systemKeychain() : null
  const keys = paths.machine.keys
  // The secrets' master key stays in the system keychain, or in a file beside the database.
  const place = await masterKeyPlace(
    keychain,
    fileKeyStore(keys),
    join(keys, `${MASTER_KEY_ENTRY}.key`),
  )
  out.log(place.said)
  // The machine starts after the server it connects to.
  let offer: MachineOffer | null = null
  let machineId: string | null = null
  const launchToken = toBase64Url(randomBytes(32))
  /** Tells the application what the page of Wica just changed. */
  const told = async <T>(done: Promise<T> | null | undefined): Promise<T> => {
    const result = (await done) as T
    out.offer(offer?.view() ?? null)
    return result
  }
  const wica = localServer({
    computer: {
      machine: () => machineId,
      view: () => offer?.view() ?? null,
      folder: (path) => offer?.folder(path) ?? null,
      openFolder: (path, write) => (offer ? told(offer.openFolder(path, write)) : null),
      closeFolder: (path) => (offer ? told(offer.closeFolder(path)) : null),
      setShell: (open) => (offer ? told(offer.setShell(open)) : null),
    },
    db: database.db,
    files: paths.files,
    launchToken,
    suites: SUITES,
    web: config.files.web,
    // `bun run dev:web` serves the interface from Expo's own origin; the server allows that page.
    ...(config.env.WICA_INTERFACE_URL ? { interfaceAddress: config.env.WICA_INTERFACE_URL } : {}),
    masterKey: localMasterKey(place.store, place.older),
    scripts: localScripts(config.files.scripts),
    turnScripts: localTurnScripts(config.files.scripts),
  })
  // The page keeps its drafts under the address it was read at, so Wica keeps the port it had; one
  // that another program took meanwhile is left to it.
  const server = await serveLoopback(wica.app, config.wica.port).catch(() =>
    serveLoopback(wica.app, 0),
  )
  const record = { url: server.url, launchToken, pid: process.pid }
  const written = await writeLocalServer(paths.localServer, record)
  if (!written.ok)
    out.log(`Could not write ${paths.localServer}: wica acp will not find this Wica.`)
  out.ready({ launch: launchUrl(record), copy: database.copy })

  const machineOptions = {
    wica: server.url,
    statePath: paths.localMachineState,
    keysFolder: keys,
    keychain,
    suites: SUITES,
    env: config.env,
    home: config.home,
    ...(config.computerDriver ? { computerDriver: config.computerDriver } : {}),
    ...out.questions,
    notify: out.notify,
    onSettingsFailure: (failure: Parameters<typeof settingsWriteFailure>[0]) =>
      out.log(settingsWriteFailure(failure)),
    // `wica acp` adds the editor's tools here while a session lasts (ADR 0017).
    attachPath: attachSocketPath(paths.localMachineState),
    onListenFailure: (failure: Parameters<typeof listenFailure>[0]) =>
      out.log(listenFailure(failure)),
    onEvent: (event: Parameters<typeof connectionLine>[0]) => {
      const line = connectionLine(event, 'Wica')
      if (line !== null) out.log(line)
      if (event.type === 'connected') out.link({ state: 'connected' }, machineId)
      if (event.type === 'disconnected' || event.type === 'refused')
        out.link({ state: 'disconnected', why: line ?? '' }, machineId)
    },
  }
  // A new database knows no machine: the pairing with the one it replaced is gone.
  if (database.fresh) await forgetLocalPairing(machineOptions)
  const session = await launchSession(record)
  const machine = session.ok
    ? await startLocalMachine({ ...machineOptions, cookie: session.value })
    : ({ ok: false, failure: session.failure } as const)
  if (machine.ok) {
    ;({ offer, machineId } = machine.value)
    out.offer(offer.view())
    out.link({ state: 'connected' }, machineId)
  } else {
    const failure = machine.failure
    const why =
      failure._tag === 'LaunchRefused' || (failure._tag === 'WicaUnreachable' && !session.ok)
        ? 'Wica refused its own session'
        : 'path' in failure || failure._tag === 'NotPaired'
          ? startFailure(failure as Parameters<typeof startFailure>[0])
          : pairingFailure(
              failure as Parameters<typeof pairingFailure>[0],
              server.url,
              paths.localMachineState,
              'start Wica again',
            )
    out.link({ state: 'disconnected', why }, null)
    out.log(`This computer is not connected to its own Wica as a machine: ${why}`)
  }
  // The agents wake once this computer can answer them, so that what was missed finds it there.
  const stopTicking = tickForever(wica.agents)
  const stopTidying = repeatForever(wica.tidyFiles, 3_600_000)

  return {
    ok: true,
    value: {
      offer: () => offer,
      pair: () => undefined,
      async stop() {
        stopTicking()
        stopTidying()
        if (machine.ok) await machine.value.stop()
        await removeLocalServer(paths.localServer)
        await server.stop()
        database.close()
      },
    },
  }
}
