// `wica login`, `wica pair` and `wica machine` as the person runs them against a server: a real
// one on the loopback, or something at the address that is not Wica, such as a proxy whose Wica
// is down. Keys stay in files of a temporary home, never in the system keychain.

import { afterEach, describe, expect, test } from 'bun:test'
import { stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { createWicaClient } from '@workers-intelligence-commons/wica-client'
import { type KeyStore, readState } from '@workers-intelligence-commons/wica-machine'
import { tokensFor, withTokens } from '@workers-intelligence-commons/wica-oauth-client'
import { login, machine, noBrowserHere, pair } from '../src/commands/remote.ts'
import { keychain, startLocalServer, type TestWica } from './fixtures.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function wica() {
  const started = await startLocalServer()
  cleanups.push(started.stop)
  return started
}

/** Something at an address that answers every request with `status` and `body`, not as Wica. */
function notWica(status: number, body: string, type = 'text/plain') {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: () => new Response(body, { status, headers: { 'content-type': type } }),
  })
  cleanups.push(async () => server.stop(true))
  return `http://127.0.0.1:${server.port}`
}

/** What a command printed, and a way to wait for a line. */
function screen() {
  const lines: string[] = []
  return {
    lines,
    log: (line: string) => lines.push(line),
    async waitFor(pattern: RegExp): Promise<RegExpExecArray> {
      for (let i = 0; i < 500; i++) {
        for (const line of lines) {
          const found = pattern.exec(line)
          if (found) return found
        }
        await Bun.sleep(10)
      }
      throw new Error(`nothing matched ${pattern}:\n${lines.join('\n')}`)
    },
  }
}

const never = new Promise<void>(() => {})

