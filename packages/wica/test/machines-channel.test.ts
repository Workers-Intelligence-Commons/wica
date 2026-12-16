// The session between Wica and a machine over an in-memory socket, so that the test sees every
// frame that crosses it.

import { afterEach, expect, test } from 'bun:test'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  closedPolicy,
  connectMachine,
  type ConnectionEvent,
  LocalServers,
  Processes,
} from '@workers-intelligence-commons/wica-machine'
import type { FrameSocket, SocketEvents } from '@workers-intelligence-commons/wica-machine'
import { decodeFrame, PROTOCOL_VERSIONS } from '@workers-intelligence-commons/wica-machine/protocol'
import { defaultSuite, webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import { acceptMachine } from '../src/machines/session.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
import { ok } from '../src/result.ts'
import { description } from './fixtures/machines.ts'
import { databases } from './storage.ts'

const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

/** A server with one paired machine whose private key is in memory, and a socket pair that records. */
async function setUp() {
  const { db, close } = await databases.sqlite()
  cleanups.push(close)
  const store = sqlitePorts(db).machines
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

  const openSocket = (
    _url: string,
    _protocols: readonly string[],
    events: SocketEvents,
  ): FrameSocket => {
    let open = true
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
      guard: {
        policy: {
          ...closedPolicy,
          folders: [{ path: realpathSync(tmpdir()), readOnly: true }],
          commands: { allow: ['echo *'], deny: [] },
        },
        confirm: async () => false,
      },
      processes: new Processes(),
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
  return { links, wire }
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
