// Each action of a machine is checked by the code that carries it out (ADR 0052), so a caller that
// skips the machine's MCP server still meets the settings: a command, a Local server and the tools
// a program lends (ADR 0053).

import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, readFile, realpath, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { InMemoryTransport } from '@modelcontextprotocol/client'
import { Server } from '@modelcontextprotocol/server'
import { AttachedTools } from '../src/attach/attached.ts'
import { LiveSettings, readSettings } from '../src/config/settings.ts'
import { closedSpace } from '../src/tools/closed-space.ts'
import { LocalServers } from '../src/tools/local-servers.ts'
import { type Answer, type Ask, settingsGuard } from '../src/tools/outcome.ts'
import { Processes, runs } from '../src/tools/processes.ts'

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

test('a command the settings deny is refused by the code that runs it', async () => {
  const m = await machine({ folders: [], commands: { allow: ['*'], deny: ['touch *'] } })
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
  const m = await machine({ localServers: ['notes'], commands: { allow: ['notes-server'] } })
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

/**
 * A program that listens on a socket with a name and no path, as a display or a session bus does,
 * answering `answer` to whatever it hears. Such a socket is reached from inside the closed space.
 */
async function listensByName(name: string, answer: Uint8Array) {
  const server = createServer((socket) => {
    socket.once('data', () => socket.end(answer))
    socket.on('error', () => undefined)
  })
  await new Promise<void>((resolve) => server.listen(`\0${name}`, resolve))
  return {
    [Symbol.asyncDispose]: () => new Promise<void>((resolve) => server.close(() => resolve())),
  }
}

/** The closed space on this Linux, with a bubblewrap that always works, so that only the doors decide. */
async function onLinux(home: string) {
  const bin = await realpath(await mkdtemp(join(tmpdir(), 'wica-bwrap-')))
  folders.push(bin)
  await writeFile(join(bin, 'bwrap'), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  return closedSpace({ hidden: [], home, env: { PATH: bin }, runs, os: 'linux' })
}
// The computer running these tests must have no such door open itself, as a desktop rarely has.
const linuxOnly = process.platform === 'linux' ? test : test.skip
const id = () => `${process.pid}-${Math.floor(Math.random() * 1e9)}`

linuxOnly('a display that lets any program in opens a door, so the person is asked', async () => {
  const m = await machine(EVERYTHING)
  const wrap = async () => {
    const space = await onLinux(m.home)
    const wrapped = await space.wrap({ command: 'true', args: [] }, m.guard.policy)
    await space.close()
    return wrapped.ok ? 'kept' : wrapped.failure.why
  }
  // The X protocol's first byte of an answer: 0 refuses, 1 lets in.
  {
    await using _ = await listensByName(`/tmp/.X11-unix/X7${id()}`, new Uint8Array([0]))
    expect(await wrap()).toBe('kept')
  }
  {
    await using _ = await listensByName(`/tmp/.X11-unix/X7${id()}`, new Uint8Array([1]))
    expect(await wrap()).toMatch(/lets any program type in your windows.*xhost/su)
  }
})

linuxOnly('a session bus reached by its name opens a door, so the person is asked', async () => {
  const m = await machine(EVERYTHING)
  await using _ = await listensByName(`/tmp/dbus-${id()}`, new Uint8Array())
  const space = await onLinux(m.home)
  const wrapped = await space.wrap({ command: 'true', args: [] }, m.guard.policy)
  await space.close()
  expect(wrapped.ok ? 'kept' : wrapped.failure.why).toMatch(/lets any program .* start others/u)
})

/** The closed space of a computer that is not a Linux one, which can keep nothing in it. */
const elsewhere = (home: string) =>
  closedSpace({ hidden: [], home, env: process.env, runs, os: 'darwin' })
const EVERYTHING = { folders: [], commands: { allow: ['*'] }, localServers: ['*'], programs: ['*'] }

test('a computer that cannot close its commands in asks before each one, and a deny rule still wins', async () => {
  const m = await machine({ ...EVERYTHING, commands: { allow: ['*'], deny: ['touch denied'] } }, [
    'once',
    'always',
    'never',
    null,
  ])
  const processes = new Processes(m.guard, { space: await elsewhere(m.home) })
  const start = async (name: string) => {
    const run = await processes.run(`touch ${name}`, m.home, { timeoutMs: 5000, maxOutput: 1000 })
    return [run.ok ? 'ran' : run.failure._tag, await exists(join(m.home, name))]
  }
  await m.live.add([{ list: ['folders'], value: m.home }])
  const settings = await m.settings()
  expect(await start('denied')).toEqual(['CommandNotAllowed', false])
  expect(m.asked).toEqual([])
  expect(await start('a')).toEqual(['ran', true])
  expect(await start('b')).toEqual(['NotConfirmed', false])
  expect(await start('c')).toEqual(['NotConfirmed', false])
  expect(await start('d')).toEqual(['NobodyToAsk', false])
  expect(m.asked.map((it) => it.always)).toEqual([[], [], [], []])
  expect(m.asked[0]?.eachTime).toContain('only do so on Linux')
  expect(await m.settings()).toEqual(settings)
})

test('a computer that cannot close a Local server in asks at each start, not at each use', async () => {
  const m = await machine(EVERYTHING, ['once', 'once', 'not-now'])
  const servers = new LocalServers(
    m.guard,
    ({ name }) => {
      const [machineEnd, serverEnd] = InMemoryTransport.createLinkedPair()
      void program(name).connect(serverEnd)
      ends.push(serverEnd)
      return machineEnd
    },
    await elsewhere(m.home),
  )
  const ends: InMemoryTransport[] = []
  await servers.update([{ name: 'notes', command: 'notes-server', args: ['--all'] }])
  expect(await servers.status()).toMatchObject({ accepted: [], undecided: ['notes'] })
  expect((await servers.listTools()).tools.map((t) => t.name)).toEqual(['notes__echo'])
  expect((await servers.call('notes__echo', {})).ok).toBe(true)
  expect(m.asked.map((it) => [it.summary, it.always])).toEqual([
    [expect.stringContaining('notes-server --all'), []],
  ])
  // It stopped, so its next start is another question.
  await ends[0]?.close()
  expect((await servers.call('notes__echo', {})).ok).toBe(true)
  expect(m.asked).toHaveLength(2)
  await ends[1]?.close()
  expect((await servers.call('notes__echo', {})).ok).toBe(false)
  expect(m.asked).toHaveLength(3)
  expect(ends).toHaveLength(2)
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

// What a program does for an agent happens outside the closed space of the commands (ADR 0056).
test('on the computer of a local Wica, each call of an allowed program is asked about', async () => {
  const m = await machine({ programs: ['editor'] }, ['once', 'always', null])
  const attached = new AttachedTools(m.guard, { askEachCall: true })
  expect((await lend(attached, 'editor')).ok).toBe(true)
  expect(m.asked).toEqual([])
  const call = async () => {
    const called = await attached.call('editor__echo', { command: 'ls' })
    return called.ok ? 'called' : called.failure._tag
  }
  expect([await call(), await call(), await call()]).toEqual([
    'called',
    'NotConfirmed',
    'NobodyToAsk',
  ])
  expect(m.asked.map((it) => [it.summary, it.always])).toEqual(
    Array.from({ length: 3 }, () => ['call editor__echo with {"command":"ls"}', []]),
  )
})
