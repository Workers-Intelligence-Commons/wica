import { and, type Column, type SQL, sql } from 'drizzle-orm'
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
  /**
   * SQLite as Cloudflare D1 runs it: an asynchronous driver with its own limits, such as 100
   * bound parameters per statement. The suites of adapters that serve D1 run on it too.
   */
  readonly d1: () => Promise<OpenDatabase<SqliteDatabase>>
}

/**
 * The items a SQLite statement may bind at most, one parameter each, with room for a few more:
 * D1 takes at most 100 bound parameters per statement.
 */
export const SQLITE_BATCH = 90

/** `items` cut into runs of at most `size`, so that each run fits one statement. */
export function chunks<T>(items: readonly T[], size: number = SQLITE_BATCH): T[][] {
  const runs: T[][] = []
  for (let at = 0; at < items.length; at += size) runs.push(items.slice(at, at + size))
  return runs
}

const present = (column: Pick<Column, 'name'>) => sql`coalesce(${sql.identifier(column.name)}, '')`

/**
 * Columns as a unique index compares them, where a missing value counts as one: a database takes two
 * rows without a value for different ones, though they name the same thing, such as the instance.
 */
export const distinct = (
  first: Pick<Column, 'name'>,
  ...others: readonly Pick<Column, 'name'>[]
): [SQL, ...SQL[]] => {
  return [present(first), ...others.map(present)]
}

/** That at most one of the columns names something, such as the person or the organization of an owner. */
export const oneAtMost = (...columns: readonly Pick<Column, 'name'>[]): SQL => {
  const pairs = columns.flatMap((a, i) => columns.slice(i + 1).map((b) => [a, b] as const))
  const apart = pairs.map(
    ([a, b]) => sql`${sql.identifier(a.name)} is null or ${sql.identifier(b.name)} is null`,
  )
  return apart.length === 1 && apart[0] !== undefined
    ? apart[0]
    : sql`(${sql.join(apart, sql`) and (`)})`
}

/**
 * The rows of a table whose columns hold exactly `values`, where `null` is no value. It compares them
 * as `distinct` lists them, so that index answers it.
 */
export const holds = <V extends Readonly<Record<string, string | null>>>(
  table: { readonly [K in keyof V]: Column },
  values: V,
): SQL | undefined =>
  and(
    ...Object.entries(values).map(([key, value]) => {
      return sql`coalesce(${table[key] as Column}, '') = ${value ?? ''}`
    }),
  )

/** Whether a write failed because a foreign key names a row that is not there. */
export function namesNothing(cause: unknown): boolean {
  for (
    let at = cause;
    typeof at === 'object' && at !== null;
    at = (at as { cause?: unknown }).cause
  ) {
    const { code, message } = at as { code?: unknown; message?: unknown }
    if (code === '23503' || code === 'SQLITE_CONSTRAINT_FOREIGNKEY') return true
    if (typeof message === 'string' && message.includes('FOREIGN KEY constraint failed'))
      return true
  }
  return false
}

/** The rows a statement written for both dialects answers: a Postgres driver may wrap them. */
export async function rowsFrom<R>(
  db: PostgresDatabase | SqliteDatabase,
  query: SQL,
): Promise<readonly R[]> {
  if ('run' in db) return db.all<R & Record<string, unknown>>(query)
  const result: unknown = await db.execute(query)
  return Array.isArray(result) ? (result as R[]) : (result as { rows: R[] }).rows
}

/** Values as the list a statement compares with, which must hold at least one. */
export const listed = (values: readonly string[]): SQL =>
  sql.join(
    values.map((it) => sql`${it}`),
    sql`, `,
  )
