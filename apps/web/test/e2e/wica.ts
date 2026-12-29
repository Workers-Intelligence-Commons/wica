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

import {
  type ThisComputer,
  createConsents,
  type Instance,
  repeatForever,
  tickForever,
} from '@workers-intelligence-commons/wica-core'
import { Database } from 'bun:sqlite'
import { fileURLToPath } from 'node:url'
import { assembleWica } from '@workers-intelligence-commons/wica-core/platform/assemble'
import {
  createSecrets,
  environmentMasterKey,
} from '@workers-intelligence-commons/wica-core/platform/secrets'
import {
  inProcessLinks,
  inProcessWake,
  accessEndedOn,
} from '@workers-intelligence-commons/wica-core/platform/process'
import { notificationChannels } from '@workers-intelligence-commons/wica-core/platform/notifications'
import {
  createInstanceSettings,
  type InstancePlatform,
  type Settings,
} from '@workers-intelligence-commons/wica-core/platform/settings'
import { smtpSender } from '@workers-intelligence-commons/wica-core/platform/smtp'
import { announceSetupToken } from '@workers-intelligence-commons/wica-core/platform/administrators'
import {
  chosenSignIn,
  type SignInChoice,
} from '@workers-intelligence-commons/wica-core/platform/sign-in'
import {
  sqliteAgentsStorage,
  sqlitePorts,
} from '@workers-intelligence-commons/wica-core/platform/sqlite'
import { defaultSuite, webSuites } from '@workers-intelligence-commons/wica-core/protocol/suites'
import { drizzle } from 'drizzle-orm/bun-sqlite'
import { migrate } from 'drizzle-orm/bun-sqlite/migrator'
import { upgradeWebSocket, websocket } from 'hono/bun'
import { appsServers } from '../../../../packages/core/test/connectors/apps-server.ts'
import { fakeConnectorServer } from '../../../../packages/core/test/connectors/fake-server.ts'
import { out } from '../../scripts/out.ts'
import { demoModel, type DemoScript, demoTools, VAULT_SECRET } from './demo-model.ts'
import { fakeSmtp } from '../../../../packages/core/test/email/fake-smtp.ts'
import { memoryFiles } from '../../../../packages/core/test/fixtures/memory-files.ts'
import { scriptsHere } from '../../../../packages/core/test/scripts/engine.ts'

const LAUNCH_TOKEN = 'launch-token-for-the-browser'
const MASTER_KEY = btoa(String.fromCharCode(...new Uint8Array(32).fill(7)))
const migrations = fileURLToPath(
  new URL('../../../../packages/core/migrations/sqlite', import.meta.url),
)
const dist = out()

const now = () => new Date()
/** A network without anything on it. */
const nowhere = (async () => new Response(null, { status: 503 })) as unknown as typeof fetch
const notReady = () => new Response(null, { status: 503 })

export type DemoMode = 'single-person' | 'accounts' | 'official'

/** The address of the known service the demonstration answers for, and where its page is here. */
const NOTION = 'https://mcp.notion.com'
const NOTION_PAGE = '/pretend/notion'

/**
 * A pretend Notion, so that connecting a service can be tried to the end: it answers at Notion's
 * address for Wica alone, and its sign-in page is served by this computer. Any other address
 * fails, so nothing leaves the computer.
 */
function pretendNotion(origin: () => string) {
  const server = fakeConnectorServer({ auth: 'oauth', origin: NOTION })
  const answer = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    const response = await server.fetch(request)
    if (!new URL(request.url).pathname.startsWith('/.well-known/oauth-authorization-server'))
      return response
    const described = (await response.json()) as Record<string, unknown>
    return Response.json({ ...described, authorization_endpoint: `${origin()}${NOTION_PAGE}` })
  }
  return {
    fetch: answer as typeof fetch,
    /** The page where the person agrees, as Notion's would ask them. */
    async page(request: Request): Promise<Response> {
      const asked = new URL(request.url)
      const back = await server.approve(`${NOTION}/authorize${asked.search}`)
      return new Response(
        `<!doctype html><meta name="viewport" content="width=device-width"><title>Pretend Notion</title>
<h1>Pretend Notion</h1><p>Let Wica read and write your pages?</p>
<p><a href="${back.replaceAll('&', '&amp;')}">Allow</a></p>`,
        { headers: { 'content-type': 'text/html; charset=utf-8' } },
      )
    },
  }
}

