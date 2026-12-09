// Where the command line keeps its files. The machine's own files follow ADR 0012; the local server
// and the command line's records sit beside them in `$XDG_STATE_HOME/wica/`.

import { dirname, join } from 'node:path'
import { type MachinePaths, machinePaths } from '@workers-intelligence-commons/wica-machine'

export type CliPaths = {
  /** The machine's settings, its state for a remote server, and its key folder. */
  readonly machine: MachinePaths
  /** The local server's SQLite database. */
  readonly wicaDatabase: string
  /** Where the database was before Wica was its only name (ADR 0025); moved once to `wicaDatabase`. */
  readonly oldWicaDatabase: string
  /** The state of this machine's pairing with the local server, apart from a remote pairing. */
  readonly localMachineState: string
  /** The address and launch token of the local server while it runs. */
  readonly localServer: string
  /** The credentials the command line holds for remote servers. */
  readonly credentials: string
  /** Which Wica conversation each editor session opened. */
  readonly sessions: string
  /** The process id of the running `wica machine`, so that a second copy refuses to start. */
  readonly machinePid: string
}

export function cliPaths(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): CliPaths {
  const machine = machinePaths(env, home)
  const state = dirname(machine.state)
  return {
    machine,
    wicaDatabase: join(state, 'wica.sqlite'),
    oldWicaDatabase: join(state, 'hub.sqlite'),
    localMachineState: join(state, 'local', 'state.json'),
    localServer: join(state, 'local-server.json'),
    credentials: join(state, 'credentials.json'),
    sessions: join(state, 'sessions.json'),
    machinePid: join(state, 'machine.pid'),
  }
}
