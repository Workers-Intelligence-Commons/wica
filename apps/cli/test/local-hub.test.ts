// The local hub as the browser and this machine reach it: the launch token, the web build behind
// the hub, and the machine that pairs with the hub and connects.

import { afterEach, describe, expect, test } from 'bun:test'
import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readState } from '@workers-intelligence-commons/wica-machine'
import { webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { forgetLocalPairing, startLocalMachine } from '../src/local-machine.ts'
import { launchSession } from '../src/local-record.ts'
import { startLocalHub, type TestHub } from './fixtures.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

async function hub(options: Parameters<typeof startLocalHub>[0] = {}) {
  const started = await startLocalHub(options)
  cleanups.push(started.stop)
  return started
}

describe('the launch token', () => {
  test('signs the browser in as the one person, and nothing else does', async () => {
    const h = await hub()
    expect(new URL(h.url).hostname).toBe('127.0.0.1')

    const session = await (await h.get('/auth/session')).json()
    expect(session).toMatchObject({ principal: { kind: 'person', personId: 'local' } })
    expect((await h.get('/auth/session', {})).status).toBe(401)

    const wrong = await launchSession({ url: h.url, launchToken: 'not-the-token' })
    expect(wrong).toEqual({ ok: false, failure: { _tag: 'LaunchRefused', status: 401 } })
  })
})

describe('the web build', () => {
  test('is served behind the hub, with its index for the addresses of the interface', async () => {
    const web = await mkdtemp(join(tmpdir(), 'wica-web-'))
    cleanups.push(() => rm(web, { recursive: true, force: true }))
    await mkdir(join(web, 'assets'))
    await writeFile(join(web, 'index.html'), '<!doctype html><title>Wica</title>')
    await writeFile(join(web, 'assets', 'app.js'), 'console.log(1)')
    const h = await hub({ web })

    expect(await (await h.get('/assets/app.js')).text()).toBe('console.log(1)')
    expect(await (await h.get('/agents/some-agent')).text()).toContain('<title>Wica</title>')
    expect(await (await h.get('/')).text()).toContain('<title>Wica</title>')
    expect(await (await h.get('/..%2f..%2f..%2f..%2fetc%2fpasswd')).text()).toContain(
      '<title>Wica</title>',
    )
    // The hub answers its own addresses first.
    expect(await (await h.get('/auth/session')).json()).toMatchObject({
      principal: { kind: 'person' },
    })
  })

  test('says how to build it when it is missing', async () => {
    const h = await hub({ web: join(tmpdir(), 'wica-no-such-build') })
    const answer = await h.get('/')
    expect(answer.status).toBe(404)
    expect(await answer.text()).toContain('wica-web build')
  })
})

async function startMachine(h: TestHub) {
  const started = await startLocalMachine({
    hub: h.url,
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

const machines = async (h: TestHub) =>
  ((await (await h.get('/machines')).json()) as { machines: { id: string; online: boolean }[] })
    .machines

async function online(h: TestHub) {
  for (let i = 0; i < 100; i++) {
    const list = await machines(h)
    if (list.some((m) => m.online)) return list
    await Bun.sleep(20)
  }
  throw new Error('the machine never came online')
}

describe('this machine', () => {
  test('pairs with the local hub once, apart from a remote pairing, and connects', async () => {
    const h = await hub()
    const first = await startMachine(h)
    const [machine] = await online(h)
    const state = await readState(h.paths.localMachineState)
    expect(state.ok && state.value?.machineId).toBe(machine!.id)
    // A pairing with a remote hub would live in state.json, which the local hub leaves alone.
    expect(await readState(h.paths.machine.state)).toEqual({ ok: true, value: null })

    await first.stop()
    await startMachine(h)
    expect((await online(h)).map((m) => m.id)).toEqual([machine!.id])
  })

  test('forgets its pairing and its key when the hub starts from a new database', async () => {
    const h = await hub()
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

  test('does not wait for a code the hub refuses to approve', async () => {
    const h = await hub()
    const started = await startLocalMachine({
      hub: h.url,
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
