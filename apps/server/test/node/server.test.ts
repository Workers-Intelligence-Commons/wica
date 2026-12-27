// The Wica that the Node entry composes, on PGlite in place of the Postgres server.

import { afterAll, expect, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import {
  postgresPorts,
  type PostgresNotifications,
} from '@workers-intelligence-commons/wica-core/platform/postgres'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { folderObjects } from '@workers-intelligence-commons/wica-core/platform/files'
import { environmentMasterKey } from '@workers-intelligence-commons/wica-core/platform/secrets'
import { fakeSmtp } from '../../../../packages/core/test/email/fake-smtp.ts'
import { signedIn } from '../../../../packages/core/test/fixtures/signed-in.ts'
import type { NodeConfig } from '../../src/node/config.ts'
import { nodeWica } from '../../src/node/wica.ts'

const migrations = fileURLToPath(
  new URL('../../../../packages/core/migrations/postgres', import.meta.url),
)

const folder = await fs.mkdtemp(join(tmpdir(), 'wica-server-files-'))
const objects = folderObjects({ folder, fs })
const config: NodeConfig = {
  url: 'https://wica.example.org',
  interfaceAddress: '',
  masterKey: environmentMasterKey({ current: btoa('k'.repeat(32)) }),
  signIn: { way: 'wica' },
}
afterAll(() => fs.rm(folder, { recursive: true, force: true }))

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
  const wica = await nodeWica(config, db, notificationsOf(pg), objects)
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

test('an administrator sets the email server, which sends the sign-in links and notifications at once', async () => {
  const smtp = await fakeSmtp({ security: 'none' })
  const pg = new PGlite()
  const db = drizzle(pg)
  await migrate(db, { migrationsFolder: migrations })
  const wica = await nodeWica(config, db, notificationsOf(pg), objects)
  const way = async () => (await wica.app.request('/auth/way')).json()
  expect(await way()).toMatchObject({ way: 'wica', emailLinks: false })
  const ports = postgresPorts(db)
  const at = new Date()
  await ports.auth.people.create({ id: 'root', name: 'Root', at })
  await ports.orgs.setInstanceAdmin('root', true)
  const saved = await wica.app.request('/api/admin/instance/settings/email', {
    method: 'PUT',
    headers: { ...(await signedIn(ports.auth, 'root')), 'content-type': 'application/json' },
    body: JSON.stringify({
      from: 'Wica <wica@example.org>',
      host: smtp.host,
      port: smtp.port,
      security: 'none',
    }),
  })
  expect(saved.status).toBe(200)
  expect(await way()).toMatchObject({ way: 'wica', emailLinks: true })
  await ports.auth.signUp.invite({ email: 'ada@example.org', invitedBy: 'root', invitedAt: at })
  const post = (path: string, body: object) =>
    wica.app.request(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: 'https://wica.example.org' },
      body: JSON.stringify(body),
    })
  expect((await post('/auth/wica/link', { email: 'ada@example.org' })).status).toBe(202)
  // The answer never waits for the email, which would tell who has an account.
  for (let i = 0; i < 100 && smtp.delivered.length === 0; i++) await Bun.sleep(20)
  expect(smtp.delivered.map((d) => d.recipients)).toEqual([['ada@example.org']])
  const link = new URL(smtp.delivered[0]?.text.match(/https:\/\/\S+/u)?.[0] ?? '')
  expect(link.origin).toBe('https://wica.example.org')
  const opened = await post('/auth/wica/link/enter', { token: link.hash.slice(1), name: 'Ada' })
  expect(opened.status).toBe(204)
  const cookie = opened.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ')
  const channels = await wica.app.request('/api/settings/notification-channels', {
    headers: { cookie },
  })
  expect(((await channels.json()) as { channels: string[] }).channels).toContain('email')
  await wica.close()
  await pg.close()
  await smtp.close()
})
