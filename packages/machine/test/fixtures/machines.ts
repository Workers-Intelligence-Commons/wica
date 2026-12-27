// A real server on a local port, with SQLite storage and the WebSocket of Bun, and a real machine with
// its files in a temporary home. Nothing here reaches outside this computer.

import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  keyStores,
  machinePaths,
  pair,
  type ConnectionEvent,
  type RunningMachine,
  startMachine,
} from '@workers-intelligence-commons/wica-machine'
import { defaultSuite, type Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { createWica, machinesAccess, type MachineTask } from '../../src/index.ts'
import { inProcessLinks } from '../../src/platform/process.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { databases } from '../storage.ts'
import { arrive } from './signed-in.ts'

const now = () => new Date()

export type TestWica = Awaited<ReturnType<typeof startWica>>

/** A server serving its machine endpoints on a free local port; `restart` keeps its storage and port. */
export async function startWica(options: {
  suites: readonly Suite[]
  suite?: Suite
  heartbeatMs?: number
}) {
  const { db, close } = await databases.sqlite()
  const ports = sqlitePorts(db)
  const links = inProcessLinks()
  const gone: MachineTask[] = []
  const serve = (suite: Suite, port = 0) =>
    Bun.serve({
      port,
      hostname: '127.0.0.1',
      websocket,
      fetch: createWica({
        ports,
        auth: { mode: { kind: 'sign-in', methods: [] } },
        now,
        machines: {
          links,
          sockets: {
            kind: 'here',
            host: links,
            suites: options.suites,
            suite,
            upgradeWebSocket,
            heartbeatMs: options.heartbeatMs ?? 200,
            tasksGone: (tasks) => gone.push(...tasks),
          },
          suites: options.suites,
          suite,
          endpoints: { allow: () => true },
        },
      }).fetch,
    })
  let server = serve(options.suite ?? defaultSuite)
  const url = `http://127.0.0.1:${server.port}`
  return {
    url,
    store: ports.machines,
    links,
    gone,
    access: machinesAccess({ store: ports.machines, links, now }),
    /** The headers of a request `person` makes from Wica's interface. */
    as: (person: string) => arrive(ports.auth, person),
    /** Approves a pairing code as `person`, as the interface's page would. */
    approve: async (code: string, person = 'ada') => {
      const response = await fetch(`${url}/machines/pairings/approve`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(await arrive(ports.auth, person)) },
        body: JSON.stringify({ code }),
      })
      return { status: response.status, body: (await response.json()) as Record<string, unknown> }
    },
    /** Stops Wica, dropping every connection, and serves again on the same port with `suite`. */
    restart: async (suite: Suite) => {
      const port = server.port
      await server.stop(true)
      server = serve(suite, port)
    },
    stop: async () => {
      await server.stop(true)
      await close()
    },
  }
}

export type TestMachine = Awaited<ReturnType<typeof makeMachine>>

/** A machine's home: its settings, a work folder it exposes, and its paths. */
export async function makeMachine(settings: (work: string) => unknown) {
  const home = await mkdtemp(join(tmpdir(), 'wica-machine-'))
  const work = join(home, 'work')
  await mkdir(work)
  const env = { XDG_CONFIG_HOME: join(home, 'config'), XDG_STATE_HOME: join(home, 'state') }
  const paths = machinePaths(env, home)
  await mkdir(join(home, 'config', 'wica'), { recursive: true })
  await writeFile(paths.settings, JSON.stringify(settings(work)))
  return {
    home,
    work,
    env,
    paths,
    stores: keyStores(paths.keys, null),
    remove: () => rm(home, { recursive: true, force: true }),
  }
}

export const description = {
  os: 'linux',
  arch: 'x64',
  release: 'test',
  hostname: 'test-machine',
  programs: ['git'],
}

/** Pairs `machine` with `wica`, approving the code as `person` as soon as it shows. */
export async function pairMachine(
  wica: TestWica,
  machine: TestMachine,
  suites: readonly Suite[],
  person = 'ada',
) {
  let approval: Promise<unknown> = Promise.resolve()
  const paired = await pair({
    wica: wica.url,
    name: 'laptop',
    description,
    suites,
    keyStores: machine.stores.preferred,
    statePath: machine.paths.state,
    show: ({ code }) => {
      approval = wica.approve(code, person)
    },
    pollMs: 20,
  })
  await approval
  if (!paired.ok) throw new Error(`pairing failed: ${paired.failure._tag}`)
  return paired.value
}

/** Starts a paired machine and returns it with its events, once `until` saw an event. */
export async function runMachine(
  machine: TestMachine,
  suites: readonly Suite[],
  until: (event: ConnectionEvent) => boolean = (e) => e.type === 'connected',
) {
  const events: ConnectionEvent[] = []
  const waiters = new Set<{ test: (e: ConnectionEvent) => boolean; resolve: () => void }>()
  const started = await startMachine({
    env: machine.env,
    home: machine.home,
    suites,
    keychain: null,
    onEvent: (event) => {
      events.push(event)
      for (const waiter of waiters) {
        if (waiter.test(event)) {
          waiters.delete(waiter)
          waiter.resolve()
        }
      }
    },
  })
  if (!started.ok) throw new Error(`the machine did not start: ${started.failure._tag}`)
  /** Resolves at the next event that passes `test`, or at once if one already did since `from`. */
  const next = (test: (e: ConnectionEvent) => boolean, from = 0) =>
    events.slice(from).some(test)
      ? Promise.resolve()
      : new Promise<void>((resolve) => waiters.add({ test, resolve }))
  await next(until)
  return { running: started.value as RunningMachine, events, next }
}

/** The tag of the failure a machine's tool reported, if any. */
export const failureOf = (result: { readonly [key: string]: unknown }): unknown =>
  (result['_meta'] as Record<string, unknown> | undefined)?.['wica/failure']

export const textOf = (result: { content: unknown[] }): string =>
  result.content.map((c) => (c as { text?: string }).text ?? '').join('')
