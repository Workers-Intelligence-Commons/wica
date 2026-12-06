// The hub as Compose composes it, on PGlite in place of the Postgres server.

import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import type { PostgresNotifications } from '@workers-intelligence-commons/wica-hub/platform/postgres'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { fakeSmtp } from '../../../packages/hub/test/email/fake-smtp.ts'
import { composeHub } from '../src/hub.ts'

const migrations = fileURLToPath(
  new URL('../../../packages/hub/migrations/postgres', import.meta.url),
)

const notificationsOf = (pg: PGlite): PostgresNotifications => ({
  listen: (channel, onPayload) => pg.listen(channel, onPayload),
  async notify(channel, payload) {
    await pg.query('select pg_notify($1, $2)', [channel, payload])
  },
})

test('serves the health, the API and the Hub MCP over Postgres', async () => {
  const pg = new PGlite()
  const db = drizzle(pg)
  await migrate(db, { migrationsFolder: migrations })
  const hub = await composeHub(
    {
      publicUrl: 'https://hub.example.org',
      accountsSecret: null,
      model: { baseUrl: 'https://serving.example.org/v1', model: 'some-model' },
      dailyWakes: 100,
      settings: {},
    },
    db,
    notificationsOf(pg),
  )
  expect((await hub.app.request('/health')).status).toBe(200)
  expect(await (await hub.app.request('/api/agents')).json()).toEqual({ error: 'Unauthenticated' })
  expect((await hub.app.request('/mcp', { method: 'POST' })).status).toBe(401)
  expect(await hub.agents.tick()).toEqual({ ok: true, value: null })
  await hub.close()
  await pg.close()
})

test('sends the sign-in links by SMTP and offers email notifications once SMTP is set', async () => {
  const smtp = await fakeSmtp({ security: 'none' })
  const pg = new PGlite()
  const db = drizzle(pg)
  await migrate(db, { migrationsFolder: migrations })
  const hub = await composeHub(
    {
      publicUrl: 'https://hub.example.org',
      accountsSecret: 'a-test-secret-of-at-least-thirty-two-characters',
      model: { baseUrl: 'https://serving.example.org/v1', model: 'some-model' },
      dailyWakes: 100,
      settings: {
        WICA_SMTP_HOST: smtp.host,
        WICA_SMTP_PORT: String(smtp.port),
        WICA_SMTP_SECURITY: 'none',
        WICA_EMAIL_FROM: 'Wica <hub@example.org>',
      },
    },
    db,
    notificationsOf(pg),
  )
  const methods = await (await hub.app.request('/auth/methods')).json()
  expect(methods).toEqual({
    mode: 'hub',
    methods: [{ id: 'accounts', label: 'Email', flow: 'accounts', emailLinks: true }],
  })
  const asked = await hub.app.request('/auth/methods/accounts/sign-in/magic-link', {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: 'https://hub.example.org' },
    body: JSON.stringify({ email: 'ada@example.org', callbackURL: '/' }),
  })
  expect(asked.status).toBe(200)
  expect(smtp.delivered.map((d) => [d.recipients, d.subject])).toEqual([
    [['ada@example.org'], 'Your sign-in link'],
  ])
  const link = new URL(smtp.delivered[0]?.text.match(/https:\/\/\S+/u)?.[0] ?? '')
  expect(link.origin).toBe('https://hub.example.org')
  const opened = await hub.app.request(`${link.pathname}${link.search}`)
  const cookie = opened.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  const channels = await hub.app.request('/api/settings/notification-channels', {
    headers: { cookie },
  })
  expect(await channels.json()).toEqual({ channels: ['ntfy', 'email'] })
  await hub.close()
  await pg.close()
  await smtp.close()
})
