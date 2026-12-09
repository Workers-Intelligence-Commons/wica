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

// ADR 0023 made the conversation the stored unit. A database written before it is migrated up to
// the migration before, holds agents, a sub-agent and loose threads, and then takes the migration.

/** The statements of each migration of `dialect` up to `last`, in order. */
const statementsUpTo = (dialect: string, last: number) => {
  const journal = JSON.parse(readFileSync(`${folder(dialect)}/meta/_journal.json`, 'utf8')) as {
    entries: { idx: number; tag: string }[]
  }
  return journal.entries
    .filter((entry) => entry.idx <= last)
    .flatMap((entry) =>
      readFileSync(`${folder(dialect)}/${entry.tag}.sql`, 'utf8')
        .split('--> statement-breakpoint')
        .map((statement) => statement.trim())
        .filter((statement) => statement.length > 0),
    )
}

/** The rows a database held before ADR 0023, with `at` and `yes` as its dialect writes them. */
const beforeConversations = (at: (minute: number) => string, yes: string, no: string) => {
  const row = (id: string, owner: string, kind: string, parent: string, name: string, m: number) =>
    `('${id}', '${owner}', NULL, '${kind}', ${parent}, '${name}', '', NULL, 'fixed', ${no}, NULL, NULL, ${at(m)}, '', 0, NULL, NULL, ${no})`
  return [
    `INSERT INTO people (id, name, created_at) VALUES ('ada', 'Ada', ${at(0)})`,
    `INSERT INTO agents (id, owner, organization_id, kind, parent_id, name, instructions, model, tool_mode, stopped, webhook_token, promoted_to, created_at, memory, queue_seq, claim_holder, claim_until, stop_requested) VALUES
       ${row('a1', 'ada', 'agent', 'NULL', 'Paperwork', 0)},
       ${row('s1', 'ada', 'sub-agent', `'a1'`, 'Helper', 1)},
       ${row('t1', 'ada', 'thread', 'NULL', 'Tax question', 2)},
       ${row('t2', 'ada', 'thread', 'NULL', 'Train times', 3)},
       ${row('g1', 'guest:x', 'thread', 'NULL', 'Hello', 4)}`,
    `UPDATE agents SET stopped = ${yes}, promoted_to = 'a1' WHERE id = 't2'`,
    // Ada's index held her agent and sub-agent, at positions 1 and 2.
    `INSERT INTO sync_streams (stream, head, floor) VALUES ('index:ada', 2, 0)`,
    `INSERT INTO sync_changes (stream, position, key, value) VALUES
       ('index:ada', 1, 'agent:a1', '{"id":"a1"}'), ('index:ada', 2, 'agent:s1', '{"id":"s1"}')`,
    `INSERT INTO sync_entries (stream, key, position, value) VALUES
       ('index:ada', 'agent:a1', 1, '{"id":"a1"}'), ('index:ada', 'agent:s1', 2, '{"id":"s1"}')`,
    `INSERT INTO api_keys (id, person_id, token_hash, name, rights, created_at) VALUES
       ('k1', 'ada', 'h1', 'k1', 'thread.see thread.talk agent.see', ${at(0)}),
       ('k2', 'ada', 'h2', 'k2', 'agent.manage thread.promote wica', ${at(0)})`,
  ]
}

const pgTime = (minute: number) => `'${new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString()}'`
const sqliteTime = (minute: number) => String(Date.UTC(2026, 0, 1, 0, minute))

const conversationReads = {
  conversations:
    'SELECT id, agent, title, branched_from AS "branchedFrom" FROM conversations ORDER BY id',
  streams: 'SELECT stream, head FROM sync_streams ORDER BY stream',
  changes: 'SELECT stream, position, key FROM sync_changes ORDER BY stream, position',
  entries: `SELECT stream, key, position, value FROM sync_entries WHERE key LIKE 'conversation:%' ORDER BY stream, key`,
  rights: 'SELECT id, rights FROM api_keys ORDER BY id',
}

const listed = (id: string, title: string, minute: number, stopped: boolean) => ({
  id,
  organizationId: null,
  model: null,
  stopped,
  createdAt: new Date(Date.UTC(2026, 0, 1, 0, minute)).toISOString(),
  title,
  branchedFrom: null,
})