describe('wica login without a browser', () => {
  test("comes back to Wica's page that shows the code, which the person pastes", async () => {
    const h = await wica()
    const shown = screen()
    const pasted = Promise.withResolvers<string>()
    const signingIn = login({
      paths: h.paths,
      wica: h.url,
      browser: false,
      env: {},
      log: shown.log,
      stopped: never,
      read: () => pasted.promise,
    })
    // The person opens the address in a browser signed in to Wica, on any computer, and allows.
    const [, address] = await shown.waitFor(/^ {2}(http\S+)$/m)
    const consent = (await fetch(address!, { redirect: 'manual' })).headers.get('location')
    const request = new URL(consent ?? '', h.url).searchParams.get('request')
    const decided = await fetch(`${h.url}/oauth/requests/${request}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie: h.cookie },
      body: JSON.stringify({ approve: true }),
    })
    const page = new URL(((await decided.json()) as { redirect: string }).redirect)
    // The browser lands on the interface's page on Wica itself, never on this computer's loopback.
    expect(`${page.origin}${page.pathname}`).toBe(`${h.url}/sign-in/code`)
    pasted.resolve(page.searchParams.get('code') ?? '')

    expect(await signingIn).toBe(0)
    expect(shown.lines.at(-1)).toBe(
      `The command line is signed in to ${h.url}. Editors reach it with: wica acp --server ${h.url}`,
    )
    const tokens = await tokensFor(h.paths.credentials, h.url)
    if (tokens === null) throw new Error('no tokens were saved')
    const client = createWicaClient({
      url: h.url,
      ...withTokens(h.paths.credentials, h.url, tokens),
    })
    expect(await client.session()).toMatchObject({ ok: true, value: { kind: 'person' } })
  })

  test('over SSH, pastes a code without being asked to', async () => {
    const h = await wica()
    const shown = screen()
    const signingIn = login({
      paths: h.paths,
      wica: h.url,
      browser: true,
      env: { SSH_CONNECTION: '10.0.0.2 50000 10.0.0.1 22', DISPLAY: ':0' },
      log: shown.log,
      stopped: never,
      read: async () => '',
      openBrowser: async () => {
        throw new Error('no browser opens over SSH')
      },
    })
    expect(await signingIn).toBe(1)
    expect(shown.lines[0]).toBe(
      'No browser opens here (this is an SSH session): you will paste a code instead.',
    )
    expect(shown.lines.at(-1)).toBe(
      `No code was pasted, so the command line is not signed in to ${h.url}.`,
    )
  })

  test('pastes a code on Linux without a display, and opens a browser with one', () => {
    expect(noBrowserHere({}, 'linux')).toBe('this computer has no display')
    expect(noBrowserHere({ DISPLAY: ':0' }, 'linux')).toBeNull()
    expect(noBrowserHere({ WAYLAND_DISPLAY: 'wayland-0' }, 'linux')).toBeNull()
    expect(noBrowserHere({}, 'darwin')).toBeNull()
  })

  test('waits 10 minutes for the answer unless told otherwise', async () => {
    const h = await wica()
    const shown = screen()
    const stop = Promise.withResolvers<void>()
    const signingIn = login({
      paths: h.paths,
      wica: h.url,
      browser: true,
      env: { DISPLAY: ':0' },
      log: shown.log,
      stopped: stop.promise,
      openBrowser: async () => true,
    })
    await shown.waitFor(/^Waiting up to 10 minutes\. /m)
    stop.resolve()
    expect(await signingIn).toBe(1)
  })

  test('stops with a clear message when no answer comes in time', async () => {
    const h = await wica()
    const shown = screen()
    const code = await login({
      paths: h.paths,
      wica: h.url,
      browser: true,
      env: { DISPLAY: ':0' },
      log: shown.log,
      stopped: never,
      timeoutMs: 300,
      // A browser opens, and nobody ever allows the command line.
      openBrowser: async () => true,
    })
    expect(code).toBe(1)
    expect(shown.lines.at(-1)).toBe(
      `No answer came from the browser within 0 seconds, so the sign-in stopped. Run wica login ${h.url} again, or wica login ${h.url} --no-browser to allow it from a browser on another computer.`,
    )
    expect(await tokensFor(h.paths.credentials, h.url)).toBeNull()
  })
})

describe('an address that does not answer as Wica', () => {
  const answers = [
    ['a proxy whose Wica is down', 502, ''],
    ['a proxy that answers null', 502, 'null'],
    ['another web server', 404, '<!doctype html><title>Not found</title>'],
  ] as const

  for (const [what, status, body] of answers) {
    test(`login and pair say so for ${what}, with the address and no stack`, async () => {
      const h = await wica()
      const address = notWica(status, body)
      const shown = screen()
      const common = { paths: h.paths, wica: address, log: shown.log, stopped: never }
      expect(await login({ ...common, browser: false, env: {}, read: async () => '' })).toBe(1)
      expect(
        await pair({ ...common, machineName: 'm', browser: false, home: h.home, keychain: null }),
      ).toBe(1)
      expect(shown.lines).toEqual([
        `${address} answered the registration of the command line with status ${status}, which is not an answer of Wica: the server may be down, a proxy in front of it may not reach it, or the address may be wrong.`,
        `${address} answered the pairing request to /machines/suites with status ${status}, which is not an answer of Wica: the server may be down, a proxy in front of it may not reach it, or the address may be wrong.`,
      ])
    })
  }

  test('an address where nothing listens names the address and the next step', async () => {
    const h = await wica()
    const address = notWica(200, '')
    await cleanups.pop()!()
    const shown = screen()
    expect(
      await pair({
        paths: h.paths,
        wica: address,
        log: shown.log,
        stopped: never,
        machineName: 'm',
        browser: false,
        home: h.home,
        keychain: null,
      }),
    ).toBe(1)
    expect(shown.lines[0]).toMatch(
      new RegExp(
        `^Could not reach ${address} \\(.+\\)\\. Check the address and that the server runs, then run wica pair ${address} again\\.$`,
      ),
    )
  })
})

async function pairing(h: TestWica, stopped: Promise<void> = never) {
  const shown = screen()
  const paired = pair({
    paths: h.paths,
    wica: h.url,
    machineName: 'laptop',
    browser: false,
    home: h.home,
    keychain: null,
    log: shown.log,
    stopped,
  })
  const [, code] = await shown.waitFor(/^Approve the code (\S+) at: /)
  return { shown, paired, code: code! }
}
const approve = (h: TestWica, code: string) =>
  fetch(`${h.url}/machines/pairings/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: h.cookie },
    body: JSON.stringify({ code }),
  })

describe('wica pair', () => {
  test('says when the code expires, and on success where to say what the machine offers', async () => {
    const h = await wica()
    // A machine whose settings allow nothing asks about every request (ADR 0048).
    await writeFile(h.paths.machine.settings, '{}')
    const { shown, paired, code } = await pairing(h)
    expect(shown.lines[1]).toMatch(
      /^The code expires in 10 minutes, at \d\d:\d\d( [AP]M)?\. Ctrl-C stops the pairing\.$/,
    )
    expect((await approve(h, code)).status).toBe(200)
    expect(await paired).toBe(0)
    expect(shown.lines.slice(2)).toEqual([
      `This machine is paired with ${h.url}. Connect it with: wica machine`,
      `${h.paths.machine.settings} allows nothing yet, so this machine asks you on its terminal about each request from Wica, and refuses when no one is there to answer. Name there the "folders" it exposes, the account whose "shell" it opens, the "localServers" it runs and the "destinations" it sends HTTP requests to. For example: {"folders": ["~/projects"]}. See: wica help machine`,
    ])
  }, 20_000)

  test('keeps its key in the keychain when it answers, and otherwise in a file only the person reads', async () => {
    for (const answers of [true, false]) {
      const h = await wica()
      const system = keychain(answers)
      const shown = screen()
      const paired = pair({
        paths: h.paths,
        wica: h.url,
        machineName: 'laptop',
        browser: false,
        home: h.home,
        keychain: system as KeyStore,
        log: shown.log,
        stopped: never,
      })
      const [, code] = await shown.waitFor(/^Approve the code (\S+) at: /)
      expect((await approve(h, code!)).status).toBe(200)
      expect(await paired).toBe(0)
      const state = await readState(h.paths.machine.state)
      if (!state.ok || state.value === null) throw new Error('the pairing wrote no state')
      const { key } = state.value
      if (answers) {
        expect(key.store).toBe('keychain')
        expect(system.held.has(key.id)).toBe(true)
      } else {
        expect(key.store).toBe('file')
        const file = await stat(join(h.paths.machine.keys, `${key.id}.key`))
        expect((file.mode & 0o777).toString(8)).toBe('600')
      }
    }
  }, 20_000)

  test('stopped with Ctrl-C, its code can no longer be approved', async () => {
    const h = await wica()
    const stop = Promise.withResolvers<void>()
    const { shown, paired, code } = await pairing(h, stop.promise)
    stop.resolve()
    expect(await paired).toBe(1)
    expect(shown.lines.at(-1)).toBe(`The pairing stopped, and ${h.url} no longer accepts its code.`)
    expect((await approve(h, code)).status).toBe(410)
    expect(((await (await h.get('/machines')).json()) as { machines: unknown[] }).machines).toEqual(
      [],
    )
  })
})

async function pairOnce(h: TestWica) {
  const shown = screen()
  const { paired: done, code } = await (async () => {
    const p = pair({
      paths: h.paths,
      wica: h.url,
      machineName: 'laptop',
      browser: false,
      home: h.home,
      keychain: null,
      log: shown.log,
      stopped: never,
    })
    const [, c] = await shown.waitFor(/^Approve the code (\S+) at: /)
    return { paired: p, code: c! }
  })()
  await fetch(`${h.url}/machines/pairings/approve`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: h.cookie },
    body: JSON.stringify({ code }),
  })
  expect(await done).toBe(0)
}

