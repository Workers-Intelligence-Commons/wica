// The session between Wica and a machine over an in-memory socket, so that the test sees every
// text that crosses it.

import { afterEach, expect, test } from 'bun:test'
import { realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import {
  connectMachine,
  type ConnectionEvent,
  LocalServers,
  Processes,
} from '@workers-intelligence-commons/wica-machine'
import type { FrameSocket, SocketEvents } from '@workers-intelligence-commons/wica-machine'
import { defaultSuite, webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { inProcessLinks } from '../src/machines/adapters/in-process/links.ts'
import { acceptMachine } from '../src/machines/session.ts'
import { sqlitePorts } from '../src/platform/sqlite.ts'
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
  const wire: { from: 'server' | 'machine'; text: string }[] = []

  const openSocket = (_url: string, events: SocketEvents): FrameSocket => {
    let open = true
    const wicaSide = acceptMachine(
      {
        send: (text) => {
          wire.push({ from: 'server', text })
          if (open) queueMicrotask(() => events.text(text))
        },
        close: (code, reason) => {
          if (!open) return
          open = false
          queueMicrotask(() => events.close(code ?? 1000, reason ?? ''))
        },
      },
      {
        store,
        host: links,
        suites: webSuites,
        suite: defaultSuite,
        now: () => new Date(),
        heartbeatMs: 1000,
      },
    )
    return {
      send: (text) => {
        wire.push({ from: 'machine', text })
        if (open) queueMicrotask(() => wicaSide.receive(text))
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
          folders: [{ path: realpathSync(tmpdir()), readOnly: true }],
          commands: { allow: ['echo *'], deny: [] },
          confirm: [],
          localServers: [],
        },
        confirm: async () => false,
      },
      processes: new Processes(),
      localServers: new LocalServers(
        { folders: [], commands: { allow: [], deny: [] }, confirm: [], localServers: [] },
        () => {
          throw new Error('no Local server')
        },
      ),
    },
    openSocket,
    onEvent: (e) => events.push(e),
  })
  cleanups.push(() => connection.stop())
  while (!events.some((e) => e.type === 'connected')) await Bun.sleep(5)
  return { links, wire }
}

test('after the proof, every frame is sealed: no tool call or result crosses the socket in the clear', async () => {
  const { links, wire } = await setUp()
  const link = links.connection('m1')
  if (!link) throw new Error('not connected')
  const result = await link.call('run_command', { command: 'echo secret-marker' })
  expect(JSON.stringify(result)).toContain('secret-marker')

  const kinds = wire.slice(0, 2).map((w) => [w.from, (JSON.parse(w.text) as { t: string }).t])
  expect(kinds).toEqual([
    ['server', 'challenge'],
    ['machine', 'proof'],
  ])
  const later = wire.slice(2)
  expect(later.length).toBeGreaterThan(4)
  for (const { text } of later) {
    expect(text).not.toContain('secret-marker')
    expect(text).toMatch(/^[A-Za-z0-9_-]+$/)
  }
})
