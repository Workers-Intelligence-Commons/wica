import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, test } from 'bun:test'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { migrate as migrateSqlite } from 'drizzle-orm/bun-sqlite/migrator'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'

// ADR 0025 renamed values that a database written before it holds. Rows written with the old
// values are put in a migrated database, and the renaming migration runs on them again, as it
// runs on a database that held them when it was upgraded.

const folder = (dialect: string) =>
  fileURLToPath(new URL(`../migrations/${dialect}`, import.meta.url))

const renaming = (dialect: string) =>
  readFileSync(`${folder(dialect)}/0014_rename_values_to_wica.sql`, 'utf8')
    .split('--> statement-breakpoint')
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0)

/** The rows a database held before the renaming, with `at` written as its dialect writes a time. */
const before = (at: string) => [
  `INSERT INTO people (id, name, created_at) VALUES ('p1', 'Ada', ${at})`,
  `INSERT INTO api_keys (id, person_id, token_hash, name, rights, created_at) VALUES
     ('all', 'p1', 'h1', 'all', 'hub', ${at}),
     ('mixed', 'p1', 'h2', 'mixed', 'agents hub machines', ${at}),
     ('narrow', 'p1', 'h3', 'narrow', 'agents', ${at}),
     ('lookalike', 'p1', 'h4', 'lookalike', 'hubs github', ${at})`,
  `INSERT INTO agent_queue (agent_id, seq, wake, queued_at) VALUES
     ('a1', 1, '{"source":{"kind":"hub"},"input":{"type":"resume"}}', ${at}),
     ('a1', 2, '{"source":{"kind":"person"},"input":{"type":"message","text":"the hub"}}', ${at})`,
  `INSERT INTO health_probes (id, checked_at, count) VALUES ('hub', ${at}, 3)`,
]

const expected = {
  rights: [
    { id: 'all', rights: 'wica' },
    { id: 'lookalike', rights: 'hubs github' },
    { id: 'mixed', rights: 'agents wica machines' },
    { id: 'narrow', rights: 'agents' },
  ],
  wakes: [
    { seq: 1, wake: '{"source":{"kind":"wica"},"input":{"type":"resume"}}' },
    { seq: 2, wake: '{"source":{"kind":"person"},"input":{"type":"message","text":"the hub"}}' },
  ],
  health: [{ id: 'wica', count: 3 }],
}

const reads = {
  rights: 'SELECT id, rights FROM api_keys ORDER BY id',
  wakes: 'SELECT seq, wake FROM agent_queue ORDER BY seq',
  health: 'SELECT id, count FROM health_probes',
}

describe('the migration that renames stored values to wica', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    await migratePglite(drizzlePglite(client), { migrationsFolder: folder('postgres') })
    for (const statement of [...before("'2026-01-01T00:00:00Z'"), ...renaming('postgres')])
      await client.exec(statement)
    const read = async (sql: string) => (await client.query(sql)).rows
    expect(await read(reads.rights)).toEqual(expected.rights)
    expect(await read(reads.wakes)).toEqual(expected.wakes)
    expect(await read(reads.health)).toEqual(expected.health)
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    migrateSqlite(drizzleSqlite(client), { migrationsFolder: folder('sqlite') })
    for (const statement of [...before('1'), ...renaming('sqlite')]) client.run(statement)
    const read = (sql: string) => client.query(sql).all()
    expect(read(reads.rights)).toEqual(expected.rights)
    expect(read(reads.wakes)).toEqual(expected.wakes)
    expect(read(reads.health)).toEqual(expected.health)
    client.close()
  })
})
