import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { isAbsolute, join } from 'node:path'
import { launchdStartup } from './launchd.ts'
import type { Run, Startup } from './port.ts'
import { systemdStartup } from './systemd.ts'
import { windowsStartup } from './windows.ts'

export type { Startup, StartupResult } from './port.ts'

const run: Run = (command, ...args) =>
  new Promise((resolve) => {
    execFile(command, args, { timeout: 30_000 }, (error, stdout, stderr) =>
      resolve({ ok: error === null, said: (stderr || stdout || error?.message || '').trim() }),
    )
  })

/** How this `wica` runs again: itself once built, or Bun with the entry of the sources. */
const thisProgram = (): string[] => {
  const entry = fileURLToPath(new URL('../main.ts', import.meta.url))
  return import.meta.url.includes('$bunfs') || import.meta.url.includes('~BUN')
    ? [process.execPath]
    : [process.execPath, entry]
}

/** What starts the connection with this computer, as its system does it. */
export function systemStartup(
  env: Readonly<Record<string, string | undefined>>,
  home: string,
  os: NodeJS.Platform = process.platform,
): Startup {
  const command = [...thisProgram(), 'machine']
  const kept: Record<string, string> = {}
  for (const name of ['XDG_CONFIG_HOME', 'XDG_STATE_HOME', 'WICA_KEYCHAIN']) {
    const value = env[name]
    if (value) kept[name] = value
  }
  if (os === 'win32') return windowsStartup({ command, run })
  if (os === 'darwin')
    return launchdStartup({ home, uid: process.getuid?.() ?? 0, command, env: kept, run })
  const config = env['XDG_CONFIG_HOME']
  return systemdStartup({
    config: config && isAbsolute(config) ? config : join(home, '.config'),
    command,
    env: kept,
    run,
  })
}
