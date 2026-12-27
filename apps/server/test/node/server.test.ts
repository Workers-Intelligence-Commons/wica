// The Wica that the Node entry composes, on PGlite in place of the Postgres server.

import { afterAll, expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import type { PostgresNotifications } from '@workers-intelligence-commons/wica-core/platform/postgres'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { fakeSmtp } from '../../../../packages/core/test/email/fake-smtp.ts'
import { nodeWica } from '../../src/node/wica.ts'

const migrations = fileURLToPath(
  new URL('../../../../packages/core/migrations/postgres', import.meta.url),
)

const folder = await mkdtemp(join(tmpdir(), 'wica-server-files-'))
afterAll(() => rm(folder, { recursive: true, force: true }))

const notificationsOf = (pg: PGlite): PostgresNotifications => ({
  listen: (channel, onPayload) => pg.listen(channel, onPayload),
  async notify(channel, payload) {
    await pg.query('select pg_notify($1, $2)', [channel, payload])
  },
})

test('serves the health, the API and the Wica MCP over Postgres', async () => {
  const pg = new PGlite()
  const db = drizzle(pg)
  await migrate(db, { migrationsFolder: migrations })
  const wica = await nodeWica(
    {
      publicUrl: 'https://wica.example.org',
      accountsSecret: null,
      model: { baseUrl: 'https://serving.example.org/v1', model: 'some-model' },
      dailyWakes: 100,
      files: { place: { kind: 'folder', folder }, maxBytes: 1_000_000 },
      testMode: false,
      settings: {},
    },
    db,
    notificationsOf(pg),
  )
  const health = await wica.app.request('/health')
  expect(health.status).toBe(200)
  const { version } = (await Bun.file(
    new URL('../../../../package.json', import.meta.url),
  ).json()) as {
    version: string
  }
  expect(((await health.json()) as { version: string }).version).toBe(version)
  expect(await (await wica.app.request('/api/agents')).json()).toEqual({ error: 'Unauthenticated' })
  expect((await wica.app.request('/mcp', { method: 'POST' })).status).toBe(401)
  expect(await wica.agents.tick()).toEqual({ ok: true, value: null })
  await wica.close()
  await pg.close()
})

test('sends the sign-in links by SMTP and offers email notifications once SMTP is set', async () => {
  const smtp = await fakeSmtp({ security: 'none' })
  const pg = new PGlite()
  const db = drizzle(pg)
  await migrate(db, { migrationsFolder: migrations })
  const wica = await nodeWica(
    {
      publicUrl: 'https://wica.example.org',
      accountsSecret: 'a-test-secret-of-at-least-thirty-two-characters',
      model: { baseUrl: 'https://serving.example.org/v1', model: 'some-model' },
      dailyWakes: 100,
      files: { place: { kind: 'folder', folder }, maxBytes: 1_000_000 },
      testMode: false,
      settings: {
        WICA_SMTP_HOST: smtp.host,
        WICA_SMTP_PORT: String(smtp.port),
        WICA_SMTP_SECURITY: 'none',
        WICA_EMAIL_FROM: 'Wica <wica@example.org>',
      },
    },
    db,
    notificationsOf(pg),
  )
  const methods = await (await wica.app.request('/auth/methods')).json()
  expect(methods).toEqual({
    mode: 'sign-in',
    methods: [{ id: 'accounts', label: 'Email and password', flow: 'accounts', emailLinks: true }],
  })
  const asked = await wica.app.request('/auth/methods/accounts/sign-in/magic-link', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://wica.example.org' },
    body: JSON.stringify({ email: 'ada@example.org', callbackURL: '/' }),
  })
  expect(asked.status).toBe(200)
  expect(smtp.delivered.map((d) => [d.recipients, d.subject])).toEqual([
    [['ada@example.org'], 'Your sign-in link'],
  ])
  const link = new URL(smtp.delivered[0]?.text.match(/https:\/\/\S+/u)?.[0] ?? '')
  expect(link.origin).toBe('https://wica.example.org')
  const opened = await wica.app.request(`${link.pathname}${link.search}`)
  const cookie = opened.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  const channels = await wica.app.request('/api/settings/notification-channels', {
    headers: { cookie },
  })
  expect(await channels.json()).toEqual({ channels: ['ntfy', 'email'] })
  await wica.close()
  await pg.close()
  await smtp.close()
})
