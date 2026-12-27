// The local server of the command line (ADR 0003, 0016, 0018): SQLite storage, one person who signs
// in with the launch token, the agents with their streams, the machine endpoints, email
// notifications when an SMTP server is set, and the web build of the interface, served on the
// loopback address only.

import { Database } from 'bun:sqlite'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  type InstanceModel,
  type ModelChoice,
  type MasterKey,
  type SqliteSyncDatabase,
  type ThisComputer,
} from '@workers-intelligence-commons/wica-core'
import type {
  ConnectorClients,
  ModelWays,
} from '@workers-intelligence-commons/wica-core/platform/settings'
import { assembleWica } from '@workers-intelligence-commons/wica-core/platform/assemble'
import { folderObjects } from '@workers-intelligence-commons/wica-core/platform/files'
import type { EmailSender } from '@workers-intelligence-commons/wica-core/platform/email'
import { notificationChannels } from '@workers-intelligence-commons/wica-core/platform/notifications'
import {
  createSecrets,
  rawMasterKey,
} from '@workers-intelligence-commons/wica-core/platform/secrets'
import { withEndpointLinks } from '@workers-intelligence-commons/wica-core/platform/links'
import {
  inProcessLinks,
  inProcessWake,
} from '@workers-intelligence-commons/wica-core/platform/process'
import {
  sqliteAgentsStorage,
  sqlitePorts,
} from '@workers-intelligence-commons/wica-core/platform/sqlite'
import type { KeyStore } from '@workers-intelligence-commons/wica-machine'
import type { Suite } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import { Hono } from 'hono'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { embedded, type EmbeddedFiles } from './embedded.ts'
import { localScripts } from './scripts.ts'
import { webBuild } from './web.ts'

/**
 * Runs `use` with the folder of Wica's SQLite migrations: the package's own, found from the
 * journal file it exports, or for a compiled `wica` a copy of the ones it carries, removed after.
 */
