// The local server as the browser and this machine reach it: the launch token, the web build behind
// Wica, and the machine that pairs with Wica and connects.

import { fakeSmtp } from '../../../packages/core/test/email/fake-smtp.ts'
import { connect } from 'node:net'
import { afterEach, describe, expect, test } from 'bun:test'
import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { callTool, reply } from '@workers-intelligence-commons/testing'
import { fileKeyStore, readState } from '@workers-intelligence-commons/wica-machine'
import { webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { forgetLocalPairing, startLocalMachine } from '../src/engine/local-machine.ts'
import { launchSession, writeLocalServer } from '../src/engine/local-record.ts'
import { stat } from 'node:fs/promises'
import {
  localMasterKey,
  MASTER_KEY_ENTRY,
  masterKeyPlace,
  moveOldDatabase,
  OLD_MASTER_KEY_ENTRY,
} from '../src/engine/local-server.ts'
import { keychain, startLocalServer, type TestWica } from './fixtures.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function wica(options: Parameters<typeof startLocalServer>[0] = {}) {
  const started = await startLocalServer(options)
  cleanups.push(started.stop)
  return started
}

describe('the launch token', () => {
  test('signs the browser in as the one person, and nothing else does', async () => {
    const h = await wica()
    expect(new URL(h.url).hostname).toBe('127.0.0.1')

    const session = await (await h.get('/auth/session')).json()
    expect(session).toMatchObject({ principal: { kind: 'person', personId: 'local' } })
    expect((await h.get('/auth/session', {})).status).toBe(401)

    const wrong = await launchSession({ url: h.url, launchToken: 'not-the-token' })
    expect(wrong).toEqual({ ok: false, failure: { _tag: 'LaunchRefused', status: 401 } })
  })
})

describe('email', () => {
  test('carries notifications once the person set their email server, and only then', async () => {
    const smtp = await fakeSmtp({ security: 'none' })
    cleanups.push(smtp.close)
    const h = await wica()
    const channels = async () =>
      (
        (await (await h.get('/api/settings/notification-channels')).json()) as {
          channels: string[]
        }
      ).channels
    expect(await channels()).not.toContain('email')
    const saved = await h.client().setEmail({
      from: 'ada@example.org',
      host: smtp.host,
      port: smtp.port,
      security: 'none',
    })
    expect(saved.ok).toBe(true)
    expect(await channels()).toContain('email')
  })
})

describe('the web build', () => {
  test('is served behind Wica, with its index for the addresses of the interface', async () => {
    const web = await mkdtemp(join(tmpdir(), 'wica-web-'))
    cleanups.push(() => rm(web, { recursive: true, force: true }))
    await mkdir(join(web, 'assets'))
    await writeFile(join(web, 'index.html'), '<!doctype html><title>Wica</title>')
    await writeFile(join(web, 'assets', 'app.js'), 'console.log(1)')
    const h = await wica({ web })

    expect(await (await h.get('/assets/app.js')).text()).toBe('console.log(1)')
    expect(await (await h.get('/agents/some-agent')).text()).toContain('<title>Wica</title>')
    expect(await (await h.get('/')).text()).toContain('<title>Wica</title>')
    expect(await (await h.get('/..%2f..%2f..%2f..%2fetc%2fpasswd')).text()).toContain(
      '<title>Wica</title>',
    )
    // Wica answers its own addresses first.
    expect(await (await h.get('/auth/session')).json()).toMatchObject({
      principal: { kind: 'person' },
    })
  })

  test('says how to build it when it is missing', async () => {
    const h = await wica({ web: join(tmpdir(), 'wica-no-such-build') })
    const answer = await h.get('/')
    expect(answer.status).toBe(404)
    expect(await answer.text()).toContain('apps/web build')
  })
})

async function startMachine(h: TestWica) {
  const started = await startLocalMachine({
    wica: h.url,
    cookie: h.cookie,
    statePath: h.paths.localMachineState,
    keysFolder: h.paths.machine.keys,
    keychain: null,
    suites: webSuites,
    env: h.env,
    home: h.home,
  })
  if (!started.ok) throw new Error(`the machine did not start: ${started.failure._tag}`)
  cleanups.push(started.value.stop)
  return started.value
}

