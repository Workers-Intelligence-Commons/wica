// A local server that serves the web build, for checking the interface in a real browser. Everything
// stays on this computer: SQLite in memory, the demonstration model, a test master key.
//
//   bun run build                     # in apps/web, writes dist/
//   bun test/e2e/wica.ts               # one person, opened through the launch address it prints
//   bun test/e2e/wica.ts accounts      # Wica's own accounts, with the sign-in page
//   bun test/e2e/wica.ts official      # one person, on the official instance
//
// It serves Wica's routes, then the files of the build, then the build's page for any other
// page load, so the interface's own addresses load it.

import { Database } from 'bun:sqlite'
import { fileURLToPath } from 'node:url'
import {
  agentsRuntime,
  createConsents,
  createModelAccess,
  createWica,
  type Instance,
  type SignInMethod,
} from '@workers-intelligence-commons/wica'
import {
  createSecrets,
  environmentMasterKey,
} from '@workers-intelligence-commons/wica/platform/secrets'
import { inProcessLinks, inProcessWake } from '@workers-intelligence-commons/wica/platform/process'
import { accountsSignIn } from '@workers-intelligence-commons/wica/platform/sign-in'
import {
  sqliteAccountsDatabase,
  sqliteAgentsStorage,
  sqlitePorts,
} from '@workers-intelligence-commons/wica/platform/sqlite'
import { defaultSuite, webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { demoModel, demoTools } from './demo-model.ts'

const LAUNCH_TOKEN = 'launch-token-for-the-browser'
const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const migrations = fileURLToPath(
  new URL('../../../../packages/wica/migrations/sqlite', import.meta.url),
)
const dist = fileURLToPath(new URL('../../dist', import.meta.url))

const now = () => new Date()
const notReady = () => new Response(null, { status: 503 })

export type DemoMode = 'single-person' | 'accounts' | 'official'

/** A text of the association that every account accepts before going on. */
const terms = {
  id: 'terms',
  version: '1',
  title: 'The terms of the official instance',
  body: 'The association runs this server for the people who use it.\n\nIt keeps your conversations only to run your agents, unless you give them to the commons.',
}

const contribution = {
  id: 'contributor',
  version: '1',
  title: 'Give your conversations to the commons',
  body: 'Your conversations go to the commons under CC0. The association keeps only anonymized information from them.\n\nYou can turn this off at any time; what you gave stays given.',
}

export async function startDemoWica(
  mode: DemoMode,
  port = 0,
  options: {
    /**
     * The web build served, and the base path it was built for (ADR 0041); `dist/` at the root
     * when absent. With `elsewhere`, the build is served from an origin of its own instead of
     * Wica's, as the official instance serves its interface from wica.app and its server from
     * api.wica.app (ADR 0042).
     */
    readonly web?: { readonly folder: string; readonly base: string; readonly elsewhere?: boolean }
    /**
     * The database's file, kept between runs, as `bun run dev` keeps one; `:memory:` when absent,
     * so that a check starts from nothing.
     */
    readonly file?: string
  } = {},
) {
  const web = options.web ?? { folder: dist, base: '' }
  const client = new Database(options.file ?? ':memory:')
  const db = drizzle(client)
  migrate(db, { migrationsFolder: migrations })
  const ports = sqlitePorts(db)
  // The single person administers Wica, so the members and roles can be tried.
  await ports.orgs.setInstanceAdmin('local', true)
  const wake = inProcessWake()
  let ids = 0
  const runtime = agentsRuntime({
    authorization: ports.authorization,
    storage: sqliteAgentsStorage(db),
    wake,
    // A model the person chose in the composer, such as one of the Test provider, answers;
    // otherwise the demonstration model, which also shows a server's form.
    model: (agent) => (agent.model === null ? demoModel() : models.modelOf(agent)),
    toolSources: () => [demoTools],
    channels: [],
    quotas: {
      takeWake: async () => ({ ok: true, value: 0 }),
      setCap: async () => ({ ok: true, value: undefined }),
      setWakeLimit: async () => ({ ok: true, value: undefined }),
    },
    now,
    newId: () => `id${++ids}`,
    newToken: () => crypto.randomUUID().replaceAll('-', ''),
    holder: 'demo',
  })
  // The server listens first, so the accounts know Wica's address when they are made.
  let handle: (request: Request, bun: unknown) => Response | Promise<Response> = notReady
  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    websocket,
    fetch: (request, bun) => handle(request, bun),
  })
  const origin = `http://127.0.0.1:${server.port}`
  // The interface's own origin, which is Wica's when the build is not served elsewhere.
  const build = Bun.file(`${web.folder}/index.html`)
  // The headers the build's host sends, as Cloudflare's `_headers` file holds them (ADR 0042), so
  // that a browser test meets the same policy the official instance serves.
  const served: Record<string, string> = {}
  for (const line of (
    await Bun.file(`${web.folder}/_headers`)
      .text()
      .catch(() => '')
  ).split('\n')) {
    const at = line.indexOf(':')
    if (at > 0) served[line.slice(0, at).trim().toLowerCase()] = line.slice(at + 1).trim()
  }
  /** The files of the build under its base path, and its page for a page load; null for nothing else. */
  const serveBuild = async (request: Request): Promise<Response | null> => {
    if (request.method !== 'GET') return null
    const full = decodeURIComponent(new URL(request.url).pathname)
    // The build answers only under its base path, as the site holds the rest of the domain.
    if (web.base !== '' && full !== web.base && !full.startsWith(`${web.base}/`)) return null
    const path = full.slice(web.base.length)
    const file = Bun.file(`${web.folder}${path}`)
    if (!path.includes('..') && path !== '/' && path !== '' && (await file.exists()))
      return new Response(file)
    // Only a page load gets the page: a 404 the client asked for stays a 404.
    if (!request.headers.get('accept')?.includes('text/html')) return null
    return new Response(build, {
      headers: { 'content-type': 'text/html; charset=utf-8', ...served },
    })
  }
  const pages =
    web.elsewhere === true
      ? Bun.serve({
          port: 0,
          hostname: '127.0.0.1',
          fetch: async (request) =>
            (await serveBuild(request)) ?? new Response(null, { status: 404 }),
        })
      : null
  const interfaceOrigin = pages === null ? origin : `http://127.0.0.1:${pages.port}`
  const methods: SignInMethod[] = [
    accountsSignIn({
      database: sqliteAccountsDatabase(db),
      wicaUrl: origin,
      secret: 'a-secret-for-the-demonstration-wica-only',
    }),
  ]
  const instance: Instance =
    mode === 'official'
      ? { kind: 'official', texts: [terms], contribution }
      : { kind: 'self-hosted' }
  const machineLinks = inProcessLinks()
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: MASTER_KEY }),
    now,
  })
  // The demonstration lists the Test provider's models and connects no provider.
  const models = createModelAccess({
    store: ports.models,
    authorization: ports.authorization,
    providers: [],
    secrets,
    now,
    newId: () => `sign-in${++ids}`,
  })
  const wica = createWica({
    ports,
    auth: {
      mode:
        mode === 'accounts'
          ? { kind: 'sign-in', methods }
          : { kind: 'single-person', launchToken: LAUNCH_TOKEN, name: 'Ada' },
    },
    now,
    agents: {
      agents: runtime.agents,
      newId: () => `request${++ids}`,
      log: runtime.log,
      sockets: { server: runtime.server, upgradeWebSocket },
      models,
    },
    machines: {
      links: machineLinks,
      sockets: {
        kind: 'here',
        host: machineLinks,
        suites: webSuites,
        suite: defaultSuite,
        upgradeWebSocket,
      },
      suites: webSuites,
      suite: defaultSuite,
      // The machine endpoints ask who signed in the way the API does: the session's person.
      person: async (c) => {
        const answer = await wica.fetch(
          new Request(`${origin}/auth/session`, { headers: c.req.raw.headers }),
        )
        if (!answer.ok) return null
        const { principal } = (await answer.json()) as { principal: { personId?: string } }
        return principal.personId ?? null
      },
    },
    secrets,
    consents: createConsents(ports.consent, instance),
    ...(web.base === '' ? {} : { interfaceAddress: `${interfaceOrigin}${web.base}` }),
  })

  handle = async (request, bun) => {
    const answer = await wica.fetch(request, bun)
    if (answer.status !== 404 || request.method !== 'GET') return answer
    return (await serveBuild(request)) ?? answer
  }
  return {
    /** The server's origin, where its API, its sign-in routes and its machines answer. */
    url: origin,
    /** The interface's home page, on the origin that serves it. */
    interface: `${interfaceOrigin}${web.base}`,
    launch: `${origin}/auth/launch?token=${LAUNCH_TOKEN}`,
    stop: async () => {
      await pages?.stop(true)
      await server.stop(true)
      client.close()
    },
  }
}

if (import.meta.main) {
  const mode = (process.argv[2] ?? 'single-person') as DemoMode
  const wica = await startDemoWica(mode, Number(process.env.PORT ?? 0))
  console.log(mode === 'accounts' ? `Open ${wica.url}` : `Open ${wica.launch}`)
}
