// How the engine starts the process of a script of an agent (ADR 0076). In the application it is
// Electron's own program, which runs as Node when this variable says so.

import {
  processScripts,
  type Scripts,
} from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'

/** Starts each script with `command`. */
export const localScripts = (command: readonly string[]): Scripts =>
  processScripts({
    start: () => startScriptProcess(command, { ELECTRON_RUN_AS_NODE: '1' }),
  })
