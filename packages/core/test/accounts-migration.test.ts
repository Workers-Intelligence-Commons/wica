// ADR 0081: the accounts belong to Wica. The migration that brings them over from the library that
// held them keeps what lets a person in, their password and their passkeys, opens nobody's account to
// someone else, and leaves the agents, the conversations and the settings as they were.

import { Database } from 'bun:sqlite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { drizzle as drizzleSqlite } from 'drizzle-orm/bun-sqlite'
import { drizzle as drizzlePglite } from 'drizzle-orm/pglite'
import { drizzle as drizzleD1 } from 'drizzle-orm/d1'
import { expect, test } from 'bun:test'
import { postgresAuthStores } from '../src/auth/adapters/postgres/store.ts'
import { sqliteAuthStores } from '../src/auth/adapters/sqlite/store.ts'
import { scryptPasswords } from '../src/auth/adapters/wica/node/passwords.ts'
import type { AuthStores } from '../src/auth/port.ts'
import { startMiniflare } from './miniflare.ts'

/** The migration that brings the accounts over. Those after it run too, since the stores read today's tables. */
const MIGRATION = 47
/** What the library kept for `correct horse battery staple`. */
const HASH =
  '804a9eb456cf2088509cb4bc99b7097a:3db74c5e6fdc1cf693931665205d13aedd288495011d47cab0293c17ac02cab1a2078ffac139d68dab434a38dfde5aa347bfcee837da3aefc26e1ab44f17d0a6'

const folder = (dialect: string) =>
  fileURLToPath(new URL(`../migrations/${dialect}`, import.meta.url))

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

/** People before the migration; `at` and the two truths are written as the dialect writes them. */
const before = (at: string, yes: string, no: string) => [
  `INSERT INTO people (id, name, created_at, deactivated_at) VALUES
     ('ada', 'Ada', ${at}, NULL), ('bob', 'Bob', ${at}, NULL), ('cy', 'Cy', ${at}, NULL),
     ('dee', 'Dee', ${at}, NULL), ('eve', 'Eve', ${at}, ${at}), ('local', 'Me', ${at}, NULL),
     ('fay', 'Fay', ${at}, NULL), ('gil', 'Gil', ${at}, ${at}), ('hal', 'Hal', ${at}, NULL)`,
  // Ada confirmed her address; Bob typed one on a Wica that sends no email.
  `INSERT INTO auth_users (id, name, email, email_verified, created_at, updated_at) VALUES
     ('u-ada', 'Ada', 'ada@example.org', ${yes}, ${at}, ${at}),
     ('u-bob', 'Bob', 'bob@example.org', ${no}, ${at}, ${at}),
     ('u-lost', 'Lost', 'lost@example.org', ${no}, ${at}, ${at})`,
  `INSERT INTO auth_accounts (id, account_id, provider_id, user_id, password, created_at, updated_at) VALUES
     ('1', 'u-ada', 'credential', 'u-ada', '${HASH}', ${at}, ${at}),
     ('2', 'u-bob', 'credential', 'u-bob', '${HASH}', ${at}, ${at}),
     ('3', 'u-lost', 'credential', 'u-lost', '${HASH}', ${at}, ${at})`,
  `INSERT INTO auth_passkeys (id, name, public_key, user_id, credential_id, counter, device_type, backed_up, transports, created_at) VALUES
     ('p', NULL, 'cHVibGlj', 'u-ada', 'credential-1', 4, 'multiDevice', ${yes}, 'internal,hybrid', ${at})`,
  // Cy and Dee came in by other ways that name one address; Eve left.
  `INSERT INTO identities (provider, subject, person_id, email, linked_at) VALUES
     ('accounts', 'u-ada', 'ada', 'ada@example.org', ${at}),
     ('github', '1', 'ada', 'ada@github.example', ${at}),
     ('accounts', 'u-bob', 'bob', NULL, ${at}),
     ('github', '2', 'cy', 'shared@example.org', ${at}),
     ('google', '3', 'dee', 'shared@example.org', ${at}),
     ('google', '4', 'eve', 'eve@example.org', ${at}),
     ('oidc', 'fay@corp', 'fay', NULL, ${at}), ('saml', 'gil@corp', 'gil', NULL, ${at}),
     ('ldap', 'hal', 'hal', 'hal@example.org', ${at})`,
  `INSERT INTO sessions (token_hash, person_id, signed_in_at, expires_at) VALUES ('s', 'ada', ${at}, ${at})`,
  `INSERT INTO conversations (id, owner, title, instructions, tool_mode, stopped, created_at, memory, queue_seq, stop_requested) VALUES ('c1', 'local', 'Boats', '', 'default', ${no}, ${at}, '', 0, ${no})`,
]

