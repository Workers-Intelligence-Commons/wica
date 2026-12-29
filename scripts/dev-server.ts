// The Wica of the desktop application without the application: its engine on a fixed port, for
// `bun run dev:web`, whose page calls it from another origin. Everything it keeps stays in `.dev/`,
// with the Wica of `bun run dev`, so only one of the two runs at a time.
//
//   bun run dev:server
//
// `WICA_INTERFACE_URL` says where the page is: the launch link leads there, and the server accepts
// that page with the person's cookie (ADR 0042).

import { homedir } from 'node:os'
import { join } from 'node:path'
import type { ToEngine } from '../apps/desktop/src/engine/port.ts'
import { runEngine } from '../apps/desktop/src/engine/run.ts'
import { buildInterface, devEnv, offerRepository, root, web } from './dev-place.ts'

const port = Number(process.env['PORT'] ?? '3000')
buildInterface()
await offerRepository()

const taken = await fetch(`http://127.0.0.1:${port}/`, { signal: AbortSignal.timeout(1500) }).then(
  () => true,
  () => false,
)
if (taken) {
  console.error(`Port ${port} is taken. Stop what holds it, or run with PORT=3001.`)
  process.exit(1)
}

let tell: (message: ToEngine) => void = () => undefined
runEngine(
  {
    receive: (each) => (tell = each),
    send(message) {
      if (message.t === 'log') console.log(message.line)
      if (message.t === 'ready') console.log(`\nOpen ${message.launch}\n`)
      // Nobody answers here: open what your agents need in the settings of this computer.
      if (message.t === 'question') tell({ t: 'answer', id: message.question.id, answer: null })
      if (message.t === 'failed') {
        console.error(`Wica did not start: ${message.failure._tag}.`)
        process.exit(1)
      }
    },
  },
  () => process.exit(0),
)
tell({
  t: 'start',
  config: {
    wica: { kind: 'here', port },
    home: homedir(),
    env: {
      ...devEnv,
      WICA_INTERFACE_URL: process.env['WICA_INTERFACE_URL'] ?? 'http://localhost:8081',
    },
    keychain: false,
    computerDriver: null,
    files: {
      migrations: join(root, 'packages/core/migrations/sqlite'),
      web,
      scripts: [process.execPath, join(root, 'apps/desktop/src/engine/script-process.ts')],
    },
  },
})
const stop = () => tell({ t: 'stop' })
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
