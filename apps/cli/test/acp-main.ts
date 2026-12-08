// `wica acp` as the command line runs it, with keys kept in files only, so that a test never
// writes to the system keychain of the computer that runs it.

import { homedir } from 'node:os'
import { acp } from '../src/commands/acp.ts'
import { cliPaths } from '../src/paths.ts'

const env = process.env
const home = homedir()
process.exit(
  await acp({
    paths: cliPaths(env, home),
    wica: null,
    log: (line) => console.error(line),
    local: { env, home, keychain: null },
  }),
)
