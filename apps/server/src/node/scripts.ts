// The engine of the agents' scripts on this server (ADR 0076): a process for each run, started from
// the program built beside this one.

import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { processScripts } from '@workers-intelligence-commons/wica-core/platform/scripts'
import { startScriptProcess } from '@workers-intelligence-commons/wica-core/scripts/process'
import { turnScripts } from '@workers-intelligence-commons/wica-core/scripts/process/turns'

/**
 * Runs the built program `script-process.js` on Node, which lets it read its own folder and refuses
 * it every other file, every process and every thread.
 */
export const onNode = (node: string, program: string): readonly string[] => [
  node,
  '--permission',
  `--allow-fs-read=${dirname(program)}`,
  program,
]

/** The sources run on Bun, which has no such refusals. */
const command = () =>
  import.meta.url.endsWith('.ts')
    ? [process.execPath, fileURLToPath(new URL('./script-process.ts', import.meta.url))]
    : onNode(process.execPath, fileURLToPath(new URL('./script-process.js', import.meta.url)))

export const nodeScripts = () => processScripts({ start: () => startScriptProcess(command()) })

/** The scripts agents call their tools from (ADR 0104), run by the same program. */
export const nodeTurnScripts = () => turnScripts(command())
