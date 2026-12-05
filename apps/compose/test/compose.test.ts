// The hub as Compose composes it, on PGlite in place of the Postgres server.

import { expect, test } from 'bun:test'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import type { PostgresNotifications } from '@workers-intelligence-commons/wica-hub/platform/postgres'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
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
