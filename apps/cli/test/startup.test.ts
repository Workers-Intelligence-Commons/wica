// What starts the connection with a computer on Linux, against a systemd that only writes down what
// it is told. A real one is tried in `bun run e2e:docker`.

import { afterEach, expect, test } from 'bun:test'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Run } from '../src/startup/port.ts'
import { serviceFile, systemdStartup, UNIT } from '../src/startup/systemd.ts'
import { cleanAll, computer } from './fixtures.ts'

afterEach(cleanAll)

async function linux(fails: (command: string) => boolean = () => false) {
  const { home } = await computer()
  const ran: string[] = []
  const run: Run = async (...words) => {
    const command = words.join(' ')
    ran.push(command)
    return { ok: !fails(command), said: 'it said no' }
  }
  const command = ['/opt/my programs/wica', 'machine']
  const unit = join(home, 'systemd', 'user', UNIT)
  return { ran, unit, startup: systemdStartup({ config: home, command, env: {}, run }) }
}

test('writes one service of the person, starts it now, and removes it', async () => {
  const { ran, unit, startup } = await linux()
  expect(await startup.state()).toBe('off')
  expect(await startup.on()).toEqual({ ok: true, note: null })
  expect(await readFile(unit, 'utf8')).toContain('ExecStart="/opt/my programs/wica" "machine"\n')
  expect(ran).toContain(`systemctl --user enable ${UNIT}`)
  expect(ran).toContain(`systemctl --user restart ${UNIT}`)
  expect(await startup.state()).toBe('on')
  expect(await startup.off()).toEqual({ ok: true, note: null })
  expect(ran).toContain(`systemctl --user disable --now ${UNIT}`)
  expect(await startup.state()).toBe('off')
})

test('says what is missing for it to start before the person signs in', async () => {
  const { startup } = await linux((command) => command.startsWith('loginctl'))
  const done = await startup.on()
  expect(done.ok && done.note).toContain('sudo loginctl enable-linger')
})

test('says that nothing starts with a computer without systemd, and writes nothing', async () => {
  const { startup, unit } = await linux((command) => command.startsWith('systemctl'))
  expect(await startup.state()).toBe('unavailable')
  expect((await startup.on()).ok).toBe(false)
  expect(await Bun.file(unit).exists()).toBe(false)
})

test('gives each word and variable whole to systemd, which expands some of their letters', () => {
  const file = serviceFile(['/a "b"/wica', '$HOME', '100%'], { XDG_STATE_HOME: '/x "y" 5%' })
  expect(file).toContain('ExecStart="/a \\"b\\"/wica" "$$HOME" "100%%"\n')
  expect(file).toContain('Environment="XDG_STATE_HOME=/x \\"y\\" 5%%"\n')
})
