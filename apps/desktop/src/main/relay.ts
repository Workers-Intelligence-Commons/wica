// Runs a command of the application in Electron's own program as Node, with the terminal or the
// editor that asked for it.

import { spawn } from 'node:child_process'
import { app } from 'electron'

/** How to start the application again: an AppImage's own file, which outlives where it runs from. */
export const thisApplication = (): string[] => [
  process.env.APPIMAGE ?? process.execPath,
  ...(app.isPackaged ? [] : [app.getAppPath()]),
]

/** The exit code of `program` run with `args`. */
export function relayed(program: string, args: readonly string[]): Promise<number> {
  const child = spawn(process.execPath, [program, ...args], {
    stdio: 'inherit',
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      WICA_APPLICATION: JSON.stringify(thisApplication()),
    },
  })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => child.kill(signal))
  return new Promise((resolve) => {
    child.on('error', () => resolve(1))
    child.on('exit', (code) => resolve(code ?? 1))
  })
}
