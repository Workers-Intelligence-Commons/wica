#!/usr/bin/env bun
// The `wica` command, which connects this computer to a Wica that runs elsewhere (ADR 0090). What a
// script reads goes to standard output, and everything else to standard error, because `wica acp`
// speaks ACP on standard output.

import { readState, systemKeychain } from '@workers-intelligence-commons/wica-machine'
import {
  editor,
  login,
  type Reached,
  reachSignedIn,
  terminalLanguage,
} from '@workers-intelligence-commons/wica-machine/programs'
import {
  type Computer,
  folders,
  homeOf,
  machine,
  pair,
  placeAt,
  startup,
  status,
} from './commands.ts'
import { type Command, readCommand, UsageError, usageLine, VERSION } from './config.ts'
import { line, say, speak, spoken } from './language/language.ts'
import { cliPaths } from './paths.ts'
import { systemStartup } from './startup/index.ts'

speak(terminalLanguage(process.env))
// The lines the machine writes in English change here, where the person reads them.
const log = (said: string) => console.error(line(said))
const print = (said: string) => console.log(said)
const { env } = process
const home = homeOf(env)
const computer: Computer = {
  paths: cliPaths(env, home),
  env,
  home,
  // `WICA_KEYCHAIN=file` keeps keys in files only, so that a trial writes nothing to the system
  // keychain.
  keychain: env['WICA_KEYCHAIN'] === 'file' ? null : systemKeychain(),
  startup: systemStartup(env, home),
}
/** Until the person or the system stops the command, which then ends what it began by itself. */
const untilStopped = () =>
  new Promise<void>((resolve) => {
    for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
      process.once(signal, () => resolve())
  })

/** Runs `what` with the Wica at `address`, or says why there is none. */
async function at(address: string, what: (server: string) => Promise<number>): Promise<number> {
  const place = await placeAt(address)
  if (place.ok) return what(place.value.server)
  log(place.why)
  return 1
}

/** The Wica an editor reaches: the one it names, or the one this computer is paired with. */
async function reach(address: string | null): Promise<Reached | string> {
  let wica: string
  if (address !== null) {
    const place = await placeAt(address)
    if (!place.ok) return place.why
    wica = place.value.server
  } else {
    const state = await readState(computer.paths.machine.state)
    if (!state.ok || state.value === null) return say('commands', 'noWicaForEditor')
    ;({ wica } = state.value)
  }
  const reached = await reachSignedIn(computer.paths, wica, {
    start: say('commands', 'editorStart'),
    pair: say('commands', 'editorPair', { wica }),
  })
  // The editor shows why it is refused.
  return typeof reached === 'string' ? line(reached) : reached
}

async function run(command: Command): Promise<number> {
  switch (command.name) {
    case 'screens': {
      if (!process.stdin.isTTY || !process.stdout.isTTY) {
        log(say('commands', 'needTerminal'))
        return status(computer, { json: false, print })
      }
      const { openScreens } = await import('./screens/index.ts')
      return openScreens(computer, untilStopped())
    }
    case 'pair':
      return at(command.address, (wica) =>
        pair(computer, { ...command, wica, log, stopped: untilStopped() }),
      )
    case 'machine':
      return machine(computer, { log, stopped: untilStopped() })
    case 'status':
      return status(computer, { json: command.json, print })
    case 'folders':
      return folders(computer, { change: command.change, log, print })
    case 'startup':
      return startup(computer, { on: command.on, log })
    case 'login':
      return at(command.address, (wica) =>
        login({
          wica,
          credentials: computer.paths.credentials,
          browser: command.browser,
          env,
          log,
          stopped: untilStopped(),
        }),
      )
    case 'acp':
      return editor({
        reach: () => reach(command.address),
        sessions: computer.paths.sessions,
        version: VERSION,
        language: spoken(),
        log,
      })
    case 'help':
      print(say('help', command.of ?? 'all'))
      return 0
    case 'version':
      print(`wica ${VERSION}`)
      return 0
  }
}

try {
  process.exit(await run(readCommand(process.argv.slice(2))))
} catch (error) {
  if (!(error instanceof UsageError)) throw error
  log(usageLine(error))
  process.exit(2)
}
