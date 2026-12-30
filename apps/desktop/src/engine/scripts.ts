// How the engine starts the process of a script of an agent (ADR 0076). In the application it is
// Electron's own program, which runs as Node when this variable says so.

import {
  processScripts,
  type Scripts,
} from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'
import { turnScripts } from '@workers-intelligence-commons/wica-core/scripts/process/turns'

const AS_NODE = { ELECTRON_RUN_AS_NODE: '1' }

/** Starts each script with `command`. */
export const localScripts = (command: readonly string[]): Scripts =>
  processScripts({
    start: () => startScriptProcess(command, AS_NODE),
  })

/** The scripts agents call their tools from (ADR 0104), run by the same program. */
export const localTurnScripts = (command: readonly string[]) => turnScripts(command, AS_NODE)
