// The local server of the command line, started from code for the browser checks: its database
// and its keys in a temporary folder, the keys in files rather than the system keychain, and the
// web build of the interface. A Wicamarade that names no model answers through the demonstration
// model, which streams the replies in Markdown the checks read; the composer still lists the Test
// provider's models. Nothing leaves this computer.

import { join } from 'node:path'
import { fileKeyStore } from '@workers-intelligence-commons/wica-machine'
import { defaultSuite, webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import {
  localMasterKey,
  localServer,
  openWicaDatabase,
  serveLoopback,
} from '../../../cli/src/local-server.ts'
import { demoModel } from '../e2e/demo-model.ts'

const LAUNCH_TOKEN = 'launch-token-of-the-browser-checks'

export type CheckServer = {
  readonly url: string
  /** The address that signs the browser in as the server's one person. */
  readonly launch: string
  readonly stop: () => Promise<void>
}

/** Starts the server on a free loopback port, keeping its files in `folder`. */
export function startCheckServer(folder: string, web: string): CheckServer {
  const database = openWicaDatabase(join(folder, 'wica.db'))
  const server = localServer({
    db: database.db,
    files: join(folder, 'files'),
    launchToken: LAUNCH_TOKEN,
    model: { id: 'demo', port: demoModel(15) },
    suites: webSuites,
    suite: defaultSuite,
    masterKey: localMasterKey(fileKeyStore(join(folder, 'keys'))),
    web,
  })
  const served = serveLoopback(server.app, 0)
  return {
    url: served.url,
    launch: `${served.url}/auth/launch?token=${LAUNCH_TOKEN}`,
    stop: async () => {
      await served.stop()
      database.close()
    },
  }
}
