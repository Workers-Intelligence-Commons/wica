// `wica start` as the person runs it, in a temporary home: the local server with its record, this
// machine connected to it, a second start that finds the running server, and the stop.

import { afterEach, expect, test } from 'bun:test'
import { access, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Item } from '@workers-intelligence-commons/harness'
import { conversationStream, createWicaClient } from '@workers-intelligence-commons/wica-client'
import { runLocalServer, start } from '../src/commands/start.ts'
import { withHeaders } from '@workers-intelligence-commons/wica-oauth-client'
import { launchSession, runningLocalServer } from '../src/local-record.ts'
import { cliPaths } from '../src/paths.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function eventually<T>(read: () => Promise<T>, done: (value: T) => boolean): Promise<T> {
  for (let i = 0; i < 200; i++) {
    const value = await read()
    if (done(value)) return value
    await Bun.sleep(20)
  }
  throw new Error('it never happened')
}

test('runs the local server and this machine until it is stopped', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wica-start-'))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const env = {
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_STATE_HOME: join(home, 'state'),
    WICA_WEB: join(home, 'no-build'),
  }
  const paths = cliPaths(env, home)
  await mkdir(join(home, 'config', 'wica'), { recursive: true })
  await writeFile(paths.machine.settings, JSON.stringify({ folders: [home] }))
  const lines: string[] = []
  const { promise: stopped, resolve: stop } = Promise.withResolvers<void>()
  const options = {
    paths,
    env,
    home,
    port: 0,
    browser: false,
    keychain: null,
    log: (line: string) => lines.push(line),
  }
  const running = start({ ...options, stopped })

  const record = await eventually(
    async () => {
      const found = await runningLocalServer(paths.localServer)
      return found.ok ? found.value : null
    },
    (found) => found !== null,
  )
  expect(record!.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  await access(paths.wicaDatabase)
  const session = await launchSession(record!)
  if (!session.ok) throw new Error('the launch failed')
  const client = createWicaClient({ url: record!.url, ...withHeaders({ cookie: session.value }) })

  const machines = await eventually(
    async () =>
      (await (
        await fetch(`${record!.url}/machines`, { headers: { cookie: session.value } })
      ).json()) as { machines: { online: boolean }[] },
    (found) => found.machines.some((m) => m.online),
  )
  expect(machines.machines).toHaveLength(1)

  // Without a model, a conversation answers through the Test provider, and the start says how to
  // set one.
  expect(lines.some((line) => line.includes('WICA_MODEL_URL'))).toBe(true)
  const thread = await client.startConversation('Hello')
  if (!thread.ok) throw new Error('no thread')
  await client.send(thread.value.id, { parts: [{ type: 'text', text: 'Hi' }] })
  const answered = await eventually(
    async () => {
      const read = await client.read(conversationStream(thread.value.id), null)
      return read.ok && read.value.kind === 'reload'
        ? read.value.entries.map((e) => (e.value as unknown as { item: Item }).item)
        : []
    },
    (items) => items.some((i) => i.kind === 'text'),
  )
  expect(answered.find((i) => i.kind === 'text')).toMatchObject({
    text: expect.stringContaining('Test provider'),
  })

  // The start says that this computer is connected, and where the secrets' key is kept.
  expect(lines).toContain(
    `This computer is connected to the local server as a machine, and offers its agents what ${paths.machine.settings} names.`,
  )
  expect(lines.some((line) => line.includes('which only you can read'))).toBe(true)

  // A second start finds Wica that runs, and gives the address that opens it signed in again.
  expect(await start({ ...options, stopped: Promise.resolve() })).toBe(0)
  expect(lines.at(-1)).toBe(
    `The local server already runs at ${record!.url} (pid ${process.pid}). To open it: ${record!.url}/auth/launch?token=${encodeURIComponent(record!.launchToken)}`,
  )

  stop()
  expect(await running).toBe(0)
  expect(await runningLocalServer(paths.localServer)).toEqual({ ok: true, value: null })
  expect(fetch(`${record!.url}/health`)).rejects.toThrow()
})