function withMigrations(use: (folder: string) => void) {
  if (embedded === null) {
    const journal = import.meta
      .resolve('@workers-intelligence-commons/wica-core/migrations/sqlite/meta/_journal.json')
    return use(dirname(dirname(fileURLToPath(journal))))
  }
  const folder = mkdtempSync(join(tmpdir(), 'wica-migrations-'))
  try {
    for (const [name, path] of Object.entries(embedded.migrations)) {
      mkdirSync(dirname(join(folder, name)), { recursive: true })
      writeFileSync(join(folder, name), readFileSync(path))
    }
    use(folder)
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}

/** Wica's SQLite database at `path`, migrated; `:memory:` for one that lives with the process. */
export function openWicaDatabase(path: string): {
  readonly db: SqliteSyncDatabase
  readonly close: () => void
} {
  const client = new Database(path, { create: true })
  client.exec('PRAGMA journal_mode = WAL')
  const db = drizzle(client)
  withMigrations((migrationsFolder) => migrate(db, { migrationsFolder }))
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
 * The master key of the local server's secrets, kept in `store` and created there at the first
 * use (ADR 0013). A key the `older` stores hold still opens the secrets it encrypted, as when the
 * key of a session without the keychain was kept in a file.
 */
export function localMasterKey(store: KeyStore, older: readonly KeyStore[] = []): MasterKey {
  return rawMasterKey(async () => {
    let current = await moved(store, MASTER_KEY_ENTRY, OLD_MASTER_KEY_ENTRY)
    if (current === null) {
      current = crypto.getRandomValues(new Uint8Array(32))
      const put = await store.put(MASTER_KEY_ENTRY, current)
      if (!put.ok) throw unavailable(put.failure)
    }
    const others: Uint8Array<ArrayBuffer>[] = []
    for (const other of older) {
      const found = await other.get(MASTER_KEY_ENTRY)
      if (found.ok && found.value !== null) others.push(new Uint8Array(found.value))
    }
    return [new Uint8Array(current), ...others]
  })
}

/** Where the master key of the local server's secrets lives, and why, in the person's words. */
export type MasterKeyPlace = {
  readonly store: KeyStore
  readonly older: readonly KeyStore[]
  /** A sentence that says where the key is kept. */
  readonly said: string
}

/**
 * Chooses where the master key lives: the system keychain whenever it answers, otherwise the
 * file store `file`, which only the person can read, as the machine keys do (ADR 0012). A key
 * kept in the file while the keychain did not answer still opens what it encrypted.
 */
export async function masterKeyPlace(
  keychain: KeyStore | null,
  file: KeyStore,
  filePath: string,
): Promise<MasterKeyPlace> {
  const inFile = (why: string) => ({
    store: file,
    older: [],
    said: `The secrets you save are encrypted with a key kept in ${filePath}, which only you can read: ${why}.`,
  })
  if (keychain === null) return inFile('this system has no keychain Wica knows')
  const probe = await keychain.get(MASTER_KEY_ENTRY)
  if (!probe.ok) return inFile('the system keychain did not answer')
  return {
    store: keychain,
    older: [file],
    said: 'The secrets you save are encrypted with a key kept in the system keychain.',
  }
}

/** The largest file a local Wica keeps. */
const FILE_MAX_BYTES = 1_000_000_000

export type LocalServerOptions = {
  readonly db: SqliteSyncDatabase
  /** The folder of the files (ADR 0072), made when the first one is kept. */
  readonly files: string
  /** The secret of this launch, which the browser exchanges for a session. */
  readonly launchToken: string
  /** The instance's own model, which the instance's access reaches; absent, it has none. */
  readonly model?: InstanceModel
  /** The model the instance uses by default (ADR 0065); absent, it sets none. */
  readonly instanceDefault?: ModelChoice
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
  /**
   * The interface's web build, as its folder or as the files a compiled `wica` carries; absent,
   * only the API is served.
   */
  readonly web?: string | EmbeddedFiles
  /**
   * The page that may call this server with the person's cookie when the interface is not served
   * by it (ADR 0042), such as the development server of `bun run dev:web`.
   */
  readonly interfaceAddress?: string
  readonly now?: () => Date
  /** The ways to the providers the person turned on (ADR 0050); none when absent. */
  readonly modelWays?: ModelWays
  /** The clients registered with the vendors of Connectors (ADR 0064); none when absent. */
  readonly connectorClients?: ConnectorClients
  /** This computer, whose person opens it to their agents from the page (ADR 0071). */
  readonly computer?: ThisComputer
}

export type LocalServer = {
  /** Wica, then the interface for every address Wica does not answer. */
  readonly app: Hono
  /** Fires the agents' timers and runs their waiting queues. */
  readonly agents: { tick(): Promise<{ ok: true; value: Date | null } | { ok: false }> }
  /** Settles the files and finishes what stopped half-way; the process calls it on a timer. */
  readonly tidyFiles: () => Promise<unknown>
}

export function localServer(options: LocalServerOptions): LocalServer {
  const now = options.now ?? (() => new Date())
  const wake = inProcessWake()
  const ports = sqlitePorts(options.db)
  const sockets = inProcessLinks()
  const secrets = options.masterKey
    ? createSecrets({ store: ports.secrets, masterKey: options.masterKey, now })
    : null
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(options.db),
    files: { objects: folderObjects({ folder: options.files, fs }), maxBytes: FILE_MAX_BYTES },
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'single-person', launchToken: options.launchToken } },
    // `serveLoopback` binds the server on 127.0.0.1 alone; the request gives only its port.
    ownAddress: (request) => `http://127.0.0.1:${new URL(request.url).port}`,
    ...(options.interfaceAddress ? { interfaceAddress: options.interfaceAddress } : {}),
    now,
    ...(options.model ? { defaultModel: options.model } : {}),
    ...(options.instanceDefault ? { instanceDefault: options.instanceDefault } : {}),
    ...(options.modelWays ? { modelWays: options.modelWays } : {}),
    ...(options.connectorClients ? { connectors: { clients: options.connectorClients } } : {}),
    // A single-person instance has no quota (ADR 0003).
    quotas: { kind: 'none' },
    channels: notificationChannels({ now, email: options.email ?? null, secrets }),
    ...(secrets ? { secrets } : {}),
    scripts: localScripts(),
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
        ...(options.computer ? { computer: options.computer } : {}),
      },
    },
  })
  const app = new Hono().route('/', wica.app)
  if (options.web !== undefined) app.route('/', webBuild(options.web))
  return { app, agents: wica.agents, tidyFiles: wica.tidyFiles }
}

/** Serves `app` on the loopback address only, on `port`, or on a free one for `0`. */
export function serveLoopback(app: Hono, port: number) {
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port,
    fetch: app.fetch,
    websocket,
    maxRequestBodySize: FILE_MAX_BYTES,
    // A download may be paused for as long as its reader wants: a program of this computer that ends
    // closes its connection, so none stays open for nothing.
    idleTimeout: 0,
  })
  return { url: `http://127.0.0.1:${server.port}`, stop: () => server.stop(true) }
}
