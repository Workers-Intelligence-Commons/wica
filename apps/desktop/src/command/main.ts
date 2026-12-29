// The process of a command, which the application starts for it: Electron's own program run as Node.
// What a person reads goes to standard error, because `wica acp` speaks ACP on standard output.

import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import { editor, login } from '@workers-intelligence-commons/wica-machine/programs'
import { desktopPaths } from '../paths.ts'
import { reach, readCommand, serverAt, USAGE } from './command.ts'

/** Set by the build from the version of the repository. */
declare const WICA_VERSION: string

const { env } = process
const log = (line: string) => console.error(line)
const paths = desktopPaths(env, env['HOME'] ?? homedir())

/** Starts the application as the person would, without a window. */
function startApplication() {
  const { ELECTRON_RUN_AS_NODE: _, WICA_APPLICATION: application, ...rest } = env
  const [program, ...args] = JSON.parse(application ?? '[]') as string[]
  if (program === undefined) return
  spawn(program, [...args, '--hidden'], { env: rest, detached: true, stdio: 'ignore' })
    .on('error', () => undefined)
    .unref()
}

async function run(): Promise<number> {
  const command = readCommand(process.argv.slice(2))
  if (command === null || 'mistake' in command) {
    log(command === null ? USAGE : command.mistake)
    return 2
  }
  switch (command.name) {
    case 'help':
      console.log(USAGE)
      return 0
    case 'version':
      console.log(`wica ${WICA_VERSION}`)
      return 0
    case 'acp':
      return editor({
        reach: () => reach(paths, command.address, startApplication),
        sessions: paths.sessions,
        version: WICA_VERSION,
        log,
      })
    case 'login': {
      const at = await serverAt(command.address)
      if ('why' in at) {
        log(at.why)
        return 1
      }
      return login({
        wica: at.server,
        credentials: paths.credentials,
        browser: command.browser,
        env,
        log,
        stopped: new Promise((resolve) => {
          process.once('SIGINT', () => resolve())
          process.once('SIGTERM', () => resolve())
        }),
      })
    }
  }
}

process.exit(await run())