/**
 * A pretend OpenRouter, so that a model's sign-in can be tried to the end: it answers the two
 * addresses Wica reads after the person signed in, as OpenRouter's would, and its model always
 * says the same words; any other address goes on to `rest`. Its sign-in page is not served
 * here: a browser check answers it itself.
 */
export const PRETEND_OPENROUTER_CODE = 'pretend-openrouter-code'
function pretendOpenRouter(rest: typeof fetch): typeof fetch {
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input, init)
    const asked = new URL(request.url)
    if (asked.origin !== 'https://openrouter.ai') return rest(input, init)
    if (asked.pathname === '/api/v1/auth/keys') {
      const { code } = (await request.json()) as { code?: string }
      return code === PRETEND_OPENROUTER_CODE
        ? Response.json({ key: 'pretend-openrouter-key' })
        : Response.json({ error: { message: 'Invalid code' } }, { status: 403 })
    }
    // What a key is checked with before Wica keeps it: any key is good here.
    if (asked.pathname === '/api/v1/key') return Response.json({ data: { label: 'pretend' } })
    if (asked.pathname === '/api/v1/models')
      return Response.json({
        data: [{ id: 'pretend/model', name: 'Pretend model', context_length: 32_000 }],
      })
    if (asked.pathname === '/api/v1/chat/completions') return pretendReply(PRETEND_REPLY)
    return new Response(null, { status: 404 })
  }) as typeof fetch
}

/** What the pretend OpenRouter's model always answers, so that setup can be seen going on. */
export const PRETEND_REPLY =
  'Thank you, that helps. From what you tell me, a Wicamarade could keep your paperwork in order: it would read the letters you get, and remind you of what is due. Shall I make it?'

/** One event of a streamed answer. */
const chunk = (body: object) => `data: ${JSON.stringify(body)}\n\n`

/** A streamed answer of Chat Completions that says `text`, a few words at a time. */
function pretendReply(text: string): Response {
  const words = text.split(/(?<=\s)/u)
  const lines = [
    ...words.map((word) =>
      chunk({ choices: [{ index: 0, delta: { content: word }, finish_reason: null }] }),
    ),
    chunk({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }),
    'data: [DONE]\n\n',
  ]
  return new Response(lines.join(''), { headers: { 'content-type': 'text/event-stream' } })
}

/** A text of the association that every account accepts before going on. */
const terms = {
  id: 'terms',
  version: '1',
  title: 'The terms of the official instance',
  body: 'The association runs this server for the people who use it.\n\nIt keeps your conversations only to run your agents.',
}

const done = async (change: () => unknown) => {
  change()
  return { ok: true, value: undefined } as const
}

/** A computer that keeps in memory what its person opens; no file of this one is reached. */
function pretendComputer(): ThisComputer {
  let shell = false
  const folders = new Map<string, boolean>()
  return {
    machine: () => null,
    view: () => ({
      account: 'ada',
      shell,
      folders: [...folders].map(([path, write]) => ({ path, write })),
    }),
    folder: async (path) => ({ ok: true, value: path }),
    openFolder: (path, write) => done(() => folders.set(path, write)),
    closeFolder: (path) => done(() => folders.delete(path)),
    setShell: (open) => done(() => (shell = open)),
  }
}