describe('wica machine', () => {
  test('refuses a second copy while the first runs, and starts again once it stopped', async () => {
    const h = await wica()
    await pairOnce(h)
    const first = screen()
    const stop = Promise.withResolvers<void>()
    const running = machine({
      paths: h.paths,
      env: h.env,
      home: h.home,
      keychain: null,
      log: first.log,
      stopped: stop.promise,
    })
    await first.waitFor(/^Connected to /)
    expect(first.lines[0]).toBe(`Connected to ${h.url}.`)

    const second = screen()
    const common = { paths: h.paths, env: h.env, home: h.home, keychain: null }
    expect(await machine({ ...common, log: second.log, stopped: never })).toBe(1)
    expect(second.lines).toEqual([
      `wica machine already runs (pid ${process.pid}). Stop it first, or keep using it.`,
    ])
    // The first copy never heard of the second.
    expect(first.lines.filter((line) => line.startsWith('Disconnected'))).toEqual([])

    stop.resolve()
    expect(await running).toBe(0)
    const third = screen()
    const again = Promise.withResolvers<void>()
    const restarted = machine({ ...common, log: third.log, stopped: again.promise })
    await third.waitFor(/^Connected to /)
    again.resolve()
    expect(await restarted).toBe(0)
  }, 20_000)

  test('names the settings file and each of its problems', async () => {
    const h = await wica()
    await pairOnce(h)
    await writeFile(h.paths.machine.settings, '{"folders": ["project"], "confirm": ["delete"]}')
    const shown = screen()
    expect(
      await machine({
        paths: h.paths,
        env: h.env,
        home: h.home,
        keychain: null,
        log: shown.log,
        stopped: never,
      }),
    ).toBe(1)
    expect(shown.lines).toEqual([
      `${h.paths.machine.settings} is not valid: folders[0] must be absolute or start with ~/; confirm holds "delete", which is none of read, write, command, process, local-server, forward, program. Fix it, then start again.`,
    ])
  }, 20_000)
})
