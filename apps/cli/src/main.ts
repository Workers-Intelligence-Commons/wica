#!/usr/bin/env bun
// The `wica` command. Every message goes to standard error, because `wica acp` speaks ACP on
// standard output.

import { homedir } from 'node:os'
import { systemKeychain } from '@workers-intelligence-commons/wica-machine'
import { acp } from './commands/acp.ts'
import { login, machine, pair } from './commands/remote.ts'
import { start } from './commands/start.ts'
import { COMMAND_HELP, readCommand, USAGE, UsageError, usageLine, VERSION } from './config.ts'
import { cliPaths } from './paths.ts'

const log = (line: string) => console.error(line)
const env = process.env
const home = homedir()
const paths = cliPaths(env, home)
const stopped = new Promise<void>((resolve) => {
  process.once('SIGINT', () => resolve())
  process.once('SIGTERM', () => resolve())
})

async function main(): Promise<number> {
  const command = readCommand(process.argv.slice(2))
  switch (command.name) {
    case 'start':
      return start({
        paths,
        env,
        home,
        port: command.port,
        browser: command.browser,
        keychain: systemKeychain(),
        log,
        stopped,
      })
    case 'acp':
      return acp({
        paths,
        wica: command.wica,
        log,
        local: { env, home, keychain: systemKeychain() },
      })
    case 'login':
      return login({ paths, wica: command.wica, browser: command.browser, env, log, stopped })
    case 'pair':
      return pair({ ...command, paths, home, log, stopped })
    case 'machine':
      return machine({ paths, env, home, log, stopped })
    case 'help':
      // Help goes to standard output, where a person pipes it to a pager.
      console.log(command.of === null ? USAGE : COMMAND_HELP[command.of])
      return 0
    case 'version':
      console.log(`wica ${VERSION}`)
      return 0
  }
}

try {
  process.exit(await main())
} catch (error) {
  if (!(error instanceof UsageError)) throw error
  log(usageLine(error))
  process.exit(2)
}
