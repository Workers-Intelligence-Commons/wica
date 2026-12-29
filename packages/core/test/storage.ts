import { Database } from 'bun:sqlite'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { migrate as migrateSqlite } from 'drizzle-orm/bun-sqlite/migrator'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { migrate as migrateD1 } from 'drizzle-orm/d1/migrator'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import { withCast } from '../src/known-rows.ts'
import type { ConformanceDatabases } from '../src/storage.ts'
import { startMiniflare } from './miniflare.ts'

const migrations = (dialect: string) =>
  fileURLToPath(new URL(`../migrations/${dialect}`, import.meta.url))

type D1 = Parameters<typeof drizzleD1>[0]

/**
 * One D1 database in Miniflare for the whole test run, migrated once: each test empties its tables
 * before it starts, since starting Miniflare and migrating takes longer than a test.
 */
let sharedD1: Promise<{ readonly d1: D1; readonly tables: readonly string[] }> | undefined

async function startD1() {
  const miniflare = startMiniflare({
    workers: [
      {
        config: {
          name: 'conformance',
          compatibilityDate: '2026-01-01',
          manifest: {
            mainModule: 'index.js',
            modules: {
              'index.js': {
                type: 'esm',
                contents: 'export default { fetch: () => new Response() }',
              },
            },
          },
          env: { DB: { type: 'd1', id: 'conformance' } },
        },
      },
    ],
  })
  const d1 = (await miniflare.getD1Database('DB')) as unknown as D1
  await migrateD1(drizzleD1(d1), { migrationsFolder: migrations('sqlite') })
  const listed = await d1
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' " +
        "AND name NOT LIKE '\\_%' ESCAPE '\\' AND name <> 'd1_migrations'",
    )
    .all<{ name: string }>()
  return { d1, tables: listed.results.map((row: { name: string }) => row.name) }
}

/** A new SQLite database as the migrations leave it, which each test opens a copy of. */
let migratedSqlite: Uint8Array | undefined

function migrated(): Uint8Array {
  const client = new Database(':memory:')
  migrateSqlite(drizzleSqlite(client), { migrationsFolder: migrations('sqlite') })
  const copy = client.serialize()
  client.close()
  return copy
}

/** The same for Postgres, whose migrations take several seconds on a busy computer. */
let migratedPostgres: ReturnType<typeof postgresMigrated> | undefined

async function postgresMigrated() {
  const client = new PGlite()
  await migratePglite(drizzlePglite(client), { migrationsFolder: migrations('postgres') })
  const copy = await client.dumpDataDir('none')
  await client.close()
  return copy
}

/**
 * Another driver of SQLite for the suites, such as the one of the desktop application: the module
 * that `WICA_TEST_SQLITE` names opens its databases.
 */
const otherSqlite = process.env['WICA_TEST_SQLITE']

/** Fresh databases, migrated like a new server: PGlite for Postgres, bun:sqlite and D1 for SQLite. */
export const databases: ConformanceDatabases = {
  async postgres() {
    const client = new PGlite({ loadDataDir: await (migratedPostgres ??= postgresMigrated()) })
    await client.waitReady
    return { db: drizzlePglite(client), close: () => client.close() }
  },
  async sqlite() {
    if (otherSqlite) {
      const { openSqlite } = (await import(otherSqlite)) as {
        openSqlite: ConformanceDatabases['sqlite']
      }
      return openSqlite()
    }
    const client = Database.deserialize((migratedSqlite ??= migrated()))
    const db = drizzleSqlite(client)
    client.run('PRAGMA foreign_keys = ON')
    return { db, close: async () => client.close() }
  },
  async d1() {
    const { d1, tables } = await (sharedD1 ??= startD1())
    await d1.batch([
      // The tables empty in any order: the foreign keys are checked once the batch ends.
      d1.prepare('PRAGMA defer_foreign_keys = true'),
      ...tables.map((table: string) => d1.prepare(`DELETE FROM "${table}"`)),
    ])
    // The shared database stays open: once closed, this one refuses every statement, as a
    // database that is gone does.
    let closed = false
    const opened = new Proxy(d1, {
      get(target, key) {
        if (closed) throw new Error('D1 is closed')
        const found: unknown = Reflect.get(target, key)
        return typeof found === 'function' ? found.bind(target) : found
      },
    })
    return {
      db: drizzleD1(opened),
      close: async () => {
        closed = true
      },
    }
  },
}

/** The same databases, where the people the tests speak of are already known, and nothing else. */
export const peopled: ConformanceDatabases = withCast(databases, {
  people: [
    'local',
    'ada',
    'bob',
    'carl',
    'carol',
    'cy',
    'dee',
    'eve',
    'olga',
    'vic',
    'zoe',
    'alice',
    'mallory',
    'founder',
    'gone',
    'newcomer',
    'owner',
    'admin',
    'member',
    'viewer',
    'guest:g',
    'guest:g1',
  ],
  organizations: [],
  rooms: {},
})

/**
 * Starts D1 and prepares Postgres before the tests of a file, in a `beforeAll` with a limit of its own:
 * either takes longer than Bun's five seconds on a busy computer, and no test should.
 */
export const START_MS = 60_000
export async function started(): Promise<void> {
  await (await databases.d1()).close()
  await (await databases.postgres()).close()
}
