// Runs a command of the application in Electron's own program as Node, with the terminal or the
// editor that asked for it.

import { spawn } from 'node:child_process'
import { app } from 'electron'

/** How to start the application again: an AppImage's own file, which outlives where it runs from. */
export const thisApplication = (): string[] => [
  process.env.APPIMAGE ?? process.execPath,
  ...(app.isPackaged ? [] : [app.getAppPath()]),
]

/**
 * Takes out of `env` what an AppImage added for itself, which the programs that agents start would
 * otherwise find in place of the system's.
 */
export function withoutAppImage(env: NodeJS.ProcessEnv): void {
  const { APPDIR: own } = env
  if (!own) return
  for (const name of ['PATH', 'XDG_DATA_DIRS', 'LD_LIBRARY_PATH', 'GSETTINGS_SCHEMA_DIR']) {
    const kept = env[name]?.split(':').filter((it) => it !== '' && !it.startsWith(own))
    if (kept?.length) env[name] = kept.join(':')
    else delete env[name]
  }
}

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
