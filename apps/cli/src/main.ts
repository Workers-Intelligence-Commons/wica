#!/usr/bin/env bun
// The `wica` command, which is also the program that runs one script of an agent in a process of its
// own (ADR 0076): that process loads the engine and nothing else of Wica.

import { SCRIPT_PROCESS } from './scripts.ts'

if (process.argv[2] === SCRIPT_PROCESS) {
  const { runScriptProcess } =
    await import('@workers-intelligence-commons/wica-core/scripts/process/child')
  await runScriptProcess()
} else await import('./program.ts')
