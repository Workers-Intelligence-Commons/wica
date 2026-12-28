// A Wica as the code of 9405ece wrote it, the last one before what the tables name became rows
// (ADR 0082): a row of every table and of every kind, frozen, so that later code never rewrites it.

import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import type { PostgresDatabase, SqliteDatabase } from '../../src/storage.ts'
import { startMiniflare } from '../miniflare.ts'
import frozen from './wica-of-9405ece.json' with { type: 'json' }

type Row = Record<string, unknown>
export type Rows = Readonly<Record<string, readonly Row[]>>

/** The rows of each table, as SQLite held them. */
export const OLDER: Rows = frozen as unknown as Rows

/** The last migration of 9405ece. */
const LAST = 47

function statements(dialect: string, from: number, to: number): string[] {
  const folder = fileURLToPath(new URL(`../../migrations/${dialect}`, import.meta.url))
  const journal = JSON.parse(readFileSync(`${folder}/meta/_journal.json`, 'utf8')) as {
    entries: { idx: number; tag: string }[]
  }
  return journal.entries
    .filter(({ idx }) => idx >= from && idx <= to)
    .flatMap(({ tag }) =>
      readFileSync(`${folder}/${tag}.sql`, 'utf8')
        .split('--> statement-breakpoint')
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0),
    )
}

export type Upgraded = {
  readonly db: PostgresDatabase | SqliteDatabase
  readonly query: (sql: string) => Promise<Row[]>
  readonly close: () => Promise<void>
}

const insert = (table: string, row: Row, mark: (i: number) => string) =>
  `INSERT INTO "${table}" (${Object.keys(row).map((key) => `"${key}"`)}) ${mark(0) === '$1' ? 'OVERRIDING SYSTEM VALUE ' : ''}VALUES (${Object.keys(row).map((_, i) => mark(i))})`

/** The tables whose rows others name come first, where the keys are checked as rows arrive. */
const FIRST = [
  'people',
  'organizations',
  'rooms',
  'conversations',
  'oauth_clients',
  'directory_groups',
  'connectors',
  'connector_accounts',
  'shelf_things',
]
const place = (table: string) => (FIRST.includes(table) ? FIRST.indexOf(table) : FIRST.length)
const ordered = (rows: Rows) => Object.entries(rows).toSorted(([a], [b]) => place(a) - place(b))

/**
 * Each opens a database of that code, or of the one whose last migration is `last`, with `rows`,
 * then runs every migration that came after.
 */
export const upgraded: Readonly<
  Record<'sqlite' | 'd1' | 'postgres', (rows?: Rows, last?: number) => Promise<Upgraded>>
> = {
  async sqlite(rows = OLDER, last = LAST) {
    const client = new Database(':memory:')
    for (const statement of statements('sqlite', 0, last)) client.run(statement)
    for (const [table, held] of ordered(rows))
      for (const row of held)
        client.query(insert(table, row, () => '?')).run(...(Object.values(row) as never[]))
    client.run('BEGIN')
    for (const statement of statements('sqlite', last + 1, Infinity)) client.run(statement)
    client.run('COMMIT')
    client.run('PRAGMA foreign_keys = ON')
    return {
      db: drizzleSqlite(client),
      query: async (sql) => client.query<Row, []>(sql).all(),
      close: async () => client.close(),
    }
  },
  async d1(rows = OLDER, last = LAST) {
    const id = crypto.randomUUID()
    const miniflare = startMiniflare({
      workers: [
        {
          config: {
            name: id,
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
            env: { DB: { type: 'd1', id } },
          },
        },
      ],
    })
    const d1 = (await miniflare.getD1Database('DB')) as unknown as Parameters<typeof drizzleD1>[0]
    await d1.batch(statements('sqlite', 0, last).map((statement) => d1.prepare(statement)))
    for (const [table, held] of ordered(rows))
      if (held.length > 0)
        await d1.batch(
          held.map((row) => d1.prepare(insert(table, row, () => '?')).bind(...Object.values(row))),
        )
    // As Wrangler and Drizzle do, one migration is one batch.
    await d1.batch(statements('sqlite', last + 1, Infinity).map((it) => d1.prepare(it)))
    return {
      db: drizzleD1(d1),
      query: async (sql) => (await d1.prepare(sql).all<Row>()).results,
      close: () => miniflare.dispose(),
    }
  },
  async postgres(rows = OLDER, last = LAST) {
    const client = new PGlite()
    for (const statement of statements('postgres', 0, last)) await client.exec(statement)
    const types = await client.query<{
      table_name: string
      column_name: string
      data_type: string
    }>(
      "SELECT table_name, column_name, data_type FROM information_schema.columns WHERE table_schema = 'public'",
    )
    const typeOf = new Map(
      types.rows.map((it) => [`${it.table_name}.${it.column_name}`, it.data_type]),
    )
    const written = (table: string, key: string, value: unknown) => {
      const type = typeOf.get(`${table}.${key}`) ?? ''
      if (value === null) return null
      if (type.startsWith('timestamp')) return new Date(value as number).toISOString()
      if (type === 'boolean') return value === 1
      return value
    }
    for (const [table, held] of ordered(rows))
      for (const row of held) {
        const known = Object.fromEntries(
          Object.entries(row)
            .filter(([key]) => typeOf.has(`${table}.${key}`))
            .map(([key, value]) => [key, written(table, key, value)]),
        )
        await client.query(
          insert(table, known, (i) => `$${i + 1}`),
          Object.values(known),
        )
      }
    await client.exec('BEGIN')
    for (const statement of statements('postgres', last + 1, Infinity)) await client.exec(statement)
    await client.exec('COMMIT')
    return {
      db: drizzlePglite(client),
      query: async (sql) => (await client.query<Row>(sql)).rows,
      close: () => client.close(),
    }
  },
}