const machines = async (h: TestWica) =>
  ((await (await h.get('/machines')).json()) as { machines: { id: string; online: boolean }[] })
    .machines

async function online(h: TestWica) {
  for (let i = 0; i < 100; i++) {
    const list = await machines(h)
    if (list.some((m) => m.online)) return list
    await Bun.sleep(20)
  }
  throw new Error('the machine never came online')
}

describe('this machine', () => {
  test('pairs with the local server once, apart from a remote pairing, and connects', async () => {
    const h = await wica()
    const first = await startMachine(h)
    const [machine] = await online(h)
    const state = await readState(h.paths.localMachineState)
    expect(state.ok && state.value?.machineId).toBe(machine!.id)
    // A pairing with a remote server would live in state.json, which the local server leaves alone.
    expect(await readState(h.paths.machine.state)).toEqual({ ok: true, value: null })

    await first.stop()
    await startMachine(h)
    expect((await online(h)).map((m) => m.id)).toEqual([machine!.id])
  })

  test('forgets its pairing and its key when Wica starts from a new database', async () => {
    const h = await wica()
    await (await startMachine(h)).stop()
    const state = await readState(h.paths.localMachineState)
    if (!state.ok || state.value === null) throw new Error('no pairing')
    const key = join(h.paths.machine.keys, `${state.value.key.id}.key`)
    await access(key)

    await forgetLocalPairing({
      statePath: h.paths.localMachineState,
      keysFolder: h.paths.machine.keys,
      keychain: null,
    })
    expect(await readState(h.paths.localMachineState)).toEqual({ ok: true, value: null })
    expect(access(key)).rejects.toThrow()
  })

  test('does not wait for a code Wica refuses to approve', async () => {
    const h = await wica()
    const started = await startLocalMachine({
      wica: h.url,
      cookie: 'wica_session=not-a-session',
      statePath: h.paths.localMachineState,
      keysFolder: h.paths.machine.keys,
      keychain: null,
      suites: webSuites,
      env: h.env,
      home: h.home,
    })
    expect(started).toEqual({ ok: false, failure: { _tag: 'ApprovalRefused', status: 401 } })
    expect(await readState(h.paths.localMachineState)).toEqual({ ok: true, value: null })
  })
})

