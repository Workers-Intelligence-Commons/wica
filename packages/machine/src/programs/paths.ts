// Where the programs of this computer keep what they share: beside the machine's own files
// (ADR 0012), in the folder of Wica's state.

import { dirname, join } from 'node:path'
import { type MachinePaths, machinePaths } from '../config/paths.ts'

export type ProgramPaths = {
  /** The machine's settings, its state for the Wica it is paired with, and its key folder. */
  readonly machine: MachinePaths
  /** The folder of everything Wica keeps on this computer. */
  readonly state: string
  /** The credentials held for the Wica servers signed in to. */
  readonly credentials: string
  /** Which conversation each editor session opened. */
  readonly sessions: string
  /** The process that connects this computer to a Wica, so that a second one refuses to start. */
  readonly machinePid: string
}

export function programPaths(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): ProgramPaths {
  const machine = machinePaths(env, home)
  const state = dirname(machine.state)
  return {
    machine,
    state,
    credentials: join(state, 'credentials.json'),
    sessions: join(state, 'sessions.json'),
    machinePid: join(state, 'machine.pid'),
  }
}
