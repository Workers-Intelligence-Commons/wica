// Where the command line keeps its files. The machine's own files follow ADR 0012; the local hub
// and the command line's records sit beside them in `$XDG_STATE_HOME/wica/`.

import { dirname, join } from 'node:path'
import { type MachinePaths, machinePaths } from '@workers-intelligence-commons/wica-machine'

export type CliPaths = {
  /** The machine's settings, its state for a remote hub, and its key folder. */
  readonly machine: MachinePaths
  /** The local hub's SQLite database. */
  readonly hubDatabase: string
  /** The state of this machine's pairing with the local hub, apart from a remote pairing. */
  readonly localMachineState: string
  /** The address and launch token of the local hub while it runs. */
  readonly localHub: string
  /** The credentials the command line holds for remote hubs. */
  readonly credentials: string
  /** Which hub conversation each editor session opened. */
  readonly sessions: string
}

export function cliPaths(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): CliPaths {
  const machine = machinePaths(env, home)
  const state = dirname(machine.state)
  return {
    machine,
    hubDatabase: join(state, 'hub.sqlite'),
    localMachineState: join(state, 'local', 'state.json'),
    localHub: join(state, 'local-hub.json'),
    credentials: join(state, 'credentials.json'),
    sessions: join(state, 'sessions.json'),
  }
}