const value = async <T>(it: Promise<{ ok: boolean; value?: T }>) => {
  const found = await it
  expect(found.ok).toBe(true)
  return found.value as T
}

async function check(stores: AuthStores, titles: () => Promise<unknown>) {
  const people = await value(stores.people.list())
  const seen = people.map(({ id, email, deactivatedBy }) => [id, email, deactivatedBy])
  expect(seen.toSorted()).toEqual([
    ['ada', 'ada@example.org', null],
    ['bob', null, null],
    // An address two people share says which of them it is of neither.
    ['cy', null, null],
    ['dee', null, null],
    ['eve', 'eve@example.org', 'scim'],
    ['fay', null, null],
    ['gil', null, 'scim'],
    ['hal', 'hal@example.org', null],
    ['local', null, null],
  ])
  for (const id of ['ada', 'bob']) {
    const password = await value(stores.passwords.of(id))
    expect(password).toMatchObject({ address: `${id}@example.org` })
    const hash = password?.hash ?? ''
    expect(await scryptPasswords.verify('correct horse battery staple', [hash])).toEqual([true])
    expect(await scryptPasswords.verify('correct horse battery stapler', [hash])).toEqual([false])
    expect(await value(stores.people.owner({ provider: 'wica', subject: id }))).toBe(id)
  }
  // Nobody comes back by a way in that is gone.
  expect(await value(stores.people.owner({ provider: 'github', subject: '1' }))).toBeNull()
  expect(await value(stores.people.identities('cy'))).toEqual([])
  expect(await value(stores.passkeys.find('credential-1'))).toMatchObject({
    personId: 'ada',
    publicKey: 'cHVibGlj',
    counter: 4,
    transports: ['internal', 'hybrid'],
    // The former library did not say whether it checked who holds it.
    verified: false,
    createdAt: new Date('2026-01-01T00:00:00Z'),
  })
  expect(await value(stores.sessions.find('s', new Date('2025-12-31T00:00:00Z')))).toMatchObject({
    personId: 'ada',
  })
  // The directory finds again whom it made, under the name it gave them.
  const listed = await value(stores.scimUsers.list())
  expect(listed.map((it) => [it.personId, it.userName, it.externalId]).toSorted()).toEqual([
    ['fay', 'fay@corp', null],
    ['gil', 'gil@corp', null],
    ['hal', 'hal', null],
  ])
  expect(await titles()).toEqual([{ title: 'Boats' }])
}

const TITLES = 'SELECT title FROM conversations'
const AT = String(Date.UTC(2026, 0, 1))
const sqlite = () => [
  ...statements('sqlite', 0, MIGRATION - 1),
  ...before(AT, '1', '0'),
  ...statements('sqlite', MIGRATION, Infinity),
]

test('on Postgres, the accounts come over with what lets people in', async () => {
  const client = new PGlite()
  for (const statement of [
    ...statements('postgres', 0, MIGRATION - 1),
    ...before("'2026-01-01T00:00:00Z'", 'true', 'false'),
    ...statements('postgres', MIGRATION, Infinity),
  ])
    await client.exec(statement)
  await check(
    postgresAuthStores(drizzlePglite(client)),
    async () => (await client.query(TITLES)).rows,
  )
  await client.close()
})

test('on SQLite, the accounts come over with what lets people in', async () => {
  const client = new Database(':memory:')
  client.run('PRAGMA foreign_keys = ON')
  for (const statement of sqlite()) client.run(statement)
  await check(sqliteAuthStores(drizzleSqlite(client)), async () => client.query(TITLES).all())
  client.close()
})

test('on D1, the accounts come over with what lets people in', async () => {
  const miniflare = startMiniflare({
    workers: [
      {
        config: {
          name: 'accounts',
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
          env: { DB: { type: 'd1', id: 'accounts-migration' } },
        },
      },
    ],
  })
  try {
    const d1 = await miniflare.getD1Database('DB')
    for (const statement of sqlite()) await d1.prepare(statement).run()
    await check(
      sqliteAuthStores(drizzleD1(d1 as unknown as Parameters<typeof drizzleD1>[0])),
      async () => (await d1.prepare(TITLES).all()).results,
    )
  } finally {
    await miniflare.dispose()
  }
})
