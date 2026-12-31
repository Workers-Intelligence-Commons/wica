// Where the application keeps its files: beside those of the machine and of the command line
// (ADR 0012), so that it opens the Wica the command line of earlier versions made (ADR 0091).

import { join } from 'node:path'
import {
  type ProgramPaths,
  programPaths,
} from '@workers-intelligence-commons/wica-machine/programs'

export type DesktopPaths = ProgramPaths & {
  /** The database of the Wica on this computer. */
  readonly database: string
  /** Where the database was before Wica was its only name (ADR 0025); moved once to `database`. */
  readonly oldDatabase: string
  /** The copies of the database made before a new version changed it. */
  readonly copies: string
  readonly files: string
  /** The state of this computer's pairing with its own Wica, apart from one with another. */
  readonly localMachineState: string
  /** The address and launch token of the Wica on this computer while it runs. */
  readonly localServer: string
  /** What the person chose in the application: which Wica, and how it starts. */
  readonly choices: string
  /** What the windows keep, such as cookies. */
  readonly windows: string
  /** Which notifications this computer showed, so that none comes twice. */
  readonly told: string
  readonly log: string
}

export function desktopPaths(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): DesktopPaths {
  const programs = programPaths(env, home)
  const { state } = programs
  return {
    ...programs,
    database: join(state, 'wica.sqlite'),
    oldDatabase: join(state, 'hub.sqlite'),
    copies: join(state, 'copies'),
    files: join(state, 'files'),
    localMachineState: join(state, 'local', 'state.json'),
    localServer: join(state, 'local-server.json'),
    choices: join(state, 'desktop', 'choices.json'),
    windows: join(state, 'desktop', 'windows'),
    told: join(state, 'desktop', 'told.json'),
    log: join(state, 'desktop', 'log.txt'),
  }
}
