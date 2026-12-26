import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { describe, expect, test } from 'bun:test'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { migrate as migrateSqlite } from 'drizzle-orm/bun-sqlite/migrator'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { migrate as migratePglite } from 'drizzle-orm/pglite/migrator'
import { withEarlierPrograms } from '../src/auth/programs.ts'
import { rightsOf } from '../src/authz/port.ts'
import { postgresAgentsStorage, postgresPorts } from '../src/platform/postgres.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../src/platform/sqlite.ts'
import type { WicaPorts } from '../src/wica.ts'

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

/** A role set before it has no moment it was set at, and applies until its end as it did. */
const oldRole = (until: string) =>
  `INSERT INTO temporary_roles (organization_id, person_id, role, until) VALUES ('acme', 'ada', 'admin', ${until})`

describe('the migration that lets temporary roles overlap', () => {
  const read = 'SELECT organization_id, person_id, role FROM temporary_roles'
  const kept = [{ organization_id: 'acme', person_id: 'ada', role: 'admin' }]

  test('keeps those of Postgres', async () => {
    const client = new PGlite()
    for (const statement of statementsUpTo('postgres', 32)) await client.exec(statement)
    await client.exec(oldRole("'2126-01-01T00:00:00Z'"))
    for (const statement of statementsUpTo('postgres', 33).slice(
      statementsUpTo('postgres', 32).length,
    ))
      await client.exec(statement)
    expect((await client.query(`${read} WHERE set_at < until`)).rows).toEqual(kept)
    await client.close()
  })

  test('keeps those of SQLite', () => {
    const client = new Database(':memory:')
    for (const statement of statementsUpTo('sqlite', 32)) client.run(statement)
    client.run(oldRole('4922812800000'))
    for (const statement of statementsUpTo('sqlite', 33).slice(statementsUpTo('sqlite', 32).length))
      client.run(statement)
    expect(
      client.query(`${read} WHERE typeof(set_at) = 'integer' AND set_at < until`).all(),
    ).toEqual(kept)
    client.close()
  })
})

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

// ADR 0056 made the calls of a program follow the rules on tool calls. What was connected before
// goes on sending messages and setting timers without asking, as it did.

const beforeProgramRules = (at: string) => [
  `INSERT INTO people (id, name, created_at) VALUES ('ada', 'Ada', ${at}), ('bob', 'Bob', ${at}), ('eve', 'Eve', ${at})`,
  `INSERT INTO api_keys (id, person_id, token_hash, name, rights, created_at, revoked_at) VALUES
     ('k1', 'ada', 'h1', 'The "script"', 'wica', ${at}, NULL),
     ('k2', 'ada', 'h2', 'Ended', 'wica', ${at}, ${at}),
     ('k3', 'bob', 'h3', 'Machines only', 'machines', ${at}, NULL)`,
  `INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES ('notes', 'Notes', '[]', ${at})`,
  `INSERT INTO oauth_tokens (token_hash, family, kind, client_id, person_id, rights, expires_at) VALUES
     ('t1', 'f', 'access', 'notes', 'eve', 'agents', ${at}),
     ('t2', 'f', 'refresh', 'notes', 'eve', 'agents', ${at})`,
  `INSERT INTO agent_person_settings (person_id, notifications, rules) VALUES
     ('ada', '{"kept":true}', '[{"tool":"x","answer":"deny","reason":"No."}]'), ('eve', '{"kept":true}', NULL)`,
]
const programRules =
  'SELECT person_id AS person, notifications, rules FROM agent_person_settings ORDER BY person_id'
/** Wica then starts on the database, and reads the rules of each person. */
async function readEach(ports: WicaPorts, storage: ReturnType<typeof sqliteAgentsStorage>) {
  const store = withEarlierPrograms(storage(async () => undefined).store, {
    earlier: ports.auth.earlierPrograms,
    rights: rightsOf(ports.authorization, ports.orgs),
  })
  for (const person of ['ada', 'bob', 'eve'])
    expect((await store.permissionRules(person)).ok).toBe(true)
}
const programRule = (program: string, name: string) => ({
  name,
  program,
  tool: ['send_to_conversation', 'set_agent_timer'],
  answer: 'allow',
})
const expectProgramRules = (rows: unknown[]) =>
  expect(
    (rows as { person: string; notifications: string; rules: string }[]).map((row) => ({
      ...row,
      rules: JSON.parse(row.rules),
    })),
  ).toEqual([
    {
      person: 'ada',
      notifications: '{"kept":true}',
      rules: [programRule('key:k1', 'The "script"'), { tool: 'x', answer: 'deny', reason: 'No.' }],
    },
    {
      person: 'eve',
      notifications: '{"kept":true}',
      rules: [programRule('client:notes', 'Notes')],
    },
  ])

