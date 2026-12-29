// Where a development Wica keeps everything: in `.dev/`, so that a try never touches the Wica you
// really use, and `bun run dev:reset` starts over.

import { existsSync } from 'node:fs'
import { join } from 'node:path'

export const root = join(import.meta.dir, '..')
export const dev = join(root, '.dev')
export const web = join(root, 'apps/web/dist')

/** The variables that keep a Wica in `.dev/`. */
export const devEnv = {
  XDG_STATE_HOME: join(dev, 'state'),
  XDG_CONFIG_HOME: join(dev, 'config'),
  XDG_DATA_HOME: join(dev, 'data'),
  // The secrets' key goes in a file beside the database: no development run writes to the system
  // keychain.
  WICA_KEYCHAIN: 'file',
}

/** Runs `command` at the root of the repository, and ends this program when it fails. */
export function orStop(what: string, command: string[]): void {
  console.log(`${what}…`)
  const ran = Bun.spawnSync(command, { cwd: root, stdout: 'inherit', stderr: 'inherit' })
  if (ran.exitCode === 0) return
  console.error(`${what} failed.`)
  process.exit(ran.exitCode ?? 1)
}

/** Builds the interface when it was never built, or when `--build` asks for it again. */
export function buildInterface(): void {
  if (process.argv.includes('--build') || !existsSync(join(web, 'index.html')))
    orStop('Building the interface', ['bun', 'run', '--cwd', 'apps/web', 'build'])
}

/**
 * What this computer offers the agents of the development Wica, the first time: the repository,
 * read and written, and no command. A person trying Wica would grant the folder they work in, and
 * the shell stays closed until they open it.
 */
export async function offerRepository(): Promise<void> {
  const settings = join(dev, 'config', 'wica', 'settings.json')
  if (existsSync(settings)) return
  const offered = { folders: [{ path: root, readOnly: false }] }
  await Bun.write(settings, `${JSON.stringify(offered, null, 2)}\n`)
  console.log(`This computer offers ${root} to your agents. Commands stay closed: ${settings}.`)
}