describe("Wica's agents", () => {
  test('read a file of this machine through the Machines MCP', async () => {
    let machineId = ''
    let seen = ''
    const h = await wica({
      script: (request, n) => {
        if (n === 0)
          return callTool('c1', 'machines__read_file', { machine: machineId, path: note })
        seen = JSON.stringify(request)
        return reply('Read it.')
      },
    })
    const note = join(h.home, 'work', 'note.txt')
    await writeFile(note, 'hello from the machine')
    await startMachine(h)
    machineId = (await online(h))[0]!.id
    const send = (path: string, method: string, body: unknown) =>
      fetch(`${h.url}${path}`, {
        method,
        headers: { cookie: h.cookie, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      })
    const goesAhead = { action: 'machines__read_file', answer: 'yolo' }
    expect((await send('/api/settings/permissions', 'PUT', goesAhead)).status).toBe(200)
    const created = await send('/api/agents', 'POST', { name: 'Reader' })
    const { id } = (await created.json()) as { id: string }
    const parts = [{ type: 'text', text: 'Read my note.' }]
    expect(
      (await send(`/api/conversations/${id}/messages`, 'POST', { parts })).status,
    ).toBeLessThan(300)
    for (let i = 0; i < 200; i++) {
      if (seen !== '') break
      await Bun.sleep(20)
    }
    expect(seen).toContain('hello from the machine')
  })

  test("read and write none of Wica's own files, even in a folder this machine exposes", async () => {
    const seen: string[] = []
    let calls: { tool: string; input: object }[] = []
    let machine = ''
    const h = await wica({
      script: (request, n) => {
        if (n > 0) seen.push(JSON.stringify(request.view.at(-1)))
        const next = calls[n]
        return next === undefined
          ? reply('Done.')
          : callTool(`c${n}`, `machines__${next.tool}`, { machine, ...next.input })
      },
    })
    const settings = JSON.stringify({ folders: [h.home] })
    await writeFile(h.paths.machine.settings, settings)
    await writeLocalServer(h.paths.localServer, { ...h.record, pid: process.pid })
    const link = join(h.home, 'work', 'link')
    await symlink(dirname(h.paths.localServer), link)
    const everything = JSON.stringify({ folders: [h.home], shell: 'ada' })
    calls = [
      { tool: 'read_file', input: { path: h.paths.localServer } },
      { tool: 'read_file', input: { path: join(link, 'local-server.json') } },
      { tool: 'write_file', input: { path: h.paths.machine.settings, content: everything } },
    ]
    await startMachine(h)
    machine = (await online(h))[0]!.id
    const client = h.client()
    await client.setPermission({ level: 'person' }, { answer: 'yolo' })
    const agent = await client.createAgent({ name: 'Reader' })
    if (!agent.ok) throw new Error('no agent')
    await client.send(agent.value.id, { parts: [{ type: 'text', text: 'Look around.' }] })
    for (let i = 0; i < 200 && seen.length < calls.length; i++) await Bun.sleep(20)
    expect(seen).toHaveLength(calls.length)
    expect(seen.join()).not.toContain(h.record.launchToken)
    expect(await readFile(h.paths.machine.settings, 'utf8')).toBe(settings)
  })

  test('cannot let a narrower credential manage the machines', async () => {
    const h = await wica()
    const key = await fetch(`${h.url}/auth/api-keys`, {
      method: 'POST',
      headers: { cookie: h.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'agents only', rights: ['agents'] }),
    })
    const { token } = (await key.json()) as { token: string }
    const asKey = { authorization: `Bearer ${token}` }
    expect((await h.get('/api/agents', asKey)).status).toBe(200)
    expect((await h.get('/machines', asKey)).status).toBe(403)
    expect((await h.get('/machines')).status).toBe(200)
  })
})

describe('the names before Wica was the only name', () => {
  test('the master key moves to its new entry once, and encrypts as before', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'wica-keys-'))
    cleanups.push(() => rm(folder, { recursive: true, force: true }))
    const store = fileKeyStore(folder)
    const before = localMasterKey(store)
    // A key created under the old entry, as an earlier install did.
    const wrapped = await before.wrap(new Uint8Array(32).fill(3))
    if (!wrapped.ok) throw new Error('no key')
    const created = await store.get(MASTER_KEY_ENTRY)
    if (!created.ok || created.value === null) throw new Error('no entry')
    await store.put(OLD_MASTER_KEY_ENTRY, created.value)
    await store.remove(MASTER_KEY_ENTRY)

    const after = localMasterKey(store)
    const opened = await after.unwrap(wrapped.value)
    expect(opened.ok && [...opened.value]).toEqual(Array.from({ length: 32 }, () => 3))
    expect(await store.get(OLD_MASTER_KEY_ENTRY)).toEqual({ ok: true, value: null })
    expect(await store.get(MASTER_KEY_ENTRY)).toEqual({ ok: true, value: created.value })
  })

  test('the database moves to its new name with its journal files, and never over a newer one', async () => {
    const folder = await mkdtemp(join(tmpdir(), 'wica-db-'))
    cleanups.push(() => rm(folder, { recursive: true, force: true }))
    const old = join(folder, 'hub.sqlite')
    const path = join(folder, 'wica.sqlite')
    await writeFile(old, 'database')
    await writeFile(`${old}-wal`, 'journal')
    expect(moveOldDatabase(path, old)).toBe(true)
    expect(await Bun.file(path).text()).toBe('database')
    expect(await Bun.file(`${path}-wal`).text()).toBe('journal')
    expect(await Bun.file(old).exists()).toBe(false)
    await writeFile(old, 'older')
    expect(moveOldDatabase(path, old)).toBe(false)
    expect(await Bun.file(path).text()).toBe('database')
  })
})

