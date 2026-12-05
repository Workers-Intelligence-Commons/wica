import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core'
import type { BaseSQLiteDatabase } from 'drizzle-orm/sqlite-core'

/**
 * The databases a storage adapter receives. Each dialect is written against its base type, so one
 * Postgres adapter serves postgres.js and PGlite, and one SQLite adapter serves D1, Durable
 * Objects and bun:sqlite.
 */
export type PostgresDatabase = PgDatabase<PgQueryResultHKT, Record<string, never>>
export type SqliteDatabase = BaseSQLiteDatabase<'sync' | 'async', unknown, Record<string, never>>
/**
 * A SQLite database whose driver runs queries synchronously, as Durable Objects and bun:sqlite do.
 * Only such a driver runs a transaction of several statements: D1 has none.
 */
export type SqliteSyncDatabase = BaseSQLiteDatabase<'sync', unknown, Record<string, never>>

/** A database opened for a conformance suite, already migrated, and how to close it. */
export type OpenDatabase<D> = { readonly db: D; readonly close: () => Promise<void> }

/** Opens a fresh, empty database of each dialect, for the conformance suites of storage ports. */
export type ConformanceDatabases = {
  readonly postgres: () => Promise<OpenDatabase<PostgresDatabase>>
  readonly sqlite: () => Promise<OpenDatabase<SqliteSyncDatabase>>
}
