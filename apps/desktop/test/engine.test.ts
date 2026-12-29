// The engine as the application runs it, over the messages they exchange, in a temporary home: the
// Wica on this computer with this computer as its machine, and what it offers.

import { afterEach, expect, test } from 'bun:test'
import { access, mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Item } from '@workers-intelligence-commons/harness'
import { conversationStream, createWicaClient } from '@workers-intelligence-commons/wica-client'
import { withHeaders } from '@workers-intelligence-commons/wica-machine/programs'
import { launchSession, runningLocalServer } from '../src/engine/local-record.ts'
import type { FromEngine, OfferChange, ToEngine } from '../src/engine/port.ts'
import { runEngine } from '../src/engine/run.ts'
import { desktopPaths } from '../src/paths.ts'
import { migrations } from './fixtures.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function eventually<T>(read: () => T | Promise<T>): Promise<NonNullable<T>> {
  for (let i = 0; i < 400; i++) {
    const value = await read()
    if (value !== null && value !== undefined && value !== false) return value as NonNullable<T>
    await Bun.sleep(20)
  }
  throw new Error('it never happened')
}

async function computer() {
  const home = await realpath(await mkdtemp(join(tmpdir(), 'wica-engine-')))
  cleanups.push(() => rm(home, { recursive: true, force: true }))
  await mkdir(join(home, 'projects'))
  const env = { XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state') }
  return { home, env, paths: desktopPaths(env, home) }
}

/** An engine that runs the Wica of `at`, and what it says. */
function engine({ home, env }: Awaited<ReturnType<typeof computer>>, port = 0) {
  const said: FromEngine[] = []
  const heard: ((message: ToEngine) => void)[] = []
  const tell = (message: ToEngine) => heard.forEach((hear) => hear(message))
  const exited = Promise.withResolvers<void>()
  runEngine(
    { send: (message) => said.push(message), receive: (each) => void heard.push(each) },
    exited.resolve,
  )
  const files = { migrations, web: join(home, 'no-build'), scripts: [] }
  tell({
    t: 'start',
    config: {
      wica: { kind: 'here', port },
      home,
      env,
      keychain: false,
      computerDriver: null,
      files,
    },
  })
  const last = <K extends FromEngine['t']>(t: K) =>
    said.findLast((it): it is Extract<FromEngine, { t: K }> => it.t === t)
  const stop = async () => {
    tell({ t: 'stop' })
    await exited.promise
  }
  cleanups.push(stop)
  return {
    said,
    last,
    stop,
    connected: () =>
      eventually(() => {
        const link = last('link')
        return link?.link.state === 'connected' ? link.machineId : null
      }),
    async client() {
      const { launch } = await eventually(() => last('ready'))
      const { origin, searchParams } = new URL(launch ?? '')
      const session = await launchSession({
        url: origin,
        launchToken: searchParams.get('token') ?? '',
      })
      if (!session.ok) throw new Error('the launch failed')
      const signedIn = withHeaders({ cookie: session.value })
      return createWicaClient({ url: origin, ...signedIn })
    },
    async change(change: OfferChange) {
      const id = crypto.randomUUID()
      tell({ t: 'change', id, change })
      const done = await eventually(() => said.find((it) => it.t === 'changed' && it.id === id))
      return done.t === 'changed' ? done.problem : null
    },
  }
}

test('runs the Wica on this computer, with this computer in it, until it is stopped', async () => {
  const at = await computer()
  const running = engine(at)
  const machineId = await running.connected()
  const client = await running.client()
  await access(at.paths.database)
  const online = await eventually(async () => {
    const read = await client.machines()
    return read.ok
      ? read.value.machines
          .filter((it) => it.online)
          .map((it) => it.id)
          .join() || null
      : null
  })
  expect(online).toBe(machineId)

  // Without a model, a conversation is answered through the Test provider.
  const thread = await client.startConversation('Hello')
  if (!thread.ok) throw new Error('no conversation')
  await client.send(thread.value.id, { parts: [{ type: 'text', text: 'Hi' }] })
  const answer = await eventually(async () => {
    const read = await client.read(conversationStream(thread.value.id), null)
    if (!read.ok || read.value.kind !== 'reload') return null
    const items = read.value.entries.map((it) => (it.value as unknown as { item: Item }).item)
    return items.find((it) => it.kind === 'text')
  })
  expect(answer).toMatchObject({ text: expect.stringContaining('Test provider') })

  // A second engine finds the first, and leaves it alone.
  const second = engine(at)
  expect(await eventually(() => second.last('failed'))).toMatchObject({
    failure: { _tag: 'OtherRuns' },
  })

  await running.stop()
  expect(await runningLocalServer(at.paths.localServer)).toEqual({ ok: true, value: null })
  expect((await client.machines()).ok).toBe(false)
}, 30_000)

test('the person opens a folder and the shell from the page of Wica or of the application, and no program does', async () => {
  const at = await computer()
  const running = engine(at)
  await running.connected()
  const client = await running.client()
  const offer = async () => {
    const read = await client.machines()
    return read.ok ? read.value.thisComputer : null
  }
  expect(await offer()).toMatchObject({ shell: false, folders: [] })

  // A key with every right acts for the person everywhere else, but opens nothing here.
  const key = await client.createApiKey({ name: 'Script', rights: ['wica'] })
  if (!key.ok) throw new Error('no key')
  const { origin } = new URL(running.last('ready')?.launch ?? '')
  const program = createWicaClient({
    url: origin,
    ...withHeaders({ authorization: `Bearer ${key.value.token}` }),
  })
  expect((await program.openFolder(join(at.home, 'projects'), true)).ok).toBe(false)
  expect((await program.setTerminal(true)).ok).toBe(false)
  expect(await offer()).toMatchObject({ shell: false, folders: [] })

  expect((await client.openFolder('~/projects', false)).ok).toBe(true)
  const folder = join(at.home, 'projects')
  // The page of the application hears of it, and changes the same thing.
  expect(running.last('offer')?.offer).toMatchObject({ folders: [{ path: folder, write: false }] })
  expect(await running.change({ kind: 'open-folder', path: folder, write: true })).toBeNull()
  expect(await running.change({ kind: 'shell', open: true })).toBeNull()
  expect(await offer()).toMatchObject({ shell: true, folders: [{ path: folder, write: true }] })
  expect(await running.change({ kind: 'close-folder', path: folder })).toBeNull()
  // Wica keeps its own files closed, whoever asks.
  const own = await running.change({ kind: 'open-folder', path: at.paths.state, write: false })
  expect(own).toContain('never opened')
  expect(await offer()).toMatchObject({ folders: [] })
}, 30_000)

test('keeps its port, takes another when it is taken, and this computer connects again', async () => {
  const at = await computer()
  const first = engine(at)
  const machineId = await first.connected()
  const port = Number(new URL(first.last('ready')?.launch ?? '').port)
  await first.stop()

  const second = engine(at, port)
  expect(await second.connected()).toBe(machineId)
  expect(new URL(second.last('ready')?.launch ?? '').port).toBe(String(port))
  await second.stop()

  const other = Bun.serve({ hostname: '127.0.0.1', port, fetch: () => new Response('mine') })
  cleanups.push(async () => other.stop(true))
  const third = engine(at, port)
  expect(await third.connected()).toBe(machineId)
  expect(new URL(third.last('ready')?.launch ?? '').port).not.toBe(String(port))
}, 30_000)

test('starts after the record of a process that is gone, even when its number is taken', async () => {
  const at = await computer()
  await mkdir(at.paths.state, { recursive: true })
  await Bun.write(
    at.paths.localServer,
    JSON.stringify({ url: 'http://127.0.0.1:9', launchToken: 'old', pid: process.ppid }),
  )
  await engine(at).connected()
  expect(JSON.parse(await readFile(at.paths.localServer, 'utf8')).pid).toBe(process.pid)
}, 30_000)
