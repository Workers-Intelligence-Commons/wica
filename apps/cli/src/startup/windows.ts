// Windows: a task of the Task Scheduler, which starts when the person signs in.

import { say } from '../language/language.ts'
import type { Run, Startup } from './port.ts'

const TASK = 'Wica'

export function windowsStartup(options: {
  readonly command: readonly string[]
  readonly run: Run
}): Startup {
  const { run } = options
  const schtasks = (...args: string[]) => run('schtasks', ...args)
  return {
    state: async () => ((await schtasks('/Query', '/TN', TASK)).ok ? 'on' : 'off'),
    async on() {
      const command = options.command.map((word) => `"${word}"`).join(' ')
      const made = await schtasks('/Create', '/F', '/SC', 'ONLOGON', '/TN', TASK, '/TR', command)
      if (!made.ok) return { ok: false, why: `schtasks /Create: ${made.said}` }
      const started = await schtasks('/Run', '/TN', TASK)
      return started.ok
        ? { ok: true, note: say('commands', 'startsAtSignIn') }
        : { ok: false, why: `schtasks /Run: ${started.said}` }
    },
    async off() {
      await schtasks('/End', '/TN', TASK)
      const done = await schtasks('/Delete', '/F', '/TN', TASK)
      return done.ok
        ? { ok: true, note: null }
        : { ok: false, why: `schtasks /Delete: ${done.said}` }
    },
  }
}
