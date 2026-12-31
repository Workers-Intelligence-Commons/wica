// A real server that computers connect to: on a local port, with SQLite storage and the WebSocket of
// Bun. Nothing here reaches outside this computer.

import { upgradeWebSocket, websocket } from 'hono/bun'
import { createWica, machinesAccess, type MachineTask } from '../../src/index.ts'
import { inProcessLinks } from '../../src/platform/process.ts'
import { sqlitePorts } from '../../src/platform/sqlite.ts'
import { defaultSuite, type Suite } from '../../src/protocol/suites/index.ts'
import { knowing } from '../../src/known-rows.ts'
import { peopled } from '../storage.ts'
import { arrive } from './signed-in.ts'
import { closed } from '../auth/fake-sign-in.ts'

const now = () => new Date()

export type TestWica = Awaited<ReturnType<typeof startWica>>

/** A server serving its machine endpoints on a free local port; `restart` keeps its storage and port. */
export async function startWica(options: {
  suites: readonly Suite[]
  suite?: Suite
  heartbeatMs?: number
}) {
  const { db, close } = await peopled.sqlite()
  // The conversation the tools of a machine are asked for in.
  await knowing(db, { rooms: { c1: 'ada' } })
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
        auth: { mode: { kind: 'sign-in', signIn: closed } },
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
