// The real Wica on this computer, as `wica start` runs it: its own server, this computer connected
// to it as a machine, and the interface, all from the command line's own code. Everything it
// keeps stays in `.dev/`, so a try never touches the Wica you really use, and `bun run dev:reset`
// starts over.
//
//   bun run dev               # the whole thing, in the browser
//   bun run dev:server        # the same, without opening a browser, for `bun run dev:web`
//   bun run dev --no-browser  # the same as dev:server
//
// `bun run dev:web` serves the interface from Expo's development server, with fast refresh, and
// calls this server: the page names it in `<meta name="wica-server">`, and this server allows that
// page's origin with the person's cookie (ADR 0042).

import { existsSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dir, '..')
const dev = join(root, '.dev')
const dist = join(root, 'apps/web/dist')
const port = process.env['PORT'] ?? '3000'
const args = process.argv.slice(2)

/** Where `bun run dev:web` serves the interface, which this server lets call it. */
const webDev = process.env['WICA_INTERFACE_URL'] ?? 'http://127.0.0.1:8081'

if (!args.includes('--no-build') && !existsSync(join(dist, 'index.html'))) {
  console.log('Building the interface…')
  const built = Bun.spawnSync(['bun', 'run', '--cwd', 'apps/web', 'build'], {
    cwd: root,
    stdout: 'inherit',
  })
  if (built.exitCode !== 0) {
    console.error('The build failed, so the interface has nothing to serve.')
    process.exit(built.exitCode ?? 1)
  }
}

/**
 * What this computer offers the agents of the development Wica, the first time: the repository,
 * read and written, and no command. A person trying Wica would grant the folder they work in, and
 * the shell stays closed until the file says otherwise.
 */
const settings = join(dev, 'config', 'wica', 'settings.json')
if (!existsSync(settings)) {
  await Bun.write(
    settings,
    `${JSON.stringify(
      {
        folders: [{ path: root, readOnly: false }],
        commands: { allow: [], deny: [] },
        confirm: [],
        localServers: [],
      },
      null,
      2,
    )}\n`,
  )
  console.log(`This computer offers ${root} to your agents. Commands stay closed: ${settings}.`)
}

const child = Bun.spawn(
  ['bun', join(root, 'apps/cli/src/main.ts'), 'start', '--port', port, ...args],
  {
    cwd: root,
    stdio: ['inherit', 'inherit', 'inherit'],
    env: {
      ...process.env,
      // The command line keeps its state and its settings here, never in the person's folders.
      XDG_STATE_HOME: join(dev, 'state'),
      XDG_CONFIG_HOME: join(dev, 'config'),
      XDG_DATA_HOME: join(dev, 'data'),
      // The secrets' key goes in a file beside the database: no development run writes to the
      // system keychain.
      WICA_KEYCHAIN: 'file',
      WICA_WEB: dist,
      WICA_INTERFACE_URL: webDev,
    },
  },
)

const stop = () => child.kill('SIGTERM')
process.once('SIGINT', stop)
process.once('SIGTERM', stop)
process.exit(await child.exited)
