// Each action of a machine is checked by the code that carries it out (ADR 0052), so a caller that
// skips the machine's MCP server still meets the settings: a command, a Local server and the tools
// a program lends (ADR 0053).

import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import { Server } from '@modelcontextprotocol/server'
import { AttachedTools } from '../src/attach/attached.ts'
import { LiveSettings, readSettings } from '../src/config/settings.ts'
import { LocalServers } from '../src/tools/local-servers.ts'
import { type Answer, type Ask, settingsGuard } from '../src/tools/outcome.ts'
import { Processes, runningAccount } from '../src/tools/processes.ts'

const folders: string[] = []
afterAll(async () => {
  for (const folder of folders) await rm(folder, { recursive: true, force: true })
})

/** A home whose settings.json holds `settings`, and the guard of a machine whose person gives `answers`. */
async function machine(settings: Record<string, unknown>, answers: (Answer | null)[] = []) {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'wica-checks-')))
  folders.push(home)
  const path = join(home, 'settings.json')
  await writeFile(path, JSON.stringify(settings))
  const read = await readSettings(path, home)
  if (!read.ok) throw new Error(`the settings did not read: ${read.failure._tag}`)
  const live = new LiveSettings(path, home, read.value)
  const asked: Parameters<Ask>[0][] = []
  const guard = settingsGuard(live, {
    ask: async (question) => {
      asked.push(question)
      return answers.shift() ?? null
    },
    confirm: async () => true,
  })
  return {
    home,
    guard,
    live,
    asked,
    settings: async () => JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>,
  }
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  )

test('a command is refused under an account the settings do not name, by the code that runs it', async () => {
  const m = await machine({ folders: [], shell: 'another-account' })
  await writeFile(join(m.home, 'keep'), '')
  const processes = new Processes(m.guard)
  const run = await processes.run('touch ran', m.home, { timeoutMs: 5000, maxOutput: 1000 })
  expect(run.ok ? null : run.failure._tag).toBe('CommandNotAllowed')
  const started = await processes.start('touch started', m.home)
  expect(started.ok ? null : started.failure._tag).toBe('CommandNotAllowed')
  await Bun.sleep(100)
  expect(await exists(join(m.home, 'ran'))).toBe(false)
  expect(await exists(join(m.home, 'started'))).toBe(false)
  expect(processes.list()).toEqual([])
  expect(m.asked).toEqual([])
})

test('a denied Local server is never started, even once the settings deny it after it was allowed', async () => {
  const m = await machine({ localServers: ['notes'], shell: runningAccount() })
  const opened: string[] = []
  const servers = new LocalServers(m.guard, (config) => {
    opened.push(config.name)
    throw new Error('the test starts no server')
  })
  await servers.update([{ name: 'notes', command: 'notes-server', args: [] }])
  // A rule the person adds while the machine runs, as an "always refuse" answer does.
  const added = await m.live.add([{ list: ['deniedLocalServers'], value: 'notes' }])
  expect(added.ok).toBe(true)
  const listed = await servers.listTools()
  expect(listed.tools).toEqual([])
  expect(listed.refused.map((r) => r.name)).toEqual(['notes'])
  const called = await servers.call('notes__read', {})
  expect(called.ok ? null : called.failure._tag).toBe('LocalServerNotAllowed')
  expect(opened).toEqual([])
})

test("a command does not receive Wica's own variables, some of which hold its passwords", async () => {
  const m = await machine({ shell: runningAccount() })
  await m.live.add([{ list: ['folders'], value: m.home }])
  process.env.WICA_CHECKED = 'the-password'
  try {
    const ran = await new Processes(m.guard).run('env', m.home, { timeoutMs: 5000, maxOutput: 1e5 })
    expect(ran.ok && ran.value).toContain('PATH=')
    expect(ran.ok && ran.value).not.toContain('the-password')
  } finally {
    delete process.env.WICA_CHECKED
  }
})

/** A program that lends one tool, `echo`, under the name `name`. */
function program(name: string): Server {
  const server = new Server({ name, version: '0.0.0' }, { capabilities: { tools: {} } })
  server.setRequestHandler('tools/list', async () => ({
    tools: [{ name: 'echo', inputSchema: { type: 'object' } }],
  }))
  server.setRequestHandler('tools/call', async () => ({
    content: [{ type: 'text', text: 'echoed' }],
  }))
  return server
}

async function lend(attached: AttachedTools, name: string) {
  const [machineEnd, programEnd] = InMemoryTransport.createLinkedPair()
  const server = program(name)
  await server.connect(programEnd)
  return attached.attach(machineEnd)
}

test('a denied program lends no tool', async () => {
  const m = await machine({ programs: ['editor'], deniedPrograms: ['editor'] })
  const attached = new AttachedTools(m.guard)
  const attachment = await lend(attached, 'editor')
  expect(attachment.ok ? null : attachment.failure._tag).toBe('ProgramNotAllowed')
  expect((await attached.listTools()).tools).toEqual([])
  const called = await attached.call('editor__echo', {})
  expect(called.ok).toBe(false)
  expect(m.asked).toEqual([])
})

test('a program the settings do not decide makes the machine ask, and "always" adds it to the allowed programs', async () => {
  const m = await machine({}, ['always'])
  const attached = new AttachedTools(m.guard)
  const attachment = await lend(attached, 'editor')
  expect(attachment.ok).toBe(true)
  expect(m.asked).toEqual([
    {
      action: 'program',
      summary: expect.stringContaining('editor'),
      always: [{ list: ['programs'], value: 'editor' }],
      never: [{ list: ['deniedPrograms'], value: 'editor' }],
    },
  ])
  expect(await m.settings()).toEqual({ programs: ['editor'] })
  expect((await attached.listTools()).tools.map((t) => t.name)).toEqual(['editor__echo'])
  // The rule now allows it: a second connection of the same program is not asked about.
  expect((await lend(attached, 'editor')).ok).toBe(true)
  expect(m.asked.length).toBe(1)
})

test('a program the person refuses this time lends no tool', async () => {
  const m = await machine({}, ['not-now'])
  const attached = new AttachedTools(m.guard)
  const attachment = await lend(attached, 'editor')
  expect(attachment.ok ? null : attachment.failure._tag).toBe('ProgramNotAllowed')
  expect((await attached.listTools()).tools).toEqual([])
  expect(await m.settings()).toEqual({})
})
