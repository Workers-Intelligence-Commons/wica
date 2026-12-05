// A real hub in single-person mode on a local port: SQLite storage, Bun's WebSocket, the agents
// with a scripted model. Nothing here reaches outside this computer.

import { type Script, scriptedModel } from '@workers-intelligence-commons/testing'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { agentsRuntime, createHub } from '../../src/index.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { ok } from '../../src/result.ts'
import { databases } from '../storage.ts'

export const LAUNCH_TOKEN = 'launch-token-for-tests'

const now = () => new Date()

export type RunningHub = Awaited<ReturnType<typeof startSinglePersonHub>>

export async function startSinglePersonHub(script: Script) {
  const { db, close } = await databases.sqlite()
  const wake = inProcessWake()
  let ids = 0
  const pending = new Set<Promise<unknown>>()
  const runtime = agentsRuntime({
    storage: sqliteAgentsStorage(db, wake),
    wake,
    model: () => scriptedModel(script),
    toolSources: () => [],
    channels: [],
    // A single-person hub has no quota (ADR 0003).
    quotas: {
      takeWake: async () => ok(0),
      setCap: async () => ok(undefined),
      setWakeLimit: async () => ok(undefined),
    },
    now,
    newId: () => `id${++ids}`,
    newToken: () => `token${++ids}`,
    holder: 'test',
    background: (work) => {
      const tracked = work.finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
  })
  const hub = createHub({
    ports: sqlitePorts(db),
    auth: { mode: { kind: 'single-person', launchToken: LAUNCH_TOKEN, name: 'Ada' } },
    now,
    agents: {
      agents: runtime.agents,
      newId: () => `request${++ids}`,
      log: runtime.log,
      sockets: { server: runtime.server, upgradeWebSocket },
    },
  })
  const server = Bun.serve({ port: 0, hostname: '127.0.0.1', websocket, fetch: hub.fetch })
  const url = `http://127.0.0.1:${server.port}`

  /** Opens the interface as the command line does, and returns the session's cookie. */
  async function launch(): Promise<string> {
    const response = await fetch(`${url}/auth/launch?token=${LAUNCH_TOKEN}`, {
      redirect: 'manual',
    })
    const cookie = response.headers.getSetCookie()[0]?.split(';')[0]
    if (response.status !== 303 || cookie === undefined) throw new Error('the launch failed')
    return cookie
  }

  return {
    url,
    launch,
    runtime,
    /** Waits until no background work of the agents is left. */
    async settle() {
      while (pending.size > 0) await Promise.all(pending)
    },
    async stop() {
      await server.stop(true)
      await close()
    },
  }
}
