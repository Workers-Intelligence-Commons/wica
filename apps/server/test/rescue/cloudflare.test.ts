// The way back in of a Wica on Cloudflare, on the database Wrangler keeps on this computer. What it
// leaves unchecked is Wrangler's own link to a database in Cloudflare's hands.

import { afterAll, expect, test } from 'bun:test'
import * as fs from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { D1Database } from '@cloudflare/workers-types'
import { sqlitePorts } from '@workers-intelligence-commons/wica-core/platform/sqlite'
import { drizzle } from 'drizzle-orm/d1'
import { migrate } from 'drizzle-orm/d1/migrator'
import { getPlatformProxy } from 'wrangler'
import { rescue } from '../../src/rescue/cloudflare.ts'

const migrations = fileURLToPath(
  new URL('../../../../packages/core/migrations/sqlite', import.meta.url),
)
const folder = await fs.mkdtemp(join(tmpdir(), 'wica-rescue-test-'))
afterAll(() => fs.rm(folder, { recursive: true, force: true }))

test('names an administrator and gives a link, in the database of the deploy', async () => {
  const config = join(folder, 'wrangler.json')
  await fs.writeFile(
    config,
    JSON.stringify({
      name: 'wica',
      compatibility_date: '2026-12-01',
      d1_databases: [{ binding: 'DB', database_name: 'wica', database_id: 'a-database' }],
      vars: { WICA_URL: 'https://wica.example.org' },
    }),
  )
  const open = () =>
    getPlatformProxy<{ DB: D1Database }>({
      configPath: config,
      persist: { path: join(folder, '.wrangler/state/v3') },
    })
  const before = await open()
  const db = drizzle(before.env.DB)
  await migrate(db, { migrationsFolder: migrations })
  await sqlitePorts(db).auth.people.create({
    id: 'ada',
    name: 'Ada',
    email: 'ada@example.org',
    at: new Date(),
  })
  await before.dispose()

  const local = { config, local: true }
  expect(await rescue(['admin', 'grant', 'ada@example.org'], local)).toMatchObject({ ok: true })
  const given = await rescue(['sign-in', 'link', 'ada@example.org'], local)
  expect(given.ok).toBe(true)
  expect(given.line).toContain('https://wica.example.org/enter#')
  expect((await rescue(['sign-in'], local)).ok).toBe(false)

  const after = await open()
  const ports = sqlitePorts(drizzle(after.env.DB))
  expect(await ports.orgs.instanceAdmins()).toEqual({ ok: true, value: ['ada'] })
  await after.dispose()
}, 60_000)
