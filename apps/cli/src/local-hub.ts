// The local hub of the command line (ADR 0003, 0016, 0018): SQLite storage, one person who signs
// in with the launch token, the agents with their streams, the machine endpoints, email
// notifications when an SMTP server is set, and the web build of the interface, served on the
// loopback address only.

import { Database } from 'bun:sqlite'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  type ModelPort,
  modelFromPromise,
  ModelFailed,
} from '@workers-intelligence-commons/harness'
import { type MasterKey, type SqliteSyncDatabase } from '@workers-intelligence-commons/wica-hub'
import { assembleHub } from '@workers-intelligence-commons/wica-hub/platform/assemble'
import type { EmailSender } from '@workers-intelligence-commons/wica-hub/platform/email'
import {
  emailChannel,
  ntfyChannel,
} from '@workers-intelligence-commons/wica-hub/platform/notifications'
import {
  createSecrets,
  keychainMasterKey,
} from '@workers-intelligence-commons/wica-hub/platform/secrets'
import { withEndpointLinks } from '@workers-intelligence-commons/wica-hub/platform/links'
import {
  inProcessLinks,
  inProcessWake,
} from '@workers-intelligence-commons/wica-hub/platform/process'
import {
  sqliteAgentsStorage,
  sqlitePorts,
} from '@workers-intelligence-commons/wica-hub/platform/sqlite'
import type { KeyStore } from '@workers-intelligence-commons/wica-machine'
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

const unavailable = (failure: unknown) =>
  new Error('the key store of the local hub is unavailable', { cause: failure })

/** The entry of `store` that holds the master key of the local hub's secrets. */
const MASTER_KEY_ENTRY = 'wica-hub-master-key'

/**
 * The master key of the local hub's secrets, kept in `store` (the system keychain when there is
 * one) and created there at the first use (ADR 0013).
 */
export function localMasterKey(store: KeyStore): MasterKey {
  return keychainMasterKey({
    service: 'wica',
    name: MASTER_KEY_ENTRY,
    keychain: {
      async get({ name }) {
        const found = await store.get(name)
        if (!found.ok) throw unavailable(found.failure)
        return found.value === null ? null : btoa(String.fromCharCode(...found.value))
      },
      async set({ name, value }) {
        const put = await store.put(
          name,
          Uint8Array.from(atob(value), (c) => c.charCodeAt(0)),
        )
        if (!put.ok) throw unavailable(put.failure)
      },
    },
  })
}

export type LocalHubOptions = {
  readonly db: SqliteSyncDatabase
  /** The secret of this launch, which the browser exchanges for a session. */
  readonly launchToken: string
  /** The model of every agent that names none. */
  readonly model: ModelPort
  /** The machine suites the hub accepts, and the one new keys use. */
  readonly suites: readonly Suite[]
  readonly suite: Suite
  /**
   * Encrypts the data keys of the person's secrets, such as the system keychain's entry; absent,
   * the hub keeps no secret.
   */
  readonly masterKey?: MasterKey
  /**
   * Sends the hub's email notifications (ADR 0021); absent, the hub offers no email channel. The
   * local hub has no sign-in, so it sends no sign-in link.
   */
  readonly email?: EmailSender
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
  const sockets = inProcessLinks()
  const hub = assembleHub({
    ports,
    agentsStorage: sqliteAgentsStorage(options.db),
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: options.launchToken } },
    now,
    defaultModel: options.model,
    // A single-person hub has no quota (ADR 0003).
    quotas: { kind: 'none' },
    channels: [ntfyChannel(), ...(options.email ? [emailChannel({ sender: options.email })] : [])],
    ...(options.masterKey
      ? { secrets: createSecrets({ store: ports.secrets, masterKey: options.masterKey, now }) }
      : {}),
    // The machines this hub pairs are the tools of its agents.
    machines: {
      links: withEndpointLinks(ports.machines, sockets),
      routes: {
        host: sockets,
        suites: options.suites,
        suite: options.suite,
        // The one person of this hub runs it on their own computer, whose network they reach
        // anyway: any address of an MCP server they register is theirs to reach.
        endpoints: { allow: () => true },
      },
    },
  })
  const app = new Hono().route('/', hub.app)
  if (options.web !== undefined) app.route('/', webBuild(options.web))
  return { app, agents: hub.agents }
}

/** Serves `app` on the loopback address only, on `port`, or on a free one for `0`. */
export function serveLoopback(app: Hono, port: number) {
  const server = Bun.serve({ hostname: '127.0.0.1', port, fetch: app.fetch, websocket })
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}
