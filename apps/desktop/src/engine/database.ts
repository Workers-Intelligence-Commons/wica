// The database of the Wica on this computer: SQLite as Node carries it (ADR 0091). Its adapters are
// those of every SQLite database of Wica; this file only opens it, moves it to the shape this
// version needs, and keeps a copy of it before.

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { backup, DatabaseSync } from 'node:sqlite'
import type { SqliteSyncDatabase } from '@workers-intelligence-commons/wica-core'
import { BetterSQLiteSession } from 'drizzle-orm/better-sqlite3/session'
import { migrate } from 'drizzle-orm/better-sqlite3/migrator'
import { BaseSQLiteDatabase, SQLiteSyncDialect } from 'drizzle-orm/sqlite-core'

/** The part of Node's `DatabaseSync` this database uses. */
export type NodeSqlite = {
  exec(sql: string): void
  prepare(sql: string): {
    setReturnArrays(arrays: boolean): void
    run(...params: never[]): unknown
    all(...params: never[]): unknown[]
    get(...params: never[]): unknown
  }
}

const BEGIN = { deferred: 'begin', immediate: 'begin immediate', exclusive: 'begin exclusive' }

/**
 * Drizzle's database over Node's own SQLite. Drizzle has a session for a driver of the same shape,
 * which reads rows as arrays on request and runs a transaction as a function.
 */
export function nodeDatabase(sqlite: NodeSqlite): SqliteSyncDatabase {
  let depth = 0
  const client = {
    prepare(text: string) {
      const statement = sqlite.prepare(text)
      const as = (arrays: boolean) => ({
        run: (...params: never[]) => statement.run(...params),
        all: (...params: never[]) => {
          statement.setReturnArrays(arrays)
          return statement.all(...params)
        },
        get: (...params: never[]) => {
          statement.setReturnArrays(arrays)
          return statement.get(...params)
        },
      })
      return { ...as(false), raw: () => as(true) }
    },
    transaction<T>(work: (tx: T) => unknown) {
      const run = (begin: string) => (tx: T) => {
        // One begun inside another is a part of it, which can still fail alone.
        const name = `wica_${depth}`
        const inside = depth > 0
        sqlite.exec(inside ? `savepoint ${name}` : begin)
        depth++
        try {
          const result = work(tx)
          sqlite.exec(inside ? `release ${name}` : 'commit')
          return result
        } catch (error) {
          // A failure such as a full disk may have ended the transaction already.
          try {
            sqlite.exec(inside ? `rollback to ${name}; release ${name}` : 'rollback')
          } catch {}
          throw error
        } finally {
          depth--
        }
      }
      return {
        deferred: run(BEGIN.deferred),
        immediate: run(BEGIN.immediate),
        exclusive: run(BEGIN.exclusive),
      }
    },
  }
  const dialect = new SQLiteSyncDialect()
  const session = new BetterSQLiteSession(client as never, dialect, undefined)
  return new BaseSQLiteDatabase(
    'sync',
    dialect,
    session as never,
    undefined,
  ) as unknown as SqliteSyncDatabase
}

/** Brings a database to the shape of `migrations`; a new connection checks foreign keys after. */
export function migrateDatabase(sqlite: NodeSqlite, migrations: string): SqliteSyncDatabase {
  const db = nodeDatabase(sqlite)
  migrate(db as never, { migrationsFolder: migrations })
  // SQLite checks foreign keys only where each connection asks for it (ADR 0082).
  sqlite.exec('PRAGMA foreign_keys = ON')
  return db
}

export type DatabaseFailure =
  /** Another program has it open, such as the `wica start` of an earlier version. */
  | { readonly _tag: 'DatabaseInUse' }
  /** A later version of Wica wrote it, in a shape this one does not know. */
  | { readonly _tag: 'DatabaseNewer' }
  /** The copy made before a change could not be written, so nothing changed. */
  | { readonly _tag: 'CopyFailed'; readonly folder: string; readonly cause: unknown }

export type OpenedDatabase = {
  readonly db: SqliteSyncDatabase
  /** Whether no database was there. */
  readonly fresh: boolean
  /** The copy made before this version changed it, when one was needed. */
  readonly copy: string | null
  readonly close: () => void
}

