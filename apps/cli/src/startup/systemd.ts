// Linux: a service of the person's own systemd, which needs no right over the computer. Lingering
// lets it run before they sign in and after they leave, as on a server.

import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import type { Run, Startup } from './port.ts'

export const UNIT = 'wica-machine.service'

/** A word of a systemd command line, quoted as systemd.syntax(7) and systemd.service(5) say. */
const quoted = (word: string) =>
  `"${word
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('%', '%%')
    .replaceAll('$', '$$$$')}"`

export const serviceFile = (
  command: readonly string[],
  env: Readonly<Record<string, string>>,
): string =>
  [
    '[Unit]',
    'Description=Connects this computer to its Wica',
    '',
    '[Service]',
    `ExecStart=${command.map(quoted).join(' ')}`,
    ...Object.entries(env).map(
      ([name, value]) =>
        `Environment="${`${name}=${value}`.replaceAll('\\', '\\\\').replaceAll('"', '\\"').replaceAll('%', '%%')}"`,
    ),
    'Restart=always',
    'RestartSec=5',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n')

export function systemdStartup(options: {
  /** The folder of the person's settings, such as `~/.config`. */
  readonly config: string
  readonly command: readonly string[]
  /** The variables the connection needs, which a service does not take from a terminal. */
  readonly env: Readonly<Record<string, string>>
  readonly run: Run
}): Startup {
  const { run } = options
  const unit = join(options.config, 'systemd', 'user', UNIT)
  const systemctl = (...args: string[]) => run('systemctl', '--user', ...args)
  const answers = async () => (await systemctl('show-environment')).ok
  return {
    async state() {
      if (!(await answers())) return 'unavailable'
      return existsSync(unit) && (await systemctl('is-enabled', UNIT)).ok ? 'on' : 'off'
    },
    async on() {
      if (!(await answers()))
        return {
          ok: false,
          why: 'No systemd of this account answers here, so nothing can start with the computer. Have "wica machine" started by what starts programs on it.',
        }
      try {
        await mkdir(dirname(unit), { recursive: true })
        await writeFile(unit, serviceFile(options.command, options.env))
      } catch (cause) {
        return { ok: false, why: `Could not write ${unit} (${(cause as Error).message}).` }
      }
      for (const step of [['daemon-reload'], ['enable', UNIT], ['restart', UNIT]]) {
        const done = await systemctl(...step)
        if (!done.ok) return { ok: false, why: `systemctl --user ${step.join(' ')}: ${done.said}` }
      }
      return (await run('loginctl', 'enable-linger')).ok
        ? { ok: true, note: null }
        : {
            ok: true,
            note: 'It starts when you sign in to this computer. For it to start with the computer, run: sudo loginctl enable-linger $USER',
          }
    },
    async off() {
      if (!existsSync(unit)) return { ok: true, note: null }
      // Lingering stays: other services of the person may rely on it.
      const done = await systemctl('disable', '--now', UNIT)
      if (!done.ok) return { ok: false, why: `systemctl --user disable: ${done.said}` }
      await rm(unit, { force: true })
      await systemctl('daemon-reload')
      return { ok: true, note: null }
    },
  }
}
