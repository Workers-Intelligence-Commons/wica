import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, test } from 'bun:test'
import { startMiniflare } from './miniflare.ts'

// ADR 0078: nobody gives a conversation to the commons from Wica any more, and migration 45 drops the
// marks of the conversations given and the withdrawals, which only the text for giving had. What a
// withdrawal ended must not come back in force, and every other acceptance stays.

const LAST_BEFORE = 44
const MIGRATION = 45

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

/** Answers before the migration, with `at` written as the dialect writes a time. */
const before = (at: string) => [
  `INSERT INTO contributions (conversation_id, person_id, version, contributed_at) VALUES ('c1', 'ada', '1', ${at})`,
  `INSERT INTO consent_events (person_id, consent_id, kind, version, at) VALUES
     ('ada', 'terms', 'accept', 'v1', ${at}),
     ('ada', 'giving', 'accept', 'g1', ${at}),
     ('bob', 'giving', 'accept', 'g2', ${at}),
     ('ada', 'giving', 'withdraw', NULL, ${at}),
     ('ada', 'terms', 'accept', 'v2', ${at}),
     ('eve', 'giving', 'withdraw', NULL, ${at}),
     ('eve', 'giving', 'accept', 'g3', ${at})`,
]

const LEFT = ['v1', 'g2', 'v2', 'g3']
const KEPT = 'SELECT version FROM consent_events ORDER BY id'
/** An acceptance written after the migration, which comes after the others. */
const after = (at: string) =>
  `INSERT INTO consent_events (person_id, consent_id, version, at) VALUES ('ada', 'terms', 'v3', ${at})`

describe('the migration that removes giving to the commons', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    for (const statement of [
      ...statements('postgres', 0, LAST_BEFORE),
      ...before("'2026-01-01T00:00:00Z'"),
      ...statements('postgres', MIGRATION, MIGRATION),
      after("'2026-12-27T00:00:00Z'"),
    ])
      await client.exec(statement)
    const kept = await client.query<{ version: string }>(KEPT)
    expect(kept.rows.map((row) => row.version)).toEqual([...LEFT, 'v3'])
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    for (const statement of [
      ...statements('sqlite', 0, LAST_BEFORE),
      ...before(String(Date.UTC(2026, 0, 1))),
      ...statements('sqlite', MIGRATION, MIGRATION),
      after(String(Date.UTC(2026, 11, 27))),
    ])
      client.run(statement)
    expect(
      client
        .query<{ version: string }, []>(KEPT)
        .all()
        .map((row) => row.version),
    ).toEqual([...LEFT, 'v3'])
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
            env: { DB: { type: 'd1', id: 'contributions-migration' } },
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
        after(String(Date.UTC(2026, 11, 27))),
      ])
        await d1.prepare(statement).run()
      const kept = await d1.prepare(KEPT).all<{ version: string }>()
      expect(kept.results.map((row) => row.version)).toEqual([...LEFT, 'v3'])
    } finally {
      await miniflare.dispose()
    }
  })
})
