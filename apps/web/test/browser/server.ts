// The local server of the application, started from code for the browser checks: its database
// and its keys in a temporary folder, the keys in files rather than the system keychain, and the
// web build of the interface. A Wicamarade that names no model answers through the demonstration
// model, which streams the replies in Markdown the checks read; the composer still lists the Test
// provider's models. Nothing leaves this computer.

import { join } from 'node:path'
import { fileKeyStore } from '@workers-intelligence-commons/wica-machine'
import { webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { processScripts } from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'
import { openDatabase } from '../../../desktop/src/engine/database.ts'
import {
  localMasterKey,
  localServer,
  serveLoopback,
} from '../../../desktop/src/engine/local-server.ts'
import { demoModel } from '../e2e/demo-model.ts'

const LAUNCH_TOKEN = 'launch-token-of-the-browser-checks'

export type CheckServer = {
  readonly url: string
  /** The address that signs the browser in as the server's one person. */
  readonly launch: string
  readonly stop: () => Promise<void>
}

/** Starts the server on a free loopback port, keeping its files in `folder`. */
export async function startCheckServer(folder: string, web: string): Promise<CheckServer> {
  const opened = await openDatabase({
    path: join(folder, 'wica.db'),
    migrations: join(import.meta.dir, '../../../../packages/core/migrations/sqlite'),
    copies: join(folder, 'copies'),
  })
  if (!opened.ok) throw new Error(`the database did not open: ${opened.failure._tag}`)
  const database = opened.value
  const script = join(import.meta.dir, '../../../desktop/src/engine/script-process.ts')
  const server = localServer({
    db: database.db,
    files: join(folder, 'files'),
    launchToken: LAUNCH_TOKEN,
    model: { id: 'demo', port: demoModel(15) },
    suites: webSuites,
    masterKey: localMasterKey(fileKeyStore(join(folder, 'keys'))),
    scripts: processScripts({ start: () => startScriptProcess([process.execPath, script]) }),
    web,
  })
  const served = await serveLoopback(server.app, 0)
  return {
    url: served.url,
    launch: `${served.url}/auth/launch?token=${LAUNCH_TOKEN}`,
    stop: async () => {
      await served.stop()
      database.close()
    },
  }
}