test('the person opens a folder and the terminal of this computer from the page, and no program does', async () => {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'wica-open-')))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, 'projects'))
  const env = {
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_STATE_HOME: join(home, 'state'),
    WICA_WEB: join(home, 'no-build'),
  }
  const paths = cliPaths(env, home)
  const wica = await runLocalServer({ paths, env, home, port: 0, keychain: null, log: () => {} })
  cleanups.push(() => wica.stop())
  const session = await launchSession(wica.record)
  if (!session.ok) throw new Error('the launch failed')
  const client = createWicaClient({
    url: wica.record.url,
    ...withHeaders({ cookie: session.value }),
  })
  const offer = async () => {
    const read = await client.machines()
    return read.ok ? read.value.thisComputer : null
  }
  expect(await offer()).toMatchObject({ shell: false, folders: [] })

  // A key with every right acts for the person everywhere else, but opens nothing here.
  const key = await client.createApiKey({ name: 'Script', rights: ['wica'] })
  if (!key.ok) throw new Error('no key')
  const program = createWicaClient({
    url: wica.record.url,
    ...withHeaders({ authorization: `Bearer ${key.value.token}` }),
  })
  expect((await program.openFolder(join(home, 'projects'), true)).ok).toBe(false)
  expect((await program.setTerminal(true)).ok).toBe(false)
  expect(await offer()).toMatchObject({ shell: false, folders: [] })

  expect((await client.openFolder('~/projects', false)).ok).toBe(true)
  expect((await client.setTerminal(true)).ok).toBe(true)
  expect(await offer()).toMatchObject({
    shell: true,
    folders: [{ path: join(home, 'projects'), write: false }],
  })
  expect((await client.closeFolder('~/projects')).ok).toBe(true)
  expect((await client.setTerminal(false)).ok).toBe(true)
  expect(await offer()).toMatchObject({ shell: false, folders: [] })
})

/** A port no one listens on now. */
function freePort(): number {
  const probe = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response() })
  const { port } = probe
  probe.stop(true)
  return port as number
}

test('after a restart on another port, this computer connects to the local server again', async () => {
  const home = await mkdtemp(join(tmpdir(), 'wica-restart-'))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  const env = {
    XDG_CONFIG_HOME: join(home, 'config'),
    XDG_STATE_HOME: join(home, 'state'),
    WICA_WEB: join(home, 'no-build'),
  }
  const paths = cliPaths(env, home)
  const lines: string[] = []
  const run = async (port: number) => {
    const { promise: stopped, resolve: stop } = Promise.withResolvers<void>()
    const running = start({
      paths,
      env,
      home,
      port,
      browser: false,
      keychain: null,
      log: (line: string) => lines.push(line),
      stopped,
    })
    const record = await eventually(
      async () => {
        const found = await runningLocalServer(paths.localServer)
        return found.ok ? found.value : null
      },
      (found) => found !== null,
    )
    const session = await launchSession(record!)
    if (!session.ok) throw new Error('the launch failed')
    const machines = await eventually(
      async () =>
        (await (
          await fetch(`${record!.url}/machines`, { headers: { cookie: session.value } })
        ).json()) as { machines: { online: boolean }[] },
      (found) => found.machines.some((m) => m.online),
    )
    stop()
    expect(await running).toBe(0)
    return machines.machines
  }
  const first = freePort()
  let second = freePort()
  while (second === first) second = freePort()
  expect(await run(first)).toHaveLength(1)
  // The same machine, from the same database, is online again behind the new port.
  expect(await run(second)).toEqual([expect.objectContaining({ online: true })])
  // Without settings, the start says what the machine offers and where to change it.
  expect(lines).toContain(
    `This computer is connected to the local server as a machine, but offers its agents nothing yet: open folders to them in Wica's settings, under Machines, or in ${paths.machine.settings}. See: wica help machine`,
  )
}, 30_000)
