// How `wica` starts itself as the process of a script (ADR 0076).

import { fileURLToPath } from 'node:url'
import { processScripts } from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'
import { embedded } from './embedded.ts'

/** The first argument that makes `wica` the process of one script; no one types it. */
export const SCRIPT_PROCESS = 'run-one-script'

/** The compiled `wica` starts itself; from the sources, Bun starts the entry again. */
const command = () =>
  embedded === null
    ? [process.execPath, fileURLToPath(new URL('./main.ts', import.meta.url)), SCRIPT_PROCESS]
    : [process.execPath, SCRIPT_PROCESS]

export const localScripts = () => processScripts({ start: () => startScriptProcess(command()) })
