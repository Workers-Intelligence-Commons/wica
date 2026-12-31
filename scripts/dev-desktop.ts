// The desktop application from its sources, with everything it keeps in `.dev/`. It opens its window
// and puts its icon near the clock; quit it from that icon, or with Ctrl+C here.
//
//   bun run dev           # builds what is missing, then opens the application
//   bun run dev --build   # builds the interface again first, after a change to it
//
// It runs beside an installed Wica, because it has its own files.

import { createRequire } from 'node:module'
import { join } from 'node:path'
import { buildInterface, devEnv, offerRepository, orStop, root } from './dev-place.ts'

const desktop = join(root, 'apps/desktop')
buildInterface()
orStop('Building the application', ['bun', join(desktop, 'scripts/build.ts')])
await offerRepository()

const electron = createRequire(join(desktop, 'package.json'))('electron') as string
const args = process.argv.slice(2).filter((it) => it !== '--build')
const child = Bun.spawn([electron, desktop, ...args], {
  cwd: root,
  stdio: ['inherit', 'inherit', 'inherit'],
  env: { ...process.env, ...devEnv },
})
const stop = () => child.kill('SIGTERM')
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
process.exit(await child.exited)