const sender = ({ from, smtp }: { from: string; smtp?: object }) =>
  smtpSender({ host: '', ...smtp, from })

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
    /** Whether no model answers but the Test provider's, as on a Wica nobody connected one to. */
    readonly mute?: boolean
    /** Milliseconds between two words of the demonstration model. */
    readonly delayMs?: number
    /** What the demonstration model says to some requests, before what it says to any. */
    readonly script?: DemoScript
    /**
     * The clients of the services that need one (ADR 0064), as an administrator set them. Absent,
     * this server holds none, and those services do not show. The values are pretend: no vendor is
     * reached.
     */
    readonly clients?: Settings['clients']
    /** Whether this server is one person's own, which offers fewer settings (ADR 0080). */
    readonly alone?: boolean
    /**
     * Takes the emails, which a server on this computer receives in place of a real one; absent, no
     * administrator set how emails leave.
     */
    readonly emails?: (email: { readonly to: string; readonly text: string }) => void
    /** How people come in with `accounts`: Wica itself when absent, or an SSO on this computer. */
    readonly signIn?: SignInChoice
    /** Who sent each request, as a server behind a proxy sees it; nothing is left to set when absent. */
    readonly visitors?: InstancePlatform['visitors']
    /** Takes the line that gives the code of the first administrator, as a server's log does. */
    readonly announce?: (line: string) => void
    /** Wica's clock, the computer's when absent, such as one a test moves on. */
    readonly now?: () => Date
    /**
     * What carries the notifications to the browsers and to ntfy. Absent, nothing does, so that
     * nothing leaves the computer: every place then says that it did not take them.
     */
    readonly push?: typeof fetch
    /**
     * The providers of models, invented; absent, a pretend OpenRouter answers and nothing else does.
     */
    readonly modelFetch?: typeof fetch
    /** Settings of the instance, set before it starts. */
    readonly set?: Partial<Settings>
    /** What answers before Wica does, such as the doors of a demonstration with several people. */
    readonly before?: (request: Request) => Promise<Response | null>
  } = {},
) {
  const clock = options.now ?? now
  const web = options.web ?? { folder: dist, base: '' }
  const client = new Database(options.file ?? ':memory:')
  const db = drizzle(client)
  migrate(db, { migrationsFolder: migrations })
  client.run('PRAGMA foreign_keys = ON')
  const wake = inProcessWake()
  const ports = sqlitePorts(db, {}, accessEndedOn(wake))
  // The single person administers Wica, so the members and roles can be tried.
  if (mode !== 'accounts') await ports.orgs.setInstanceAdmin('local', true)
  // The server listens first, so the accounts know Wica's address when they are made.
  let handle: (request: Request, bun: unknown) => Response | Promise<Response> = notReady
  const server = Bun.serve({
    port,
    hostname: '127.0.0.1',
    websocket,
    fetch: (request, bun) => handle(request, bun),
  })
  // A passkey goes with a name, never with a number.
  const origin = `http://${mode === 'accounts' ? 'localhost' : '127.0.0.1'}:${server.port}`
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
  const instance: Instance =
    mode === 'official' ? { kind: 'official', texts: [terms] } : { kind: 'self-hosted' }
  const machineLinks = inProcessLinks()
  const notion = pretendNotion(() => origin)
  // A pretend calendar whose tool brings a page, and a mail server, to try the closed frame (ADR
  // 0059) as a Connector a person adds at https://calendar.test/mcp; nothing leaves the computer.
  const apps = appsServers()
  const connectorsFetch = ((input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input)
    return /^https:\/\/(calendar|mail)\.test\//u.test(url)
      ? apps.fetch(input, init)
      : notion.fetch(input, init)
  }) as typeof fetch
  const secrets = createSecrets({
    store: ports.secrets,
    masterKey: environmentMasterKey({ current: MASTER_KEY }),
    now: clock,
    fetch: notion.fetch,
  })
  // The secret the "vault" message sends, kept as Wica keeps a Connector's, so that Wica hides it.
  const kept = await secrets.write(
    { owner: { kind: 'instance' }, name: 'connector:demo-vault' },
    { kind: 'key', key: VAULT_SECRET },
  )
  if (!kept.ok) throw new Error('the demonstration could not keep its secret')
  const settings = createInstanceSettings({ store: ports.settings, secrets, now: clock })
  const { clients } = options
  if (clients) await settings.change('clients', () => clients)
  for (const [name, value] of Object.entries(options.set ?? {}))
    await settings.change(name as keyof Settings, () => value as never)
  const mail = options.emails ? await fakeSmtp({ security: 'none' }, options.emails) : null
  if (mail)
    await settings.change('email', () => ({
      from: 'Wica <wica@example.org>',
      smtp: { host: mail.host, port: mail.port, security: 'none' },
    }))
  const signIn = await chosenSignIn(options.signIn ?? { way: 'wica' }, {
    stores: ports.auth,
    secrets,
    now: clock,
    wicaUrl: origin,
    interfaceAddress: `${interfaceOrigin}${web.base}`,
    email: () => {
      const setting = settings.current().email
      return setting && sender(setting)
    },
    directory: () => settings.current().scim,
    orgs: ports.orgs,
    settings,
  })
  if (options.announce) await announceSetupToken(ports.orgs, clock(), options.announce)
  // Assembled as every platform assembles it, so that a Wicamarade has here all it has there.
  const wica = assembleWica({
    ports,
    agentsStorage: sqliteAgentsStorage(db),
    files: memoryFiles(),
    wake,
    upgradeWebSocket,
    auth: {
      mode:
        mode === 'accounts'
          ? { kind: 'sign-in', signIn }
          : { kind: 'single-person', launchToken: LAUNCH_TOKEN, name: 'Ada' },
    },
    now: clock,
    // A model the person chose in the composer, such as one of the Test provider, answers;
    // otherwise the demonstration model, which also shows a server's form.
    ...(options.mute === true
      ? {}
      : { defaultModel: { id: 'demo', port: demoModel(options.delayMs, options.script) } }),
    // No provider is reached: a key typed here goes nowhere.
    modelFetch: options.modelFetch ?? pretendOpenRouter(notion.fetch),
    toolSources: () => [demoTools(options.delayMs)],
    connectors: { fetch: connectorsFetch },
    settings,
    // An administrator tries the email and the S3 service they set, which are on this computer.
    instance: {
      several: options.alone !== true,
      email: { kind: 'smtp', sender },
      ...(options.visitors
        ? {
            visitors: (request, proxy = settings.current().proxy ?? undefined) =>
              options.visitors!(request, proxy),
          }
        : {}),
    },
    machines: {
      links: machineLinks,
      routes: {
        host: machineLinks,
        suites: webSuites,
        suite: defaultSuite,
        ...(mode === 'single-person' ? { computer: pretendComputer() } : {}),
      },
    },
    secrets,
    channels: (email) =>
      notificationChannels({ now: clock, email, secrets, outward: options.push ?? nowhere }),
    scripts: scriptsHere(),
    consents: createConsents(ports.consent, instance),
    ...(web.base === '' ? {} : { interfaceAddress: `${interfaceOrigin}${web.base}` }),
  })
  // Timers and checks come due here as on every server.
  const stopTicking = tickForever(wica.agents, { now: clock })
  const stopMoving = repeatForever(wica.moveFiles, 10_000)

  handle = async (request, bun) => {
    if (new URL(request.url).pathname === NOTION_PAGE) return notion.page(request)
    const first = await options.before?.(request)
    if (first) return first
    const answer = await wica.app.fetch(request, bun as never)
    if (answer.status !== 404 || request.method !== 'GET') return answer
    return (await serveBuild(request)) ?? answer
  }
  return {
    /** The server's origin, where its API, its sign-in routes and its machines answer. */
    url: origin,
    /** The interface's home page, on the origin that serves it. */
    interface: `${interfaceOrigin}${web.base}`,
    launch: `${origin}/auth/launch?token=${LAUNCH_TOKEN}`,
    /** The organizations, to set a scene no page of this one person can. */
    orgs: ports.orgs,
    /** The accounts and what lets people in, to set a scene from before the server started. */
    auth: ports.auth,
    /** The answers of the permissions, to set a scene before the person warned of YOLO. */
    permissions: ports.permissions,
    /** The ledger and the banks, to set a scene of what was spent before the server started. */
    spending: ports.spending,
    banks: ports.banks,
    /** The tool calls that reached the pretend calendar and mail server, by server. */
    appsCalls: apps.calls,
    /** Goes on with a change of the files' place, as the server's timer does. */
    moveFiles: () => wica.moveFiles(),
    /** Does what is due, such as a timer, as the server's clock does on its own. */
    tick: () => wica.agents.tick(),
    stop: async () => {
      await pages?.stop(true)
      stopTicking()
      stopMoving()
      await server.stop(true)
      await wica.close()
      await mail?.close()
      client.close()
    },
  }
}

if (import.meta.main) {
  const mode = (process.argv[2] ?? 'single-person') as DemoMode
  // `WICA_DEMO_PUSH=outside` lets the notifications go to the push service of the browser's maker.
  const outside = process.env.WICA_DEMO_PUSH === 'outside'
  // `WEB_FOLDER` names a build kept apart, which the next `bun run build` does not change.
  const folder = process.env.WEB_FOLDER
  const wica = await startDemoWica(mode, Number(process.env.PORT ?? 0), {
    ...(outside ? { push: fetch } : {}),
    ...(folder ? { web: { folder, base: '' } } : {}),
    ...(mode === 'accounts'
      ? {
          announce: console.log,
          emails: ({ to, text }) => console.log(`\n--- An email to ${to}\n${text}\n---`),
        }
      : {}),
  })
  console.log(mode === 'accounts' ? `Open ${wica.url}` : `Open ${wica.launch}`)
}
