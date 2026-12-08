import { Database } from 'bun:sqlite'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { migrate as migrateSqlite } from 'drizzle-orm/bun-sqlite/migrator'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import type { ConformanceDatabases } from '../src/storage.ts'

const migrations = (dialect: string) =>
  fileURLToPath(new URL(`../migrations/${dialect}`, import.meta.url))

/** Fresh in-memory databases, migrated like a new server: PGlite for Postgres, bun:sqlite for SQLite. */
export const databases: ConformanceDatabases = {
  async postgres() {
    const client = new PGlite()
    const db = drizzlePglite(client)
    await migratePglite(db, { migrationsFolder: migrations('postgres') })
    return { db, close: () => client.close() }
  },
  async sqlite() {
    const client = new Database(':memory:')
    const db = drizzleSqlite(client)
    migrateSqlite(db, { migrationsFolder: migrations('sqlite') })
    return { db, close: async () => client.close() }
  },
}
