// macOS: an agent of launchd, which starts when the person signs in.

import { existsSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { say } from '../language/language.ts'
import type { Run, Startup } from './port.ts'

const LABEL = 'org.workers-intelligence-commons.wica'

const escaped = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')

export const agentFile = (
  command: readonly string[],
  env: Readonly<Record<string, string>>,
): string => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>${command.map((word) => `<string>${escaped(word)}</string>`).join('')}</array>
  <key>EnvironmentVariables</key>
  <dict>${Object.entries(env)
    .map(([name, value]) => `<key>${escaped(name)}</key><string>${escaped(value)}</string>`)
    .join('')}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
</dict>
</plist>
`

export function launchdStartup(options: {
  readonly home: string
  readonly uid: number
  readonly command: readonly string[]
  readonly env: Readonly<Record<string, string>>
  readonly run: Run
}): Startup {
  const { run } = options
  const file = join(options.home, 'Library', 'LaunchAgents', `${LABEL}.plist`)
  const domain = `gui/${options.uid}`
  return {
    state: async () => (existsSync(file) ? 'on' : 'off'),
    async on() {
      try {
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, agentFile(options.command, options.env))
      } catch (cause) {
        return {
          ok: false,
          why: say('commands', 'notWritten', { path: file, cause: (cause as Error).message }),
        }
      }
      // One already loaded keeps the file it was loaded from until it leaves.
      await run('launchctl', 'bootout', `${domain}/${LABEL}`)
      const done = await run('launchctl', 'bootstrap', domain, file)
      return done.ok
        ? { ok: true, note: say('commands', 'startsAtSignIn') }
        : { ok: false, why: `launchctl bootstrap: ${done.said}` }
    },
    async off() {
      await run('launchctl', 'bootout', `${domain}/${LABEL}`)
      await rm(file, { force: true })
      return { ok: true, note: null }
    },
  }
}
