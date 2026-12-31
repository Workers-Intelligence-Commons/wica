import { type SQL, sql } from 'drizzle-orm'
import type { ConformanceDatabases, PostgresDatabase, SqliteDatabase } from './storage.ts'

/** What a suite's rows name before the suite begins, since a foreign key holds each name. */
export type Known = {
  readonly people?: readonly string[]
  readonly organizations?: readonly string[]
  /** The person each room belongs to, who is added too. */
  readonly rooms?: Readonly<Record<string, string>>
  /** The person of each API key, who is added too. */
  readonly keys?: Readonly<Record<string, string>>
  readonly clients?: readonly string[]
  /** The person of each machine, paired or reached by its address, who is added too. */
  readonly machines?: Readonly<Record<string, string>>
  readonly endpoints?: Readonly<Record<string, string>>
  /** The person of each Connector, of each skill and of each access to models. */
  readonly connectors?: Readonly<Record<string, string>>
  readonly skills?: Readonly<Record<string, string>>
  readonly models?: Readonly<Record<string, string>>
  /** The person of each bank, which is a room too. */
  readonly banks?: Readonly<Record<string, string>>
}

/** `db`, once it holds the people, organizations and rooms the rows of a suite name (ADR 0082). */
export async function knowing<Db extends PostgresDatabase | SqliteDatabase>(
  db: Db,
  {
    people = [],
    organizations = [],
    rooms = {},
    keys = {},
    clients = [],
    machines = {},
    endpoints = {},
    connectors = {},
    skills = {},
    models = {},
    banks = {},
  }: Known,
): Promise<Db> {
  const lite = 'run' in db
  const at = lite ? sql`0` : sql`now()`
  const run = async (query: SQL) => {
    await ('run' in db ? db.run(query) : (db as PostgresDatabase).execute(query))
  }
  for (const id of new Set([
    ...people,
    ...Object.values(rooms),
    ...Object.values(keys),
    ...Object.values(machines),
    ...Object.values(endpoints),
    ...Object.values(connectors),
    ...Object.values(skills),
    ...Object.values(models),
    ...Object.values(banks),
  ]))
    await run(
      sql`insert into people (id, name, created_at) values (${id}, ${id}, ${at}) on conflict do nothing`,
    )
  for (const id of organizations)
    await run(
      sql`insert into organizations (id, name, created_at) values (${id}, ${id}, ${at}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries({ ...rooms, ...banks }))
    await run(
      sql`insert into rooms (id, person_id) values (${id}, ${person}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries(keys))
    await run(
      sql`insert into api_keys (id, person_id, token_hash, name, rights, created_at) values (${id}, ${person}, ${id}, ${id}, 'wica', ${at}) on conflict do nothing`,
    )
  for (const id of clients)
    await run(
      sql`insert into oauth_clients (id, name, redirect_uris, created_at) values (${id}, ${id}, '[]', ${at}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries(machines))
    await run(
      sql`insert into machines (id, owner, name, suite, public_key, created_at) values (${id}, ${person}, ${id}, 'ed25519', ${id}, ${at}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries(endpoints))
    await run(
      sql`insert into machine_endpoints (id, owner, name, url, created_at) values (${id}, ${person}, ${id}, ${`https://${id}.example/mcp`}, ${at}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries(connectors))
    await run(
      sql`insert into connectors (id, name, url, owner_person_id, through_machine, created_at, updated_at) values (${id}, ${id}, ${`https://${id}.example/mcp`}, ${person}, false, ${at}, ${at}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries(skills))
    await run(
      sql`insert into skills (id, name, description, body, owner_person_id, created_at, updated_at) values (${id}, ${id}, ${id}, ${id}, ${person}, ${at}, ${at}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries(models))
    await run(
      sql`insert into model_connections (id, provider, owner_person_id) values (${id}, ${id}, ${person}) on conflict do nothing`,
    )
  for (const [id, person] of Object.entries(banks))
    await run(
      sql`insert into banks (id, person_id, name, provider, amount, step, created_at) values (${id}, ${person}, ${id}, 'openai', 1000, 1000, ${at}) on conflict do nothing`,
    )
  return db
}

const ROOMS = [
  'a1',
  'a2',
  'b1',
  'c1',
  'c2',
  'r1',
  'r2',
  'r3',
  'attic',
  'garden',
  'kitchen',
  'papers',
  'room0',
  'room1',
]

/** Those the suites speak of. */
export const CAST = {
  people: ['ada', 'bob', 'carl', 'cy', 'dee', 'eve', 'olga', 'vic', 'alice', 'x', 'y'],
  organizations: ['acme', 'beta', 'other', 'x'],
  rooms: Object.fromEntries(ROOMS.map((id) => [id, 'ada'])),
} satisfies Known

/** The same databases, which hold `known` beside the usual cast from the moment they open. */
export function withCast(databases: ConformanceDatabases, known: Known = {}): ConformanceDatabases {
  const cast = { ...CAST, ...known }
  return {
    async postgres() {
      const opened = await databases.postgres()
      return { ...opened, db: await knowing(opened.db, cast) }
    },
    async sqlite() {
      const opened = await databases.sqlite()
      return { ...opened, db: await knowing(opened.db, cast) }
    },
    async d1() {
      const opened = await databases.d1()
      return { ...opened, db: await knowing(opened.db, cast) }
    },
  }
}
