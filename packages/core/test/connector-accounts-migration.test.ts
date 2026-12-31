import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, test } from 'bun:test'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { postgresConnectorStore } from '../src/connectors/adapters/postgres/store.ts'
import { sqliteConnectorStore } from '../src/connectors/adapters/sqlite/store.ts'
import type { ConnectorStore } from '../src/connectors/port.ts'

// ADR 0024 gave each Connector accounts. A database written before holds Connectors with their
// credential on the Connector itself, and a sign-in may be in progress: the migration turns each
// Connector into one account of itself, and the store reads them, once every later migration ran
// too, as the port promises.

const folder = (dialect: string) =>
  fileURLToPath(new URL(`../migrations/${dialect}`, import.meta.url))

/** The statements of every migration up to `last` included, in order. */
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

/** The rows of a database before the migration, with `at` written as its dialect writes a time. */
const before = (at: string) => [
  `INSERT INTO people (id, name, created_at) VALUES ('ada', 'Ada', ${at}), ('bob', 'Bob', ${at})`,
  `INSERT INTO organizations (id, name, created_at) VALUES ('acme', 'Acme', ${at})`,
  `INSERT INTO connectors (id, name, url, owner_key, visibility_key, auth, status, client_token_url, client_id, created_by, created_at, updated_at) VALUES
     ('c1', 'notion', 'https://mcp.notion.com/mcp', 'person:ada', 'private', 'oauth', 'ready', 'https://auth.example/token', 'client-1', 'ada', ${at}, ${at}),
     ('c2', 'notes', 'https://notes.example/mcp', 'organization:acme', 'organization:acme', 'key', 'sign-in', NULL, NULL, 'bob', ${at}, ${at})`,
  `INSERT INTO connector_sign_ins (state, connector_id, person_id, verifier, redirect_url, server_url, client_id, discovery, created_at, expires_at) VALUES
     ('s1', 'c1', 'ada', 'verifier', 'https://wica.example/api/connectors/callback', 'https://mcp.notion.com/mcp', 'client-1', '{}', ${at}, ${at})`,
]

const at = new Date('2026-01-01T00:00:00Z')

async function expectMigrated(store: ConnectorStore) {
  const ada = await store.get('c1')
  expect(ada).toEqual({
    ok: true,
    value: {
      id: 'c1',
      name: 'notion',
      url: 'https://mcp.notion.com/mcp',
      catalogId: null,
      machineId: null,
      placement: { owner: { kind: 'person', personId: 'ada' }, visibility: { level: 'private' } },
      accounts: [
        {
          id: 'c1',
          connectorId: 'c1',
          label: 'notion',
          auth: 'oauth',
          status: 'ready',
          client: { tokenUrl: 'https://auth.example/token', clientId: 'client-1' },
          createdBy: 'ada',
          createdAt: at,
          updatedAt: at,
        },
      ],
      createdBy: 'ada',
      createdAt: at,
      updatedAt: at,
    },
  })
  const acme = await store.get('c2')
  expect(acme.ok && acme.value?.accounts).toEqual([
    expect.objectContaining({ id: 'c2', label: 'notes', auth: 'key', status: 'sign-in' }),
  ])
  // The sign-in in progress finishes on the account its Connector became.
  const taken = await store.takeSignIn('s1', new Date('2025-12-31T00:00:00Z'))
  expect(taken.ok && taken.value).toEqual(
    expect.objectContaining({ state: 's1', connectorId: 'c1', accountId: 'c1' }),
  )
}

describe('the migration that gives Connectors accounts', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    for (const statement of [
      ...statements('postgres', 0, 16),
      ...before(`'${at.toISOString()}'`),
      ...statements('postgres', 17, Number.POSITIVE_INFINITY),
    ])
      await client.exec(statement)
    await expectMigrated(postgresConnectorStore(drizzlePglite(client)))
    await client.close()
  })

  test('on SQLite', async () => {
    const client = new Database(':memory:')
    for (const statement of [
      ...statements('sqlite', 0, 16),
      ...before(String(at.getTime())),
      ...statements('sqlite', 17, Number.POSITIVE_INFINITY),
    ])
      client.run(statement)
    await expectMigrated(sqliteConnectorStore(drizzleSqlite(client)))
    client.close()
  })
})
