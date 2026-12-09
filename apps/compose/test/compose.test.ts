// Wica as Compose composes it, on PGlite in place of the Postgres server.

import { expect, test } from 'bun:test'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import type { PostgresNotifications } from '@workers-intelligence-commons/wica/platform/postgres'
import { drizzle } from 'drizzle-orm/pglite'
import { migrate } from 'drizzle-orm/pglite/migrator'
import { fakeSmtp } from '../../../packages/wica/test/email/fake-smtp.ts'
import { apiPaths, interfacePages } from '../../../packages/wica-client/src/api/protocol.ts'
import { wicaVersion } from '../scripts/compose.ts'
import { composeWica } from '../src/wica.ts'

const migrations = fileURLToPath(
  new URL('../../../packages/wica/migrations/postgres', import.meta.url),
)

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
  const wica = await composeWica(
    {
      publicUrl: 'https://wica.example.org',
      accountsSecret: null,
      model: { baseUrl: 'https://serving.example.org/v1', model: 'some-model' },
      dailyWakes: 100,
      testMode: false,
      settings: {},
    },
    db,
    notificationsOf(pg),
  )
  const health = await wica.app.request('/health')
  expect(health.status).toBe(200)
  const { version } = (await Bun.file(
    new URL('../../../package.json', import.meta.url),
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
  const wica = await composeWica(
    {
      publicUrl: 'https://wica.example.org',
      accountsSecret: 'a-test-secret-of-at-least-thirty-two-characters',
      model: { baseUrl: 'https://serving.example.org/v1', model: 'some-model' },
      dailyWakes: 100,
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

test('both images take the version of Wica as their tag and their label', async () => {
  const { version } = (await Bun.file(
    new URL('../../../package.json', import.meta.url),
  ).json()) as { version: string }
  // `bun run compose` and the end-to-end suite pass this version as WICA_VERSION.
  expect(await wicaVersion()).toBe(version)
  const dockerfile = await Bun.file(new URL('../Dockerfile', import.meta.url)).text()
  // Each stage, from its FROM to the next, by its name.
  const stages = new Map(
    dockerfile
      .split(/^FROM /mu)
      .slice(1)
      .map((stage) => [/ AS (\S+)/u.exec(stage.split('\n')[0] ?? '')?.[1], stage]),
  )
  const compose = Bun.YAML.parse(
    await Bun.file(new URL('../docker-compose.yml', import.meta.url)).text(),
  ) as {
    services: Record<string, { image: string; build: { args: Record<string, string> } }>
  }
  for (const target of ['wica', 'proxy']) {
    const stage = stages.get(target) ?? ''
    expect(stage).toMatch(/^ARG WICA_VERSION$/mu)
    expect(stage).toMatch(/^LABEL org\.opencontainers\.image\.version=\$WICA_VERSION$/mu)
    const service = compose.services[target]
    expect(service?.image).toMatch(/:\$\{WICA_VERSION:-[^}]*\}$/u)
    expect(service?.build.args.WICA_VERSION).toBe('${WICA_VERSION:-}')
  }
})

const matches = (patterns: string[], path: string) =>
  patterns.some((m) => (m.endsWith('/*') ? path.startsWith(m.slice(0, -1)) : path === m))

/** Whether Caddy sends `path` to Wica, as the matcher `@wica` of the Caddyfile decides. */
async function caddyPassesToWica(): Promise<(path: string) => boolean> {
  const caddyfile = await Bun.file(new URL('../Caddyfile', import.meta.url)).text()
  const block = /@wica \{([^}]*)\}/u.exec(caddyfile)?.[1] ?? ''
  const words = (prefix: string) =>
    block
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith(`${prefix} `))
      .flatMap((line) => line.slice(prefix.length).trim().split(/\s+/u))
  const included = words('path')
  const excluded = words('not path')
  return (path) => matches(included, path) && !matches(excluded, path)
}

test("Caddy passes every path of Wica's client on to Wica", async () => {
  const passes = await caddyPassesToWica()
  // Every function of `apiPaths` takes identifiers only, so any text stands for them.
  const paths = Object.values(apiPaths).map((pathOf) =>
    (pathOf as (...ids: string[]) => string)('x', 'y'),
  )
  expect(paths.length).toBeGreaterThan(10)
  expect(paths.filter((path) => !passes(path))).toEqual([])
})

test('Caddy serves every page of the interface Wica sends a browser to, never Wica', async () => {
  const passes = await caddyPassesToWica()
  expect(Object.values(interfacePages).filter((path) => passes(path))).toEqual([])
})

test('the built bundle loads every module and stops at its first missing setting', async () => {
  const folder = fileURLToPath(new URL('..', import.meta.url))
  const out = await mkdtemp(join(tmpdir(), 'wica-compose-bundle-'))
  try {
    // The package's own build command, writing elsewhere than its dist folder.
    const pkg = (await Bun.file(join(folder, 'package.json')).json()) as {
      scripts: { build: string }
    }
    const argv = pkg.scripts.build.replace('--outdir=dist', `--outdir=${out}`).split(' ')
    const built = Bun.spawnSync(argv, { cwd: folder, stderr: 'pipe' })
    expect(built.exitCode).toBe(0)
    const started = Bun.spawnSync(['bun', join(out, 'main.js')], {
      cwd: out,
      env: { PATH: process.env.PATH ?? '' },
      stderr: 'pipe',
    })
    expect(started.stderr.toString()).toContain('DATABASE_URL is not set')
  } finally {
    await rm(out, { recursive: true, force: true })
  }
}, 60_000)
