// The scripts an agent writes in its turn to call its tools (ADR 0104), on Bun and Node: the harness
// runs them, each in a process of the same program as the scripts of checks.

import { readFileSync } from 'node:fs'
import type { ScriptMode } from '@workers-intelligence-commons/harness'
import { processScripts } from '@workers-intelligence-commons/harness/script/node'
import { engineFile } from './engine.ts'
import { neededBy } from './start.ts'

/** What tells the program that it runs a script of the harness. */
export const OF_TURN = 'turn'

/** Starts each script with `command`, which runs `child.ts`; `needed` is what it needs to start. */
export function turnScripts(
  command: readonly string[],
  needed: Readonly<Record<string, string>> = {},
): ScriptMode {
  // The process of the harness watches its own time from a second thread, which Node refuses to a
  // program without permissions unless it is told.
  const [program = '', ...args] = command.flatMap((part) =>
    part === '--permission' ? [part, '--allow-worker'] : [part],
  )
  return processScripts({
    child: { command: program, args: [...args, OF_TURN], env: neededBy(needed) },
    wasm: readFileSync(engineFile),
  })
}
