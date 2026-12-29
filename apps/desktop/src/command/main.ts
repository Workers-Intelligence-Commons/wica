// The process of a command, which the application starts for it: Electron's own program run as Node.
// What a person reads goes to standard error, because `wica acp` speaks ACP on standard output.

import { spawn } from 'node:child_process'
import { homedir } from 'node:os'
import {
  editor,
  lineIn,
  login,
  terminalLanguage,
} from '@workers-intelligence-commons/wica-machine/programs'
import { say, speak, spoken } from '../language.ts'
import { desktopPaths } from '../paths.ts'
import { reach, readCommand, serverAt } from './command.ts'

/** Set by the build from the version of the repository. */
declare const WICA_VERSION: string

const { env } = process
speak(terminalLanguage(env))
const log = (line: string) => console.error(lineIn(spoken(), line))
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
    log(command === null ? say('desktop', 'usage') : command.mistake)
    return 2
  }
  switch (command.name) {
    case 'help':
      console.log(say('desktop', 'usage'))
      return 0
    case 'version':
      console.log(`wica ${WICA_VERSION}`)
      return 0
    case 'acp':
      return editor({
        reach: async () => {
          const reached = await reach(paths, command.address, startApplication)
          // The editor shows why it is refused.
          return typeof reached === 'string' ? lineIn(spoken(), reached) : reached
        },
        sessions: paths.sessions,
        version: WICA_VERSION,
        language: spoken(),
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