function expectConversations(read: Record<keyof typeof conversationReads, unknown[]>) {
  expect(read.conversations).toEqual([
    { id: 'a1', agent: 'agent', title: 'Paperwork', branchedFrom: null },
    { id: 'g1', agent: null, title: 'Hello', branchedFrom: null },
    { id: 's1', agent: 'sub-agent', title: 'Helper', branchedFrom: null },
    { id: 't1', agent: null, title: 'Tax question', branchedFrom: null },
    { id: 't2', agent: null, title: 'Train times', branchedFrom: null },
  ])
  expect(read.streams).toEqual([
    { stream: 'index:ada', head: 4 },
    { stream: 'index:guest:x', head: 1 },
  ])
  expect(read.changes).toEqual([
    { stream: 'index:ada', position: 1, key: 'agent:a1' },
    { stream: 'index:ada', position: 2, key: 'agent:s1' },
    { stream: 'index:ada', position: 3, key: 'conversation:t1' },
    { stream: 'index:ada', position: 4, key: 'conversation:t2' },
    { stream: 'index:guest:x', position: 1, key: 'conversation:g1' },
  ])
  const entries = read.entries as { stream: string; key: string; position: number; value: string }[]
  expect(entries.map(({ value, ...rest }) => ({ ...rest, value: JSON.parse(value) }))).toEqual([
    {
      stream: 'index:ada',
      key: 'conversation:t1',
      position: 3,
      value: listed('t1', 'Tax question', 2, false),
    },
    {
      stream: 'index:ada',
      key: 'conversation:t2',
      position: 4,
      value: listed('t2', 'Train times', 3, true),
    },
    {
      stream: 'index:guest:x',
      key: 'conversation:g1',
      position: 1,
      value: listed('g1', 'Hello', 4, false),
    },
  ])
  // What a key may do after the rename: a right named twice gives nothing more, so the set counts.
  const rights = read.rights as { id: string; rights: string }[]
  expect(
    rights.map(({ id, rights: words }) => ({
      id,
      rights: [...new Set(words.split(' '))].toSorted(),
    })),
  ).toEqual([
    { id: 'k1', rights: ['conversation.see', 'conversation.talk'] },
    { id: 'k2', rights: ['agent.manage', 'conversation.manage', 'wica'] },
  ])
}

describe('the migration that makes the conversation the stored unit', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    for (const statement of [
      ...statementsUpTo('postgres', 15),
      ...beforeConversations(pgTime, 'true', 'false'),
      ...statementsUpTo('postgres', 16).slice(statementsUpTo('postgres', 15).length),
    ])
      await client.exec(statement)
    const read: Record<string, unknown[]> = {}
    for (const [name, sql] of Object.entries(conversationReads))
      read[name] = (await client.query(sql)).rows
    expectConversations(read as Record<keyof typeof conversationReads, unknown[]>)
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    for (const statement of [
      ...statementsUpTo('sqlite', 15),
      ...beforeConversations(sqliteTime, '1', '0'),
      ...statementsUpTo('sqlite', 16).slice(statementsUpTo('sqlite', 15).length),
    ])
      client.run(statement)
    const read: Record<string, unknown[]> = {}
    for (const [name, sql] of Object.entries(conversationReads))
      read[name] = client.query(sql).all()
    expectConversations(read as Record<keyof typeof conversationReads, unknown[]>)
    client.close()
  })
})

// ADR 0033 gave each agent its own list of Connectors and ended branches. A database written
// before holds an agent, a sub-agent, a conversation and a branch, then takes the migrations.

/** The rows a database held before ADR 0033, with `at` and `no` as its dialect writes them. */
const beforeRewrites = (at: string, no: string) => {
  const row = (id: string, agent: string, parent: string, branchedFrom: string) =>
    `('${id}', 'ada', NULL, ${agent}, ${parent}, '${id}', '', NULL, 'fixed', ${no}, NULL, ${branchedFrom}, NULL, ${at}, '', 0, NULL, NULL, ${no}, NULL)`
  return [
    `INSERT INTO conversations (id, owner, organization_id, agent, parent_id, title, instructions, model, tool_mode, stopped, webhook_token, branched_from, branched_at, created_at, memory, queue_seq, claim_holder, claim_until, stop_requested, deleted_at) VALUES
       ${row('a1', `'agent'`, 'NULL', 'NULL')},
       ${row('s1', `'sub-agent'`, `'a1'`, 'NULL')},
       ${row('c1', 'NULL', 'NULL', 'NULL')},
       ${row('branch-1', 'NULL', 'NULL', `'a1'`)}`,
  ]
}

const rewriteReads =
  'SELECT id, agent, connectors, rewrites, tools_changed AS "toolsChanged" FROM conversations ORDER BY id'

const afterRewrites = (no: unknown) => [
  { id: 'a1', agent: 'agent', connectors: '[]', rewrites: 0, toolsChanged: no },
  // A branch stays as an ordinary conversation without agent.
  { id: 'branch-1', agent: null, connectors: null, rewrites: 0, toolsChanged: no },
  { id: 'c1', agent: null, connectors: null, rewrites: 0, toolsChanged: no },
  { id: 's1', agent: 'sub-agent', connectors: '[]', rewrites: 0, toolsChanged: no },
]

describe('the migrations that give agents their Connectors and end branches', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    for (const statement of [
      ...statementsUpTo('postgres', 22),
      ...beforeRewrites(pgTime(0), 'false'),
      ...statementsUpTo('postgres', 24).slice(statementsUpTo('postgres', 22).length),
    ])
      await client.exec(statement)
    expect((await client.query(rewriteReads)).rows).toEqual(afterRewrites(false))
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    for (const statement of [
      ...statementsUpTo('sqlite', 22),
      ...beforeRewrites(sqliteTime(0), '0'),
      ...statementsUpTo('sqlite', 24).slice(statementsUpTo('sqlite', 22).length),
    ])
      client.run(statement)
    expect(client.query(rewriteReads).all()).toEqual(afterRewrites(0))
    client.close()
  })
})