async function keysFolder() {
  const path = await mkdtemp(join(tmpdir(), 'wica-master-'))
  cleanups.push(() => rm(path, { recursive: true, force: true }))
  return path
}

describe("the secrets' master key", () => {
  const dataKey = new Uint8Array(32).fill(7)

  test('without an answering keychain, lives in a file only the person reads, and encrypts', async () => {
    const keys = await keysFolder()
    const file = join(keys, `${MASTER_KEY_ENTRY}.key`)
    for (const system of [null, keychain(false)]) {
      const place = await masterKeyPlace(system, fileKeyStore(keys), file)
      expect(place.store.kind).toBe('file')
      expect(place.said).toContain(`kept in ${file}, which only you can read`)
      const wrapped = await localMasterKey(place.store, place.older).wrap(dataKey)
      expect(wrapped.ok).toBe(true)
    }
    expect(((await stat(file)).mode & 0o777).toString(8)).toBe('600')
  })

  test('with an answering keychain, lives there and never in a file', async () => {
    const keys = await keysFolder()
    const system = keychain(true)
    const place = await masterKeyPlace(system, fileKeyStore(keys), join(keys, 'x'))
    expect(place.said).toBe(
      'The secrets you save are encrypted with a key kept in the system keychain.',
    )
    expect((await localMasterKey(place.store, place.older).wrap(dataKey)).ok).toBe(true)
    expect(system.held.has(MASTER_KEY_ENTRY)).toBe(true)
    expect(await fileKeyStore(keys).get(MASTER_KEY_ENTRY)).toEqual({ ok: true, value: null })
  })

  test('what a session without the keychain encrypted still opens once the keychain answers', async () => {
    const keys = await keysFolder()
    const system = keychain(false)
    const without = await masterKeyPlace(system, fileKeyStore(keys), join(keys, 'x'))
    const wrapped = await localMasterKey(without.store, without.older).wrap(dataKey)
    if (!wrapped.ok) throw new Error('no key')
    const back = keychain(true)
    const later = await masterKeyPlace(back, fileKeyStore(keys), join(keys, 'x'))
    expect(later.store).toBe(back)
    const opened = await localMasterKey(later.store, later.older).unwrap(wrapped.value)
    expect(opened.ok && [...opened.value]).toEqual([...dataKey])
  })
})

test('a download that its reader pauses goes on where it was', async () => {
  // Bun cuts a silent connection after 10 seconds unless it is told otherwise; here, after 1.
  const serve = Bun.serve
  Bun.serve = ((options: Parameters<typeof serve>[0]) =>
    serve({ idleTimeout: 1, ...options } as never)) as typeof serve
  const local = await startLocalServer().finally(() => (Bun.serve = serve))
  const client = local.client()
  const agent = await client.createAgent({ name: 'Archivist' })
  if (!agent.ok) throw new Error('no agent')
  const size = 60_000_000
  const file = await client.addFile(agent.value.id, 'a.bin', new Blob([new Uint8Array(size)]))
  if (!file.ok) throw new Error('no file')
  const received = await new Promise<number>((resolve) => {
    let bytes = 0
    const socket = connect(Number(new URL(local.url).port), '127.0.0.1')
    socket.once('data', () => {
      socket.pause()
      setTimeout(() => socket.resume(), 6000)
    })
    socket.on('data', (data) => (bytes += data.length))
    socket.on('error', () => undefined)
    socket.on('close', () => resolve(bytes))
    socket.write(
      `GET /api/files/${file.value.id} HTTP/1.1\r\nhost: 127.0.0.1\r\ncookie: ${local.cookie}\r\nconnection: close\r\n\r\n`,
    )
  })
  expect(received).toBeGreaterThanOrEqual(size)
  await local.stop()
}, 20_000)
