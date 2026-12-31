// `wica pair`, `wica machine` and what goes with them, as a script or a person runs them against a
// server: a real one on the loopback, or something at the address that is not Wica, such as a proxy
// whose Wica is down.

import { afterEach, describe, expect, test } from 'bun:test'
import { mkdir, stat, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { type KeyStore, readState } from '@workers-intelligence-commons/wica-machine'
import { defaultSuite } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { login } from '@workers-intelligence-commons/wica-machine/programs'
import { type Computer, folders, machine, pair, placeAt, startup, status } from '../src/commands.ts'
import {
  asked,
  cleanAll,
  cleanup,
  computer,
  eventually,
  fakeStartup,
  machines,
  never,
  screen,
  type TestWica,
  wica,
} from './fixtures.ts'

afterEach(cleanAll)

/** A keychain held in memory, which answers, or one that never does, as without a Secret Service. */
function keychain(answers: boolean): KeyStore & { held: Map<string, Uint8Array> } {
  const held = new Map<string, Uint8Array>()
  const down = {
    ok: false as const,
    failure: { _tag: 'KeyStoreUnavailable' as const, cause: 'no D-Bus' },
  }
  const done = { ok: true as const, value: undefined }
  return {
    kind: 'keychain',
    held,
    put: async (id, key) => (answers ? (held.set(id, key), done) : down),
    get: async (id) => (answers ? { ok: true, value: held.get(id) ?? null } : down),
    remove: async (id) => (answers ? (held.delete(id), done) : down),
  }
}

type PairOptions = Parameters<typeof pair>[1]

/** Starts a pairing, up to the code the person has to accept. */
async function pairing(on: Computer, h: TestWica, options: Partial<PairOptions> = {}) {
  const shown = screen()
  const paired = pair(on, {
    wica: h.url,
    machineName: 'laptop',
    folders: [],
    startup: false,
    browser: false,
    log: shown.log,
    stopped: never,
    ...options,
  })
  const [, code] = await shown.waitFor(/^Approve the code (\S+) at: /)
  return { shown, paired, code: code! }
}

async function pairOnce(on: Computer, h: TestWica, options: Partial<PairOptions> = {}) {
  const { shown, paired, code } = await pairing(on, h, options)
  expect((await h.approve(code)).status).toBe(200)
  expect(await paired).toBe(0)
  return shown
}

/** The connection as `wica machine` holds it, until `stop`. */
function connection(on: Computer) {
  const shown = screen()
  const stopping = Promise.withResolvers<void>()
  const ended = machine(on, { log: shown.log, stopped: stopping.promise })
  const stop = async () => {
    stopping.resolve()
    return ended
  }
  cleanup(stop)
  return { shown, stop, connected: () => shown.waitFor(/^Connected to /) }
}

describe('an address that does not answer as Wica', () => {
  const answers = [
    ['a proxy whose Wica is down', 502, ''],
    ['a proxy that answers null', 502, 'null'],
    ['another web server', 404, '<!doctype html><title>Not found</title>'],
  ] as const

  for (const [what, code, body] of answers)
    test(`is said to be none for ${what}, before anything starts`, async () => {
      const server = Bun.serve({
        hostname: '127.0.0.1',
        port: 0,
        fetch: () => new Response(body, { status: code }),
      })
      cleanup(() => server.stop(true))
      const address = `http://127.0.0.1:${server.port}`
      const found = await placeAt(address)
      expect(found.ok ? null : found.why).toStartWith(`${address} answers, but not as Wica: `)

      // A Wica that goes down between the two says it as well.
      const shown = screen()
      const on = await computer()
      const common = { wica: address, log: shown.log, stopped: never, browser: false }
      expect(
        await login({
          ...common,
          credentials: on.paths.credentials,
          env: {},
          read: async () => '',
        }),
      ).toBe(1)
      expect(await pair(on, { ...common, machineName: 'm', folders: [], startup: false })).toBe(1)
      expect(shown.lines).toHaveLength(2)
      for (const line of shown.lines)
        expect(line).toMatch(
          new RegExp(
            `^${address} answered .+ with status ${code}, which is not an answer of Wica: `,
          ),
        )
    })

  test('an address where nothing listens is named, with what to check', async () => {
    expect(await placeAt('http://127.0.0.1:1')).toEqual({
      ok: false,
      why: 'http://127.0.0.1:1 does not answer. Check the address, and that this computer is online.',
    })
    expect(await placeAt('my wica')).toMatchObject({ ok: false })
  })
})

describe('wica pair', () => {
  test('says when the code expires, and once paired what comes next', async () => {
    const h = await wica()
    const on = await computer()
    const { shown, paired, code } = await pairing(on, h)
    expect(shown.lines[1]).toMatch(
      /^The code expires in 10 minutes, at \d\d:\d\d( [AP]M)?\. Ctrl-C stops the pairing\.$/,
    )
    expect((await h.approve(code)).status).toBe(200)
    expect(await paired).toBe(0)
    expect(shown.lines.slice(2)).toEqual([
      'No folder is open to your Wicamarades yet. Open one with: wica folders add <path>',
      `This machine is paired with ${h.url}. Connect it with: wica machine`,
    ])
  }, 20_000)

  test('in one command, opens the folders given and starts with the computer', async () => {
    const h = await wica()
    const on = await computer({ startup: fakeStartup('off') })
    const { paired, code } = await pairing(on, h, {
      startup: true,
      folders: [
        { path: '~/projects', write: true },
        { path: join(on.home, 'letters'), write: false },
      ],
    })
    await h.approve(code)
    // No service runs in this test: the connection it would hold is held here.
    await eventually(async () => (await on.startup.state()) === 'on')
    const held = connection(on)
    await held.connected()
    expect(await paired).toBe(0)
    const printed = screen()
    expect(await status(on, { json: true, print: printed.log })).toBe(0)
    expect(JSON.parse(printed.lines[0] ?? '')).toEqual({
      state: 'connected',
      wica: h.url,
      startsWithComputer: true,
      folders: [
        { path: join(on.home, 'projects'), write: true },
        { path: join(on.home, 'letters'), write: false },
      ],
    })
  }, 30_000)

  test('a slip in a folder costs no code', async () => {
    const h = await wica()
    const on = await computer()
    const shown = screen()
    const code = await pair(on, {
      wica: h.url,
      machineName: 'laptop',
      folders: [{ path: '~/project', write: true }],
      startup: false,
      browser: false,
      log: shown.log,
      stopped: never,
    })
    expect(code).toBe(1)
    expect(shown.lines).toEqual([
      `~/project is not a folder of this computer. Did you mean ${join(on.home, 'projects')}?`,
    ])
    expect(await machines(h)).toEqual([])
  })

  test('keeps its key in the keychain when it answers, and otherwise in a file only the person reads', async () => {
    for (const answers of [true, false]) {
      const h = await wica()
      const system = keychain(answers)
      const on = await computer({ keychain: system })
      await pairOnce(on, h)
      const state = await readState(on.paths.machine.state)
      if (!state.ok || state.value === null) throw new Error('the pairing wrote no state')
      const { key } = state.value
      if (answers) {
        expect(key.store).toBe('keychain')
        expect(system.held.has(key.id)).toBe(true)
      } else {
        expect(key.store).toBe('file')
        const file = await stat(join(on.paths.machine.keys, `${key.id}.key`))
        expect((file.mode & 0o777).toString(8)).toBe('600')
      }
    }
  }, 20_000)

  test('stopped with Ctrl-C, its code can no longer be approved', async () => {
    const h = await wica()
    const stop = Promise.withResolvers<void>()
    const { shown, paired, code } = await pairing(await computer(), h, { stopped: stop.promise })
    stop.resolve()
    expect(await paired).toBe(1)
    expect(shown.lines.at(-1)).toBe(`The pairing stopped, and ${h.url} no longer accepts its code.`)
    expect((await h.approve(code)).status).toBe(410)
    expect(await machines(h)).toEqual([])
  })
})

describe('wica machine', () => {
  test('refuses a second copy while the first runs, and starts again once it stopped', async () => {
    const h = await wica()
    const on = await computer()
    await pairOnce(on, h)
    const first = connection(on)
    await first.connected()

    const second = screen()
    expect(await machine(on, { log: second.log, stopped: never })).toBe(1)
    expect(second.lines).toEqual([
      `This computer already holds its connection (pid ${process.pid}). Stop it first, or keep using it.`,
    ])
    // The first copy never heard of the second.
    expect(first.shown.lines.filter((line) => line.startsWith('Disconnected'))).toEqual([])

    expect(await first.stop()).toBe(0)
    await connection(on).connected()
  }, 20_000)

  test('starts after one that was killed, even one that had its own number', async () => {
    const h = await wica()
    const on = await computer()
    await pairOnce(on, h)
    await mkdir(dirname(on.paths.machinePid), { recursive: true })
    await writeFile(on.paths.machinePid, `${process.pid}\n`)
    await connection(on).connected()
  }, 20_000)

  test('takes a folder opened by another command at once', async () => {
    const h = await wica()
    const on = await computer()
    await pairOnce(on, h)
    await connection(on).connected()
    await writeFile(join(on.home, 'projects', 'plan.md'), 'sow the beans')
    const read = () => asked(h, 'read_file', { path: join(on.home, 'projects', 'plan.md') })
    expect(await read()).not.toBe('sow the beans')

    const printed = screen()
    const change = { do: 'add', path: '~/projects', write: false } as const
    expect(await folders(on, { change, log: printed.log, print: printed.log })).toBe(0)
    expect(printed.lines).toEqual([`${join(on.home, 'projects')} (read)`])
    await eventually(async () => (await read()) === 'sow the beans')
    const file = join(on.home, 'projects', 'new.md')
    expect(await asked(h, 'write_file', { path: file, content: 'x' })).toBe('ReadOnlyFolder')

    const remove = { do: 'remove', path: '~/projects' } as const
    expect(await folders(on, { change: remove, log: printed.log, print: printed.log })).toBe(0)
    expect(printed.lines.at(-1)).toStartWith('No folder is open')
    await eventually(async () => (await read()) !== 'sow the beans')
  }, 20_000)

  test('comes back by itself once the server it lost answers again', async () => {
    const h = await wica()
    const on = await computer()
    await pairOnce(on, h)
    const held = connection(on)
    await held.connected()
    await h.restart(defaultSuite)
    await held.shown.waitFor(/^Disconnected/)
    await eventually(
      async () => held.shown.lines.filter((line) => line.startsWith('Connected to ')).length === 2,
    )
    const printed = screen()
    expect(await status(on, { json: false, print: printed.log })).toBe(0)
    expect(printed.lines[0]).toBe(`Connected to ${h.url}.`)
  }, 40_000)

  test('names the settings file and each of its problems', async () => {
    const h = await wica()
    const on = await computer()
    await pairOnce(on, h)
    await folders(on, {
      change: { do: 'add', path: '~/projects', write: false },
      log: () => undefined,
      print: () => undefined,
    })
    await writeFile(on.paths.machine.settings, '{"folders": ["project"], "confirm": ["delete"]}')
    const shown = screen()
    expect(await machine(on, { log: shown.log, stopped: never })).toBe(1)
    expect(shown.lines).toEqual([
      `${on.paths.machine.settings} is not valid: folders[0] must be absolute or start with ~/; confirm holds "delete", which is none of read, write, command, process, local-server, forward, program. Fix it, then start again.`,
    ])
  }, 20_000)
})

describe('a computer that is connected to nothing', () => {
  test('says so, and starts nothing with the computer', async () => {
    const on = await computer({ startup: fakeStartup('off') })
    const shown = screen()
    expect(await status(on, { json: true, print: shown.log })).toBe(1)
    expect(JSON.parse(shown.lines[0] ?? '')).toEqual({
      state: 'unpaired',
      startsWithComputer: false,
      folders: [],
    })
    expect(await startup(on, { on: true, log: shown.log })).toBe(1)
    expect(await on.startup.state()).toBe('off')
  })
})