const addedRules = (dialect: string) =>
  statementsUpTo(dialect, 34).slice(statementsUpTo(dialect, 33).length)

describe('the migration that lets connected programs go on as they did', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    for (const statement of [
      ...statementsUpTo('postgres', 33),
      ...beforeProgramRules("'2026-01-01T00:00:00Z'"),
      ...addedRules('postgres'),
    ])
      await client.exec(statement)
    const db = drizzlePglite(client)
    await readEach(postgresPorts(db), postgresAgentsStorage(db))
    expectProgramRules((await client.query(programRules)).rows)
    await client.close()
  })

  test('on SQLite', async () => {
    const client = new Database(':memory:')
    for (const statement of [
      ...statementsUpTo('sqlite', 33),
      ...beforeProgramRules('1767225600000'),
      ...addedRules('sqlite'),
    ])
      client.run(statement)
    const db = drizzleSqlite(client)
    await readEach(sqlitePorts(db), sqliteAgentsStorage(db))
    expectProgramRules(client.query(programRules).all())
    client.close()
  })
})

// ADR 0061 keeps each version of a rewritten conversation as a branch. A conversation rewritten
// before shows the journal its last rewrite made, and goes on from it.

const beforeBranches = (at: string, no: string) => [
  `INSERT INTO conversations (id, owner, title, instructions, tool_mode, stopped, rewrites, created_at, memory, queue_seq, stop_requested) VALUES
     ('a1', 'ada', 'Garden', '', 'fixed', ${no}, 2, ${at}, '', 0, ${no}),
     ('c1', 'ada', 'Taxes', '', 'fixed', ${no}, 0, ${at}, '', 0, ${no})`,
]

const branchReads = 'SELECT id, rewrites, branch, branches, earlier FROM conversations ORDER BY id'

const afterBranches = [
  { id: 'a1', rewrites: 2, branch: 2, branches: null, earlier: null },
  { id: 'c1', rewrites: 0, branch: 0, branches: null, earlier: null },
]

describe('the migration that keeps branches and threads', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    const upTo = statementsUpTo('postgres', 35)
    for (const statement of [
      ...upTo,
      ...beforeBranches(pgTime(0), 'false'),
      ...statementsUpTo('postgres', 36).slice(upTo.length),
    ])
      await client.exec(statement)
    expect((await client.query(branchReads)).rows).toEqual(afterBranches)
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    const upTo = statementsUpTo('sqlite', 35)
    for (const statement of [
      ...upTo,
      ...beforeBranches(sqliteTime(0), '0'),
      ...statementsUpTo('sqlite', 36).slice(upTo.length),
    ])
      client.run(statement)
    expect(client.query(branchReads).all()).toEqual(afterBranches)
    client.close()
  })
})

// ADR 0057 makes every agent of the same kind. A sub-agent becomes an agent like the others under
// its own name, or with a number when another agent of its person has it, and one that ended its
// task is put away; its person's index says so, as a change their clients read.

/** An entry of Ada's index as Wica wrote it before the migration. */
const entry = (id: string, kind: string, parent: string, name: string, position: number) =>
  `('index:ada', 'agent:${id}', ${position}, '${JSON.stringify({
    id,
    kind,
    parentId: parent === 'NULL' ? null : parent,
    name,
    stopped: false,
  })}')`

