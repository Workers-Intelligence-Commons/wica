// Where the command line keeps its files: those every program of this computer shares, and what its
// own connection last said.

import { join } from 'node:path'
import {
  type ProgramPaths,
  programPaths,
} from '@workers-intelligence-commons/wica-machine/programs'

export type CliPaths = ProgramPaths & {
  /** How the connection of this computer stands, as the process that holds it last wrote. */
  readonly connection: string
}

export function cliPaths(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
): CliPaths {
  const paths = programPaths(env, home)
  return { ...paths, connection: join(paths.state, 'connection.json') }
}
