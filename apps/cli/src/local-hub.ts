// The local hub of the command line (ADR 0003, 0016, 0018): SQLite storage, one person who signs
// in with the launch token, the agents with their streams, the machine endpoints, and the web
// build of the interface, served on the loopback address only.

import { Database } from 'bun:sqlite'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  type ModelPort,
  modelFromPromise,
  ModelFailed,
} from '@workers-intelligence-commons/harness'
import {
  agentsRuntime,
  createHub,
  createQuotas,
  MachineLinks,
  type SqliteSyncDatabase,
} from '@workers-intelligence-commons/wica-hub'
import { inProcessWake } from '@workers-intelligence-commons/wica-hub/platform/process'
import {
  sqliteAgentsStorage,
  sqlitePorts,
} from '@workers-intelligence-commons/wica-hub/platform/sqlite'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import { Hono } from 'hono'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { webBuild } from './web.ts'

/** The hub's SQLite migrations, found from the journal file the package exports. */
const migrations = dirname(
  dirname(
    fileURLToPath(
      import.meta
        .resolve('@workers-intelligence-commons/wica-hub/migrations/sqlite/meta/_journal.json'),
    ),
  ),
)

/** The hub's SQLite database at `path`, migrated; `:memory:` for one that lives with the process. */
export function openHubDatabase(path: string): {
  readonly db: SqliteSyncDatabase
  readonly close: () => void
} {
  const client = new Database(path, { create: true })
  client.exec('PRAGMA journal_mode = WAL')
  const db = drizzle(client)
  migrate(db, { migrationsFolder: migrations })
  return { db, close: () => client.close() }
}

/** A model that refuses every call, for a hub started without one; the agent shows why. */
export function missingModel(reason: string): ModelPort {
  return modelFromPromise({
    contextSize: 128_000,
    reasoningLevels: [],
    stream: () => {
      throw new ModelFailed({ message: reason, retryable: false })
    },
  })
}

const newId = () => crypto.randomUUID()

export type LocalHubOptions = {
  readonly db: SqliteSyncDatabase
  /** The secret of this launch, which the browser exchanges for a session. */
  readonly launchToken: string
  /** The model of every agent that names none. */
  readonly model: ModelPort
  /** The machine suites the hub accepts, and the one new keys use. */
  readonly suites: readonly Suite[]
  readonly suite: Suite
  /** The folder of the interface's web build; absent, only the API is served. */
  readonly web?: string
  readonly now?: () => Date
}

export type LocalHub = {
  /** The hub, then the interface for every address the hub does not answer. */
  readonly app: Hono
  /** Fires the agents' timers and runs their waiting queues. */
  readonly agents: { tick(): Promise<{ ok: true; value: Date | null } | { ok: false }> }
}

export function localHub(options: LocalHubOptions): LocalHub {
  const now = options.now ?? (() => new Date())
  const wake = inProcessWake()
  const ports = sqlitePorts(options.db)
  const runtime = agentsRuntime({
    storage: sqliteAgentsStorage(options.db, wake),
    wake,
    model: () => options.model,
    toolSources: () => [],
    channels: [],
    // A single-person hub has no quota (ADR 0003).
    quotas: createQuotas(ports.quotas, {
      period: { kind: 'month' },
      dailyWakes: Number.MAX_SAFE_INTEGER,
    }),
    now,
    newId,
    newToken: () => newId().replaceAll('-', ''),
    holder: newId(),
  })
  const hub = createHub({
    ports,
    auth: { mode: { kind: 'single-person', launchToken: options.launchToken } },
    now,
    machines: {
      links: new MachineLinks(),
      suites: options.suites,
      suite: options.suite,
      upgradeWebSocket,
    },
    agents: {
      agents: runtime.agents,
      newId,
      log: runtime.log,
      sockets: { server: runtime.server, upgradeWebSocket },
    },
  })
  const app = new Hono().route('/', hub)
  if (options.web !== undefined) app.route('/', webBuild(options.web))
  return { app, agents: runtime.agents }
}

/** Serves `app` on the loopback address only, on `port`, or on a free one for `0`. */
export function serveLoopback(app: Hono, port: number) {
  const server = Bun.serve({ hostname: '127.0.0.1', port, fetch: app.fetch, websocket })
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}