const beforeAgents = (at: string, yes: string, no: string) => {
  return [
    `INSERT INTO conversations (id, owner, agent, parent_id, title, instructions, tool_mode, stopped, created_at, memory, queue_seq, stop_requested) VALUES
       ('a1', 'ada', 'agent', NULL, 'Seeds', '', 'fixed', ${no}, ${at}, '', 0, ${no}),
       ('s1', 'ada', 'sub-agent', 'a1', 'seeds', '', 'fixed', ${yes}, ${at}, '', 0, ${no}),
       ('s2', 'ada', 'sub-agent', 'a1', 'Helper', '', 'fixed', ${no}, ${at}, '', 0, ${no}),
       ('s3', 'ada', 'sub-agent', 's2', 'Seeds', '', 'fixed', ${no}, ${at}, '', 0, ${no}),
       ('b1', 'bob', 'agent', NULL, 'Seeds', '', 'fixed', ${no}, ${at}, '', 0, ${no})`,
    `INSERT INTO sync_streams (stream, head, floor) VALUES ('index:ada', 4, 0)`,
    `INSERT INTO sync_changes (stream, position, key, value) VALUES
       ('index:ada', 1, 'agent:a1', NULL), ('index:ada', 2, 'agent:s1', NULL),
       ('index:ada', 3, 'agent:s2', NULL), ('index:ada', 4, 'agent:s3', NULL)`,
    `INSERT INTO sync_entries (stream, key, position, value) VALUES
       ${entry('a1', 'agent', 'NULL', 'Seeds', 1)}, ${entry('s1', 'sub-agent', 'a1', 'seeds', 2)},
       ${entry('s2', 'sub-agent', 'a1', 'Helper', 3)}, ${entry('s3', 'sub-agent', 's2', 'Seeds', 4)}`,
  ]
}

const agentReads = {
  conversations:
    'SELECT id, agent, parent_id AS "madeBy", title, hidden FROM conversations ORDER BY id',
  head: `SELECT head FROM sync_streams WHERE stream = 'index:ada'`,
  entries: `SELECT key, position, value FROM sync_entries ORDER BY key`,
}

function expectAgents(
  conversations: unknown[],
  head: unknown,
  entries: { key: string; position: number; value: string }[],
  yes: unknown,
  no: unknown,
) {
  expect(conversations).toEqual([
    { id: 'a1', agent: 'agent', madeBy: null, title: 'Seeds', hidden: no },
    { id: 'b1', agent: 'agent', madeBy: null, title: 'Seeds', hidden: no },
    // The one that ended its task is put away; the others take a number after the agent's.
    { id: 's1', agent: 'agent', madeBy: 'a1', title: 'seeds 2', hidden: yes },
    { id: 's2', agent: 'agent', madeBy: 'a1', title: 'Helper', hidden: no },
    { id: 's3', agent: 'agent', madeBy: 's2', title: 'Seeds 3', hidden: no },
  ])
  expect(head).toEqual({ head: 7 })
  expect(entries.map(({ value, ...rest }) => ({ ...rest, value: JSON.parse(value) }))).toEqual([
    {
      key: 'agent:a1',
      position: 1,
      value: { id: 'a1', kind: 'agent', parentId: null, name: 'Seeds', stopped: false },
    },
    {
      key: 'agent:s1',
      position: 5,
      value: { id: 's1', kind: 'agent', name: 'seeds 2', stopped: false, hidden: true },
    },
    {
      key: 'agent:s2',
      position: 6,
      value: { id: 's2', kind: 'agent', name: 'Helper', stopped: false },
    },
    {
      key: 'agent:s3',
      position: 7,
      value: { id: 's3', kind: 'agent', name: 'Seeds 3', stopped: false },
    },
  ])
}

describe('the migration that makes every agent of the same kind', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    const upTo = statementsUpTo('postgres', 37)
    for (const statement of [
      ...upTo,
      ...beforeAgents(pgTime(0), 'true', 'false'),
      ...statementsUpTo('postgres', 38).slice(upTo.length),
    ])
      await client.exec(statement)
    const [conversations, head, entries] = await Promise.all(
      [agentReads.conversations, agentReads.head, agentReads.entries].map(
        async (query) => (await client.query(query)).rows,
      ),
    )
    expectAgents(
      conversations as unknown[],
      (head as unknown[])[0],
      entries as { key: string; position: number; value: string }[],
      true,
      false,
    )
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    const upTo = statementsUpTo('sqlite', 37)
    for (const statement of [
      ...upTo,
      ...beforeAgents(sqliteTime(0), '1', '0'),
      ...statementsUpTo('sqlite', 38).slice(upTo.length),
    ])
      client.run(statement)
    expectAgents(
      client.query(agentReads.conversations).all(),
      client.query(agentReads.head).get(),
      client.query(agentReads.entries).all() as { key: string; position: number; value: string }[],
      1,
      0,
    )
    client.close()
  })
})

// A timer that waits is in its person's index, so that their clients see what is planned change. One
// set before gets its entry, as a change those clients read.