type Opened =
  | { readonly ok: true; readonly value: OpenedDatabase }
  | { readonly ok: false; readonly failure: DatabaseFailure }

/** Marks a database the application opened, so that the first opening of an older one is known. */
const OPENED_BY_APPLICATION = 1
/** How many copies are kept: the newest. */
const COPIES = 3
/** How long to wait for a process that just stopped to let go of the database. */
const WAIT_MS = 5000

const newestMigration = (folder: string): number => {
  const journal = JSON.parse(readFileSync(join(folder, 'meta', '_journal.json'), 'utf8')) as {
    entries: { when: number }[]
  }
  return Math.max(...journal.entries.map((it) => it.when))
}

/** The date of the last change of shape of the database, or 0 for an empty one. */
function lastMigration(sqlite: DatabaseSync): number {
  const known = sqlite
    .prepare("select 1 from sqlite_master where name = '__drizzle_migrations'")
    .get()
  if (known === undefined) return 0
  const row = sqlite.prepare('select max(created_at) as at from __drizzle_migrations').get()
  return Number(row?.['at'] ?? 0)
}

/** Copies the database whole, under its final name only once the copy is complete. */
async function copyTo(sqlite: DatabaseSync, folder: string, now: Date): Promise<string> {
  mkdirSync(folder, { recursive: true, mode: 0o700 })
  const path = join(folder, `wica-${now.toISOString().replaceAll(/[:.]/g, '-')}.sqlite`)
  const unfinished = `${path}.unfinished`
  try {
    await backup(sqlite, unfinished)
    renameSync(unfinished, path)
  } catch (error) {
    rmSync(unfinished, { force: true })
    throw error
  }
  const copies = readdirSync(folder)
    .filter((name) => /^wica-.*[.]sqlite$/.test(name))
    .toSorted()
  for (const old of copies.slice(0, -COPIES)) rmSync(join(folder, old), { force: true })
  return path
}

const busy = (error: unknown) =>
  /database is locked/.test(error instanceof Error ? error.message : String(error))

/**
 * Opens the database at `path`, and holds it alone until it closes: no other program writes in it
 * meanwhile. One this version changes, or that the application never opened, is copied in `copies`
 * first. On a failure the database is as it was.
 */
export async function openDatabase(options: {
  readonly path: string
  readonly migrations: string
  readonly copies: string
  readonly now?: () => Date
}): Promise<Opened> {
  const { path, migrations } = options
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 })
  const fresh = !existsSync(path) || statSync(path).size === 0
  const sqlite = new DatabaseSync(path, { enableForeignKeyConstraints: false, timeout: WAIT_MS })
  const failed = (failure: DatabaseFailure): Opened => {
    sqlite.close()
    return { ok: false, failure }
  }
  try {
    sqlite.exec('PRAGMA locking_mode = EXCLUSIVE')
    // The first transaction takes the lock, which stays until the database closes.
    sqlite.exec('begin exclusive; commit')
    sqlite.exec('PRAGMA journal_mode = WAL')
  } catch (error) {
    if (busy(error)) return failed({ _tag: 'DatabaseInUse' })
    sqlite.close()
    throw error
  }
  try {
    const last = lastMigration(sqlite)
    const newest = newestMigration(migrations)
    if (last > newest) return failed({ _tag: 'DatabaseNewer' })
    const mark = Number(sqlite.prepare('PRAGMA user_version').get()?.['user_version'] ?? 0)
    let copy: string | null = null
    if (!fresh && (last < newest || mark < OPENED_BY_APPLICATION)) {
      try {
        copy = await copyTo(sqlite, options.copies, (options.now ?? (() => new Date()))())
      } catch (cause) {
        return failed({ _tag: 'CopyFailed', folder: options.copies, cause })
      }
    }
    const db = migrateDatabase(sqlite, migrations)
    if (mark < OPENED_BY_APPLICATION) sqlite.exec(`PRAGMA user_version = ${OPENED_BY_APPLICATION}`)
    return { ok: true, value: { db, fresh, copy, close: () => sqlite.close() } }
  } catch (error) {
    sqlite.close()
    throw error
  }
}
