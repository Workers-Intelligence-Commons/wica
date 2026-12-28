// A Wica used before its agents could do everything (ADR 0056) goes on as it was after the upgrade,
// on every storage: its programs keep sending messages without asking, each agent keeps what the
// person gave it, and a request that waited is answered once. On Cloudflare the credentials are in
// D1 and the rules in the person's own database, and the upgrade runs on both.

import { Database } from 'bun:sqlite'
import { afterEach, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'
import type { Item } from '@workers-intelligence-commons/harness'
import { callTool, reply, scriptedModel } from '@workers-intelligence-commons/testing'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { upgradeWebSocket } from 'hono/bun'
import { startMiniflare } from '../miniflare.ts'
import { hashToken, PREFIX } from '../../src/auth/tokens.ts'
import { inProcessLinks } from '../../src/machines/adapters/in-process/links.ts'
import { assembleWica } from '../../src/platform/assemble.ts'
import { cloudflareFront, personAgents } from '../../src/platform/cloudflare.ts'
import { postgresAgentsStorage, postgresPorts } from '../../src/platform/postgres.ts'
import { inProcessWake } from '../../src/platform/process.ts'
import { sqliteAgentsStorage, sqlitePorts } from '../../src/platform/sqlite.ts'
import { createInstanceSettings } from '../../src/platform/settings.ts'
import { signedIn } from '../fixtures/signed-in.ts'
import { memoryFiles } from '../fixtures/memory-files.ts'
import { closed } from '../auth/fake-sign-in.ts'

type Dialect = 'sqlite' | 'postgres'
type Sql = (statement: string) => Promise<unknown>

const LAST_BEFORE = 30
const folder = (dialect: Dialect) => new URL(`../../migrations/${dialect}/`, import.meta.url)
const journalOf = (dialect: Dialect) =>
  JSON.parse(readFileSync(new URL('meta/_journal.json', folder(dialect)), 'utf8')) as {
    entries: { idx: number; tag: string }[]
  }
async function migrate(dialect: Dialect, sql: Sql, wanted: (idx: number) => boolean) {
  for (const { idx, tag } of journalOf(dialect).entries)
    if (wanted(idx))
      for (const statement of readFileSync(new URL(`${tag}.sql`, folder(dialect)), 'utf8').split(
        '--> statement-breakpoint',
      ))
        if (statement.trim() !== '') await sql(statement)
}
const toBefore = (idx: number) => idx <= LAST_BEFORE
const since = (idx: number) => idx > LAST_BEFORE

const now = () => new Date()
const cleanups: (() => Promise<unknown>)[] = []
afterEach(async () => {
  for (const cleanup of cleanups.splice(0).toReversed()) await cleanup()
})

/** Each credential of a program with whether it could send a message, as its rights say. */
const KEYS = {
  all: { rights: 'wica', sends: true },
  agents: { rights: 'agents', sends: true },
  talk: { rights: 'conversation.see conversation.talk', sends: true },
  look: { rights: 'conversation.see', sends: false },
} as const
const token = (name: string) => `${PREFIX.apiKey}_of-the-test-${name}`

/** What Ada's credentials were, with a rule she set herself. */
async function credentials(dialect: Dialect, sql: Sql) {
  const at = dialect === 'sqlite' ? '1' : "'2026-01-01T00:00:00Z'"
  const far = dialect === 'sqlite' ? '4922812800000' : "'2126-01-01T00:00:00Z'"
  await sql(`INSERT INTO people (id, name, created_at) VALUES ('ada', 'Ada', ${at})`)
  for (const [name, { rights }] of Object.entries(KEYS))
    await sql(
      `INSERT INTO api_keys (id, person_id, token_hash, name, rights, created_at) VALUES
         ('${name}', 'ada', '${await hashToken(token(name))}', 'The "${name}" script', '${rights}', ${at})`,
    )
  await sql(
    `INSERT INTO api_keys (id, person_id, token_hash, name, rights, created_at, revoked_at) VALUES
       ('gone', 'ada', 'gone', 'Gone', 'wica', ${at}, ${at})`,
  )
  await sql(
    `INSERT INTO oauth_clients (id, name, redirect_uris, created_at) VALUES
       ('chat', 'Chat', '[]', ${at}), ('wica-command-line', 'Wica', '[]', ${at})`,
  )
  await sql(
    `INSERT INTO machines (id, owner, name, suite, public_key, created_at) VALUES
       ('m1', 'ada', 'Laptop', 'ed25519', 'key', ${at})`,
  )
  await sql(
    `INSERT INTO connectors (id, name, url, owner_key, visibility_key, created_by, created_at, updated_at)
       VALUES ('c1', 'notion', 'https://notion.example/mcp', 'person:ada', 'person:ada', 'ada', ${at}, ${at})`,
  )
  for (const id of ['s1', 's2'])
    await sql(
      `INSERT INTO skills (id, name, description, body, owner_key, visibility_key, created_by, created_at, updated_at)
         VALUES ('${id}', '${id}', 'D', 'B', 'person:ada', 'person:ada', 'ada', ${at}, ${at})`,
    )
  // One program with two connections, one of them narrower.
  for (const [hash, client, rights] of [
    ['t1', 'chat', 'conversation.see'],
    ['t2', 'chat', 'conversation.talk'],
    ['t3', 'wica-command-line', 'wica'],
  ])
    await sql(
      `INSERT INTO oauth_tokens (token_hash, family, kind, client_id, person_id, rights, expires_at)
         VALUES ('${hash}', '${hash}', 'refresh', '${client}', 'ada', '${rights}', ${far})`,
    )
}

const RULE = { tool: 'machines__*', answer: 'pending' } as const
/** An agent of Ada's with what she gave it, and her own rules, where her agents live. */
async function agents(dialect: Dialect, sql: Sql) {
  const at = dialect === 'sqlite' ? '1' : "'2026-01-01T00:00:00Z'"
  const no = dialect === 'sqlite' ? '0' : 'false'
  const held = `'["c1"]', '["m1"]', '["s1","s2"]', NULL`
  await sql(
    `INSERT INTO conversations (id, owner, agent, title, instructions, tool_mode, stopped, created_at,
       memory, queue_seq, stop_requested, connectors, machines, skills, models)
       VALUES ('a1', 'ada', 'agent', 'Vie perso', '', 'fixed', ${no}, ${at}, '', 0, ${no}, ${held})`,
  )
  await sql(
    `INSERT INTO agent_person_settings (person_id, rules) VALUES ('ada', '${JSON.stringify([RULE])}')`,
  )
}

/** The tool as conversations held it, with nothing that says it is Wica's own. */
const RUN_COMMAND = {
  name: 'machines__run_command',
  description: 'Runs a shell command.',
  inputSchema: { type: 'object' },
}
/** The conversation as it stood: a command on a machine, under the earlier tools, waits for Ada. */
const WAITING: readonly Item[] = [
  {
    kind: 'opened',
    conversationId: 'a1',
    instructions: 'You are an agent.',
    freeText: 'direct',
    toolMode: 'fixed',
    tools: [RUN_COMMAND],
    specs: [
      {
        ...RUN_COMMAND,
        modes: ['awaited', 'background'],
        annotations: { readOnlyHint: false, destructiveHint: true },
      },
    ],
  },
  { kind: 'message', role: 'user', parts: [{ type: 'text', text: 'Tidy up.' }] },
  {
    kind: 'tool_call',
    callId: 'old',
    tool: 'machines__run_command',
    input: { machine: 'm1', command: 'rm a' },
    mode: 'awaited',
  },
  { kind: 'permission', callId: 'old', answer: 'pending', decidedBy: 'rules' },
].map((item, i) => ({ id: `i${i}`, at: '2026-01-01T00:00:00.000Z', ...item }) as unknown as Item)

type Upgraded = {
  readonly ports: ReturnType<typeof sqlitePorts>
  readonly fetch: (path: string, init: RequestInit) => Promise<Response>
  readonly settle: () => Promise<void>
}

function work() {
  const pending = new Set<Promise<unknown>>()
  return {
    background: (it: Promise<unknown>) => {
      const tracked = it.catch(() => undefined).finally(() => pending.delete(tracked))
      pending.add(tracked)
    },
    settle: async () => {
      while (pending.size > 0) await Promise.all(pending)
    },
  }
}
const model = () => ({
  id: 'scripted',
  port: scriptedModel((request) =>
    JSON.stringify(request.view.at(-1)).includes('GO')
      ? callTool('new', RUN_COMMAND.name, { machine: 'm1', command: 'rm b' })
      : reply('Noted.'),
  ),
})
const auth = { mode: { kind: 'sign-in', signIn: closed } } as const

function assembled(
  ports: Upgraded['ports'],
  agentsStorage: Parameters<typeof assembleWica>[0]['agentsStorage'],
): Upgraded {
  const { background, settle } = work()
  const wica = assembleWica({
    ports,
    agentsStorage,
    files: memoryFiles(),
    wake: inProcessWake(),
    upgradeWebSocket,
    auth,
    now,
    defaultModel: model(),
    quotas: { kind: 'none' },
    machines: { links: inProcessLinks() },
    background,
  })
  return { ports, settle, fetch: async (path, init) => wica.app.request(path, init) }
}

const PLATFORMS: Readonly<Record<string, () => Promise<Upgraded>>> = {
  async SQLite() {
    const client = new Database(':memory:')
    cleanups.push(async () => client.close())
    const sql: Sql = async (it) => void client.run(it)
    const db = drizzleSqlite(client)
    await migrate('sqlite', sql, toBefore)
    await credentials('sqlite', sql)
    await agents('sqlite', sql)
    await migrate('sqlite', sql, since)
    await sqliteAgentsStorage(db)(async () => undefined).journal.append('a1', null, WAITING)
    return assembled(sqlitePorts(db), sqliteAgentsStorage(db))
  },
  async Postgres() {
    const client = new PGlite()
    cleanups.push(() => client.close())
    const sql: Sql = (it) => client.exec(it)
    const db = drizzlePglite(client)
    await migrate('postgres', sql, toBefore)
    await credentials('postgres', sql)
    await agents('postgres', sql)
    await migrate('postgres', sql, since)
    await postgresAgentsStorage(db)(async () => undefined).journal.append('a1', null, WAITING)
    return assembled(postgresPorts(db), postgresAgentsStorage(db))
  },
  async Cloudflare() {
    const miniflare = startMiniflare({
      workers: [
        {
          config: {
            name: 'upgrade',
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
            env: { DB: { type: 'd1', id: 'upgrade' } },
          },
        },
      ],
    })
    cleanups.push(() => miniflare.dispose())
    const d1 = (await miniflare.getD1Database('DB')) as unknown as Parameters<typeof drizzleD1>[0]
    const object = new Database(':memory:')
    cleanups.push(async () => object.close())
    const shared: Sql = (it) => d1.prepare(it).run()
    const own: Sql = async (it) => void object.run(it)
    const agentsDb = drizzleSqlite(object)
    await migrate('sqlite', shared, toBefore)
    await migrate('sqlite', own, toBefore)
    await credentials('sqlite', shared)
    await agents('sqlite', own)
    await migrate('sqlite', shared, since)
    await migrate('sqlite', own, since)
    await sqliteAgentsStorage(agentsDb)(async () => undefined).journal.append('a1', null, WAITING)
    const db = drizzleD1(d1)
    const { background, settle } = work()
    const objects = { get: () => ({ fetch: async () => new Response(null, { status: 404 }) }) }
    const person = personAgents({
      wicaDb: db,
      agentsDb,
      files: memoryFiles(),
      personId: 'ada',
      auth: auth.mode,
      model: model(),
      now,
      background,
      setAlarm: async () => undefined,
      machines: { objects },
    })
    const front = cloudflareFront({
      db,
      auth,
      settings: createInstanceSettings({ store: sqlitePorts(db).settings, now }),
      now,
      forward: (_id, request) => person.fetch(request),
    })
    return {
      ports: sqlitePorts(db),
      settle,
      fetch: async (path, init) => front.request(path, init),
    }
  },
}

const json = (headers: Record<string, string>, body: unknown) => ({
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify(body),
})

for (const [name, open] of Object.entries(PLATFORMS)) {
  test(`on ${name}, each program goes on sending messages as its rights let it`, async () => {
    const t = await open()
    for (const [key, { sends }] of Object.entries(KEYS)) {
      const sent = await t.fetch('/api/conversations/a1/messages', {
        method: 'POST',
        ...json(
          { authorization: `Bearer ${token(key)}` },
          { parts: [{ type: 'text', text: 'Hi' }] },
        ),
      })
      expect([key, sent.status, await sent.json()]).toMatchObject([
        key,
        sends ? 200 : 403,
        sends ? { sent: true } : {},
      ])
    }
    await t.settle()
  }, 60_000)

  test(`on ${name}, the person finds what they had answered, and an answer they take back stays away`, async () => {
    const t = await open()
    const cookie = await signedIn(t.ports.auth, 'ada')
    const set = async () => {
      const found = await t.ports.permissions.ofPerson('ada')
      return found.ok ? found.value : []
    }
    // Reading anything of the agents brings what was kept with them.
    await t.fetch('/api/agents/a1', { headers: cookie })
    const first = await set()
    const goesOn = first.filter(({ level }) => level.kind === 'program')
    expect(
      goesOn.map((it) => (it.level.kind === 'program' ? it.level.program.id : '')).toSorted(),
    ).toEqual(['agents', 'agents', 'all', 'all', 'chat', 'chat', 'talk', 'talk'])
    expect(goesOn.every(({ answer }) => answer === 'yolo')).toBe(true)
    const own = first.filter(({ level }) => level.kind === 'person')
    expect(own.map(({ on }) => on.action)).toContain('machines__run_command')
    expect(
      own.every(({ on, answer }) => on.action?.startsWith('machines__') && answer === 'ask'),
    ).toBe(true)

    for (const action of ['send_to_conversation', 'set_agent_timer']) {
      const written = await t.fetch('/api/settings/programs/key:all/permissions', {
        method: 'PUT',
        ...json(cookie, { action, answer: 'above' }),
      })
      expect(written.ok).toBe(true)
    }
    const left = (await set()).filter(({ level }) => level.kind === 'program')
    expect(left).toHaveLength(goesOn.length - 2)
  }, 60_000)

  test(`on ${name}, an agent keeps what it was given, and a request that waited is answered once`, async () => {
    const t = await open()
    const cookie = await signedIn(t.ports.auth, 'ada')
    const read = async (path: string) => (await t.fetch(path, { headers: cookie })).json()
    expect(await read('/api/agents/a1')).toMatchObject({
      connectors: ['c1'],
      machines: ['m1'],
      skills: ['s1', 's2'],
      models: null,
    })
    const decided = await t.fetch('/api/conversations/a1/decisions', {
      method: 'POST',
      ...json(cookie, { callId: 'old', decision: { answer: 'allow' } }),
    })
    expect(decided.ok).toBe(true)
    await t.settle()
    expect(await t.ports.calls.waiting('ada')).toEqual({ ok: true, value: [] })
    const { items } = (await read('/api/conversations/a1/messages?after=4')) as {
      items: { kind: string; text?: string }[]
    }
    // The command left for its machine, which is not connected, rather than back to the person.
    expect(items.filter(({ kind }) => kind === 'tool_result')).toEqual([
      expect.objectContaining({ text: expect.stringMatching(/Laptop|its machines/u) }),
    ])

    // A command of the same conversation later is asked once too.
    const post = (path: string, body: object) =>
      t.fetch(`/api/conversations/a1/${path}`, { method: 'POST', ...json(cookie, body) })
    await post('messages', { parts: [{ type: 'text', text: 'GO' }] })
    await t.settle()
    expect(await t.ports.calls.waiting('ada')).toMatchObject({ value: [{ callId: 'new' }] })
    await post('decisions', { callId: 'new', decision: { answer: 'allow' } })
    await t.settle()
    expect(await t.ports.calls.waiting('ada')).toEqual({ ok: true, value: [] })
  }, 60_000)
}
