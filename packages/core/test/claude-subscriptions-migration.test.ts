import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, test } from 'bun:test'
import { startMiniflare } from './miniflare.ts'

// ADR 0045: Wica no longer signs in to Claude subscriptions, and its migration 28 deletes the
// Anthropic subscription credentials a database holds, on every storage, while an Anthropic API
// key and the other providers' sign-ins stay. The same migration adds the model servers of ADR
// 0049, which start empty.

const LAST_BEFORE = 27
const MIGRATION = 28

const folder = (dialect: string) =>
  fileURLToPath(new URL(`../migrations/${dialect}`, import.meta.url))

/** The statements of every migration from `from` to `last` included, in order. */
function statements(dialect: string, from: number, last: number): string[] {
  const journal = JSON.parse(readFileSync(`${folder(dialect)}/meta/_journal.json`, 'utf8')) as {
    entries: { idx: number; tag: string }[]
  }
  return journal.entries
    .filter((entry) => entry.idx >= from && entry.idx <= last)
    .flatMap((entry) =>
      readFileSync(`${folder(dialect)}/${entry.tag}.sql`, 'utf8')
        .split('--> statement-breakpoint')
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0),
    )
}

/** Secrets before the migration, with `at` written as the dialect writes a time. */
const before = (at: string) => [
  `INSERT INTO secrets (id, owner_kind, owner_id, name, kind, nonce, ciphertext, wrapped_key, master_key_id, version, created_at, updated_at) VALUES
     ('s1', 'person', 'ada', 'model:anthropic', 'oauth', 'n', 'c', 'w', 'm', 1, ${at}, ${at}),
     ('s2', 'organization', 'acme', 'model:anthropic', 'oauth', 'n', 'c', 'w', 'm', 1, ${at}, ${at}),
     ('s3', 'person', 'bob', 'model:anthropic', 'key', 'n', 'c', 'w', 'm', 1, ${at}, ${at}),
     ('s4', 'person', 'ada', 'model:openai-codex', 'oauth', 'n', 'c', 'w', 'm', 1, ${at}, ${at}),
     ('s5', 'person', 'ada', 'connector:notion', 'oauth', 'n', 'c', 'w', 'm', 1, ${at}, ${at})`,
]

const LEFT = ['s3', 's4', 's5']
const KEPT = 'SELECT id FROM secrets ORDER BY id'
const SERVERS = 'SELECT count(*) AS n FROM model_servers'

describe('the migration that deletes the Claude subscriptions', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    for (const statement of [
      ...statements('postgres', 0, LAST_BEFORE),
      ...before("'2026-01-01T00:00:00Z'"),
      ...statements('postgres', MIGRATION, MIGRATION),
    ])
      await client.exec(statement)
    const kept = await client.query<{ id: string }>(KEPT)
    expect(kept.rows.map((row) => row.id)).toEqual(LEFT)
    expect((await client.query<{ n: number }>(SERVERS)).rows[0]?.n).toBe(0)
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    for (const statement of [
      ...statements('sqlite', 0, LAST_BEFORE),
      ...before(String(Date.UTC(2026, 0, 1))),
      ...statements('sqlite', MIGRATION, MIGRATION),
    ])
      client.run(statement)
    expect(
      client
        .query<{ id: string }, []>(KEPT)
        .all()
        .map((row) => row.id),
    ).toEqual(LEFT)
    expect(client.query<{ n: number }, []>(SERVERS).get()?.n).toBe(0)
    client.close()
  })

  test('on D1', async () => {
    const miniflare = startMiniflare({
      workers: [
        {
          config: {
            name: 'migration',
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
            env: { DB: { type: 'd1', id: 'claude-subscriptions-migration' } },
          },
        },
      ],
    })
    try {
      const d1 = await miniflare.getD1Database('DB')
      for (const statement of [
        ...statements('sqlite', 0, LAST_BEFORE),
        ...before(String(Date.UTC(2026, 0, 1))),
        ...statements('sqlite', MIGRATION, MIGRATION),
      ])
        await d1.prepare(statement).run()
      const kept = await d1.prepare(KEPT).all<{ id: string }>()
      expect(kept.results.map((row) => row.id)).toEqual(LEFT)
      expect((await d1.prepare(SERVERS).first<{ n: number }>())?.n).toBe(0)
    } finally {
      await miniflare.dispose()
    }
  })
})
