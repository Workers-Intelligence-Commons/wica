// The session between Wica and a machine over an in-memory socket, so that the test sees every
// frame that crosses it.

import { afterEach, expect, test } from 'bun:test'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  runningAccount,
  closedPolicy,
  connectMachine,
  type ConnectionEvent,
  LocalServers,
  Processes,
  type SocketEvents,
} from '../src/index.ts'
import {
  decodeFrame,
  type FrameSocket,
  PROTOCOL_VERSIONS,
} from '@workers-intelligence-commons/wica-core/protocol'
import { defaultSuite, webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { inProcessLinks } from '../../core/src/machines/adapters/in-process/links.ts'
import { acceptMachine } from '../../core/src/machines/session.ts'
import { sqlitePorts } from '../../core/src/platform/sqlite.ts'
import { ok } from '../../core/src/result.ts'
import { rooms } from '../../core/src/agents/adapters/sqlite/schema.ts'
import { description } from './fixtures/machines.ts'
import { peopled } from '../../core/test/storage.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

/** A server with one paired machine whose private key is in memory, and a socket pair that records. */
async function setUp() {
  const { db, close } = await peopled.sqlite()
  cleanups.push(close)
  const store = sqlitePorts(db).machines
  await db.insert(rooms).values(['c1', 'c2'].map((id) => ({ id, personId: 'ada' })))
  const keys = await defaultSuite.generate()
  if (!keys.ok) throw new Error('no keys')
  const publicKey = Buffer.from(keys.value.publicKey).toString('base64url')
  const now = new Date()
  await store.createPairing({
    id: 'p1',
    code: 'AAAA-AAAA',
    secretHash: 'h',
    name: 'laptop',
    suite: defaultSuite.id,
    publicKey,
    description: null,
    callback: null,
    createdAt: now,
    expiresAt: new Date(now.getTime() + 60_000),
    machineId: null,
  })
  await store.approvePairing({ code: 'AAAA-AAAA', owner: 'ada', machineId: 'm1', now })
  const links = inProcessLinks()
  const wire: { from: 'server' | 'machine'; bytes: Uint8Array<ArrayBuffer> }[] = []

  /** Cuts the connection under way, as a network that fails does. */
  let cut: (() => void) | undefined
  const openSocket = (
    _url: string,
    _protocols: readonly string[],
    events: SocketEvents,
  ): FrameSocket => {
    let open = true
    cut = () => {
      open = false
      events.close(1006, '')
      wicaSide.closed(1006, '')
    }
    const wicaSide = acceptMachine(
      {
        send: (bytes) => {
          wire.push({ from: 'server', bytes })
          if (open) queueMicrotask(() => events.bytes(bytes))
        },
        close: (code, reason) => {
          if (!open) return
          open = false
          queueMicrotask(() => events.close(code ?? 1000, reason ?? ''))
        },
      },
      {
        version: PROTOCOL_VERSIONS[0] as number,
        store,
        host: links,
        suites: webSuites,
        suite: defaultSuite,
        now: () => new Date(),
        heartbeatMs: 1000,
      },
    )
    return {
      send: (bytes) => {
        wire.push({ from: 'machine', bytes })
        if (open) queueMicrotask(() => wicaSide.receive(bytes))
      },
      close: (code, reason) => {
        if (!open) return
        open = false
        queueMicrotask(() => wicaSide.closed(code ?? 1000, reason ?? ''))
      },
    }
  }

  const events: ConnectionEvent[] = []
  const guard = {
    policy: {
      ...closedPolicy,
      folders: [{ path: realpathSync(tmpdir()), readOnly: true }],
      shell: runningAccount(),
    },
    confirm: async () => false,
  }
  const connection = connectMachine({
    statePath: '/dev/null/state.json',
    state: {
      wica: 'http://wica.test',
      machineId: 'm1',
      key: { store: 'file', id: 'k', suite: defaultSuite.id },
    },
    keyStores: {
      file: {
        kind: 'file',
        put: async () => ({ ok: true, value: undefined }),
        get: async () => ({ ok: true, value: keys.value.privateKey }),
        remove: async () => ({ ok: true, value: undefined }),
      },
      keychain: {
        kind: 'keychain',
        put: async () => ({ ok: true, value: undefined }),
        get: async () => ({ ok: true, value: null }),
        remove: async () => ({ ok: true, value: undefined }),
      },
    },
    suites: webSuites,
    description,
    services: {
      guard,
      processes: new Processes(guard),
      localServers: new LocalServers({ policy: closedPolicy, confirm: async () => false }, () => {
        throw new Error('no Local server')
      }),
    },
    // The machine answers each forwarded request with its own body.
    forward: async (request) =>
      ok({
        status: 200,
        statusText: 'OK',
        headers: [],
        body: request.body ?? new Response('').body!,
      }),
    openSocket,
    onEvent: (e) => events.push(e),
  })
  cleanups.push(() => connection.stop())
  while (!events.some((e) => e.type === 'connected')) await Bun.sleep(5)
  return { links, wire, store, cut: () => cut?.() }
}

/** Whether `bytes` hold `marker` as UTF-8 anywhere. */
const holds = (bytes: Uint8Array, marker: string) =>
  Buffer.from(bytes).includes(Buffer.from(marker, 'utf8'))

test('after the proof, every frame is sealed: no tool call, result or forwarded body crosses the socket in the clear', async () => {
  const { links, wire } = await setUp()
  const link = links.connection('m1')
  if (!link) throw new Error('not connected')
  const result = await link.call('run_command', { command: 'echo secret-marker' })
  expect(JSON.stringify(result)).toContain('secret-marker')
  const forwarded = await link.forward({
    method: 'POST',
    url: 'http://service.test/',
    headers: [['x-header', 'header-marker']],
    redirect: 'follow',
    body: new Response('body-marker').body,
  })
  if (!forwarded.ok) throw new Error(`the request failed: ${forwarded.failure._tag}`)
  expect(await new Response(forwarded.value.body).text()).toBe('body-marker')

  const kinds = wire.slice(0, 2).map((w) => [w.from, decodeFrame(w.bytes)?.frame.t])
  expect(kinds).toEqual([
    ['server', 'challenge'],
    ['machine', 'proof'],
  ])
  const later = wire.slice(2)
  expect(later.length).toBeGreaterThan(4)
  for (const { bytes } of later) {
    expect(decodeFrame(bytes)).toBeNull()
    for (const marker of ['secret-marker', 'header-marker', 'body-marker'])
      expect(holds(bytes, marker)).toBe(false)
  }
})

test('a machine that connects stops the programs whose conversation was put away while it was gone', async () => {
  const { links, store, cut } = await setUp()
  const starts = async (command: string) => {
    const started = await links.connection('m1')?.call('start_process', { command })
    const [part] = (started?.content ?? []) as { text?: string }[]
    const { taskId } = JSON.parse(part?.text ?? '{}') as { taskId: string }
    return taskId
  }
  const ids = [await starts('sleep 31'), await starts('sleep 32')]
  const machine = await store.machine('m1')
  const bootId = (machine.ok && machine.value?.bootId) || ''
  for (const [i, taskId] of ids.entries())
    await store.recordTask({
      machineId: 'm1',
      taskId,
      conversationId: `c${i + 1}`,
      askedBy: [],
      bootId,
      createdAt: new Date(1000 + i),
    })
  cut()
  await store.leaveTasks(['c1'])
  const kept = async () => {
    const tasks = await store.tasks('m1')
    return tasks.ok ? tasks.value.map(({ conversationId }) => conversationId) : null
  }
  expect(await kept()).toEqual([null, 'c2'])
  for (let tries = 0; tries < 500 && (await kept())?.length !== 1; tries++) await Bun.sleep(20)
  expect(await kept()).toEqual(['c2'])
  const listed = JSON.stringify(await links.connection('m1')?.call('list_processes', {}))
  expect(listed).toContain('sleep 32')
})
