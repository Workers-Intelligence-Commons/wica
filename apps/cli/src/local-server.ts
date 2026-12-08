// The local server of the command line (ADR 0003, 0016, 0018): SQLite storage, one person who signs
// in with the launch token, the agents with their streams, the machine endpoints, email
// notifications when an SMTP server is set, and the web build of the interface, served on the
// loopback address only.

import { Database } from 'bun:sqlite'
import { existsSync, renameSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  type InstanceModel,
  type MasterKey,
  type SqliteSyncDatabase,
} from '@workers-intelligence-commons/wica'
import { assembleWica } from '@workers-intelligence-commons/wica/platform/assemble'
import type { EmailSender } from '@workers-intelligence-commons/wica/platform/email'
import {
  emailChannel,
  ntfyChannel,
} from '@workers-intelligence-commons/wica/platform/notifications'
import {
  createSecrets,
  keychainMasterKey,
} from '@workers-intelligence-commons/wica/platform/secrets'
import { withEndpointLinks } from '@workers-intelligence-commons/wica/platform/links'
import { inProcessLinks, inProcessWake } from '@workers-intelligence-commons/wica/platform/process'
import {
  sqliteAgentsStorage,
  sqlitePorts,
} from '@workers-intelligence-commons/wica/platform/sqlite'
import type { KeyStore } from '@workers-intelligence-commons/wica-machine'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import { Hono } from 'hono'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { webBuild } from './web.ts'

/** Wica's SQLite migrations, found from the journal file the package exports. */
const migrations = dirname(
  dirname(
    fileURLToPath(
      import.meta
        .resolve('@workers-intelligence-commons/wica/migrations/sqlite/meta/_journal.json'),
    ),
  ),
)

/** Wica's SQLite database at `path`, migrated; `:memory:` for one that lives with the process. */
export function openWicaDatabase(path: string): {
  readonly db: SqliteSyncDatabase
  readonly close: () => void
} {
  const client = new Database(path, { create: true })
  client.exec('PRAGMA journal_mode = WAL')
  const db = drizzle(client)
  migrate(db, { migrationsFolder: migrations })
  return { db, close: () => client.close() }
}

const unavailable = (failure: unknown) =>
  new Error('the key store of the local server is unavailable', { cause: failure })

/** The entry of `store` that holds the master key of the local server's secrets. */
export const MASTER_KEY_ENTRY = 'wica-master-key'
/** The entry's name before Wica was its only name (ADR 0025); its key moves once to the new one. */
export const OLD_MASTER_KEY_ENTRY = 'wica-hub-master-key'

/**
 * The key under `name` in `store`. A key still under `old` moves to `name` first: it is written
 * under `name`, then removed from `old`, so a failure leaves it under at least one of them.
 */
async function moved(store: KeyStore, name: string, old: string): Promise<Uint8Array | null> {
  const found = await store.get(name)
  if (!found.ok) throw unavailable(found.failure)
  if (found.value !== null) return found.value
  const earlier = await store.get(old)
  if (!earlier.ok) throw unavailable(earlier.failure)
  if (earlier.value === null) return null
  const put = await store.put(name, earlier.value)
  if (!put.ok) throw unavailable(put.failure)
  // The key is under its new name: an old copy left by a failed removal is read no more.
  await store.remove(old)
  return earlier.value
}

/**
 * The database of the local server at `path`, moved from `old` with its journal files when only the
 * old one exists. Returns whether it moved.
 */
export function moveOldDatabase(path: string, old: string): boolean {
  if (existsSync(path) || !existsSync(old)) return false
  // The journal files first, so the database never sits under its new name without them.
  for (const suffix of ['-wal', '-shm'])
    if (existsSync(old + suffix)) renameSync(old + suffix, path + suffix)
  renameSync(old, path)
  return true
}

/**
 * The master key of the local server's secrets, kept in `store` (the system keychain when there is
 * one) and created there at the first use (ADR 0013).
 */
export function localMasterKey(store: KeyStore): MasterKey {
  return keychainMasterKey({
    service: 'wica',
    name: MASTER_KEY_ENTRY,
    keychain: {
      async get({ name }) {
        const found = await moved(store, name, OLD_MASTER_KEY_ENTRY)
        return found === null ? null : btoa(String.fromCharCode(...found))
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

export type LocalServerOptions = {
  readonly db: SqliteSyncDatabase
  /** The secret of this launch, which the browser exchanges for a session. */
  readonly launchToken: string
  /** The model of every agent that names none; absent, such an agent calls the Test provider. */
  readonly model?: InstanceModel
  /** The machine suites Wica accepts, and the one new keys use. */
  readonly suites: readonly Suite[]
  readonly suite: Suite
  /**
   * Encrypts the data keys of the person's secrets, such as the system keychain's entry; absent,
   * Wica keeps no secret.
   */
  readonly masterKey?: MasterKey
  /**
   * Sends Wica's email notifications (ADR 0021); absent, Wica offers no email channel. The
   * local server has no sign-in, so it sends no sign-in link.
   */
  readonly email?: EmailSender
  /** The folder of the interface's web build; absent, only the API is served. */
  readonly web?: string
  readonly now?: () => Date
}

export type LocalServer = {
  /** Wica, then the interface for every address Wica does not answer. */
  readonly app: Hono
  /** Fires the agents' timers and runs their waiting queues. */
  readonly agents: { tick(): Promise<{ ok: true; value: Date | null } | { ok: false }> }
}

export function localServer(options: LocalServerOptions): LocalServer {
  const now = options.now ?? (() => new Date())
  const wake = inProcessWake()
  const ports = sqlitePorts(options.db)
  const sockets = inProcessLinks()
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(options.db),
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: options.launchToken } },
    now,
    ...(options.model ? { defaultModel: options.model } : {}),
    // A single-person instance has no quota (ADR 0003).
    quotas: { kind: 'none' },
    channels: [ntfyChannel(), ...(options.email ? [emailChannel({ sender: options.email })] : [])],
    ...(options.masterKey
      ? { secrets: createSecrets({ store: ports.secrets, masterKey: options.masterKey, now }) }
      : {}),
    // The machines this server pairs are the tools of its agents.
    machines: {
      links: withEndpointLinks(ports.machines, sockets),
      routes: {
        host: sockets,
        suites: options.suites,
        suite: options.suite,
        // The one person of this server runs it on their own computer, whose network they reach
        // anyway: any address of an MCP server they register is theirs to reach.
        endpoints: { allow: () => true },
      },
    },
  })
  const app = new Hono().route('/', wica.app)
  if (options.web !== undefined) app.route('/', webBuild(options.web))
  return { app, agents: wica.agents }
}

/** Serves `app` on the loopback address only, on `port`, or on a free one for `0`. */
export function serveLoopback(app: Hono, port: number) {
  const server = Bun.serve({ hostname: '127.0.0.1', port, fetch: app.fetch, websocket })
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}