const beforePlanned = (at: string, next: string, no: string) => [
  `INSERT INTO conversations (id, owner, agent, place, title, instructions, tool_mode, stopped, created_at, memory, queue_seq, stop_requested) VALUES
     ('a1', 'ada', 'agent', NULL, 'Garden', '', 'fixed', ${no}, ${at}, '', 0, ${no}),
     ('ch1:a1', 'ada', 'seat', '{"kind":"seat","channel":"ch1","agent":"a1"}', 'Meeting', '', 'fixed', ${no}, ${at}, '', 0, ${no}),
     ('b1', 'bob', 'agent', NULL, 'Seeds', '', 'fixed', ${no}, ${at}, '', 0, ${no}),
     ('e1', 'eve', 'agent', NULL, 'Quiet', '', 'fixed', ${no}, ${at}, '', 0, ${no})`,
  `INSERT INTO sync_streams (stream, head, floor) VALUES ('index:ada', 4, 0), ('index:eve', 2, 0)`,
  `INSERT INTO agent_timers (agent_id, id, set_by, note, next_at, every_ms) VALUES
     ('a1', 't1', 'agent', 'say "hello"', ${next}, 3600000),
     ('a1', 'deadline', 'agent', 'a call', ${next}, NULL),
     ('ch1:a1', 't1', 'agent', 'meet', ${next}, NULL),
     ('b1', 't1', 'person', 'sow', ${next}, NULL),
     ('e1', 'deadline', 'agent', 'a call', ${next}, NULL)`,
]

const plannedReads = {
  streams: 'SELECT stream, head FROM sync_streams ORDER BY stream',
  changes: 'SELECT stream, position, key, value FROM sync_changes ORDER BY stream, position',
  entries: 'SELECT stream, position, key, value FROM sync_entries ORDER BY stream, position',
}

function expectPlanned(read: Record<string, unknown[]>) {
  expect(read['streams']).toEqual([
    { stream: 'index:ada', head: 6 },
    { stream: 'index:bob', head: 1 },
    { stream: 'index:eve', head: 2 },
  ])
  const nextAt = '2026-01-01T00:05:00.000Z'
  for (const rows of [read['changes'], read['entries']])
    expect(
      (rows as { value: string }[]).map((row): object => ({
        ...row,
        value: JSON.parse(row.value),
      })),
    ).toEqual([
      {
        stream: 'index:ada',
        position: 5,
        key: 'timer:a1/t1',
        value: {
          id: 't1',
          agentId: 'a1',
          conversationId: 'a1',
          note: 'say "hello"',
          nextAt,
          everyMs: 3_600_000,
        },
      },
      {
        stream: 'index:ada',
        position: 6,
        key: 'timer:ch1:a1/t1',
        value: {
          id: 't1',
          agentId: 'a1',
          conversationId: 'ch1:a1',
          channelId: 'ch1',
          note: 'meet',
          nextAt,
          everyMs: null,
        },
      },
      {
        stream: 'index:bob',
        position: 1,
        key: 'timer:b1/t1',
        value: {
          id: 't1',
          agentId: 'b1',
          conversationId: 'b1',
          note: 'sow',
          nextAt,
          everyMs: null,
        },
      },
    ])
}

describe('the migration that lists the timers that wait', () => {
  test('on Postgres', async () => {
    const client = new PGlite()
    const upTo = statementsUpTo('postgres', 39)
    for (const statement of [
      ...upTo,
      ...beforePlanned(pgTime(0), pgTime(5), 'false'),
      ...statementsUpTo('postgres', 40).slice(upTo.length),
    ])
      await client.exec(statement)
    const read: Record<string, unknown[]> = {}
    for (const [name, sql] of Object.entries(plannedReads))
      read[name] = (await client.query(sql)).rows
    expectPlanned(read)
    await client.close()
  })

  test('on SQLite', () => {
    const client = new Database(':memory:')
    const upTo = statementsUpTo('sqlite', 39)
    for (const statement of [
      ...upTo,
      ...beforePlanned(sqliteTime(0), sqliteTime(5), '0'),
      ...statementsUpTo('sqlite', 40).slice(upTo.length),
    ])
      client.run(statement)
    const read: Record<string, unknown[]> = {}
    for (const [name, sql] of Object.entries(plannedReads)) read[name] = client.query(sql).all()
    expectPlanned(read)
    client.close()
  })
})
