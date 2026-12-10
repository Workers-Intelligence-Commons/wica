// Wica on this computer, to try the interface in a browser: a server of its own, a database file
// that keeps what you do between runs, and the demonstration model, which answers without a key.
// Nothing leaves the computer and no provider is called.
//
//   bun run dev                # in the repository, or `bun run dev` in apps/web
//   bun run dev --reset        # erase the database first, and start from a new Wica
//   bun run dev --build        # rebuild the interface even when dist/ is there
//
// The address it prints signs you in. Rebuild the interface after changing it with
// `bun run build` in apps/web, or `bun run dev --build` to rebuild as it starts.

import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { startDemoWica } from '../test/e2e/wica.ts'

const here = dirname(fileURLToPath(import.meta.url))
const web = join(here, '..')
const dist = join(web, 'dist')
/** Where this dev Wica keeps what the person does, outside git and outside the tests' folders. */
const database = join(web, '..', '..', '.dev', 'wica.db')
const args = new Set(process.argv.slice(2))

if (args.has('--reset') && existsSync(database)) {
  rmSync(database)
  console.log(`Erased ${database}`)
}

if (args.has('--build') || !existsSync(join(dist, 'index.html'))) {
  console.log('Building the interface…')
  const built = Bun.spawnSync(['bun', 'run', 'build'], { cwd: web, stdout: 'inherit' })
  if (built.exitCode !== 0) {
    console.error('The build failed, so there is no interface to serve.')
    process.exit(built.exitCode ?? 1)
  }
}

mkdirSync(dirname(database), { recursive: true })

/** The port the person asked for, else 3000, else any free one when that is taken. */
async function start(port: number) {
  try {
    return await startDemoWica('single-person', port, { file: database })
  } catch (error) {
    if (port === 0) throw error
    console.log(`Port ${port} is taken, taking another one.`)
    return startDemoWica('single-person', 0, { file: database })
  }
}

const wica = await start(Number(process.env['PORT'] ?? 3000))

console.log(`
Wica is running.

  Open ${wica.launch}

  The database  ${database}
  The model     the demonstration one, which answers without a key
  To start over bun run dev --reset

Ctrl+C stops it.
`)

process.once('SIGINT', () => {
  void wica.stop().then(() => process.exit(0))
})
process.once('SIGTERM', () => {
  void wica.stop().then(() => process.exit(0))
})
