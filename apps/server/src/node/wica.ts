// The Node entry of Wica: Postgres for every port, `LISTEN/NOTIFY` to wake streams across
// processes, Node's WebSocket for the streams and the machines, the one way in that its variables
// choose, and what the settings of the instance may choose here: email over SMTP and an
// S3 service (ADR 0080).

import { lookup } from 'node:dns/promises'
import * as fs from 'node:fs/promises'
import type { IncomingMessage } from 'node:http'
import * as os from 'node:os'
import { upgradeWebSocket } from '@hono/node-server'
import { createConsents, type PostgresDatabase } from '@workers-intelligence-commons/wica-core'
import { assembleWica } from '@workers-intelligence-commons/wica-core/platform/assemble'
import {
  postgresAgentsStorage,
  type PostgresNotifications,
  postgresPorts,
  postgresLinks,
  postgresWake,
  accessEndedOn,
} from '@workers-intelligence-commons/wica-core/platform/postgres'
import {
  createSecrets,
  rewrapDataKeysAtStart,
} from '@workers-intelligence-commons/wica-core/platform/secrets'
import { notificationChannels } from '@workers-intelligence-commons/wica-core/platform/notifications'
import {
  createInstanceSettings,
  type InstancePlatform,
  type InstanceSettings,
} from '@workers-intelligence-commons/wica-core/platform/settings'
import {
  instanceAt,
  linkedBillingApp,
} from '@workers-intelligence-commons/wica-core/platform/official'
import type { ObjectStore } from '@workers-intelligence-commons/wica-core/platform/files'
import { withEndpointLinks } from '@workers-intelligence-commons/wica-core/platform/links'
import { publicOnlyFetch } from '@workers-intelligence-commons/wica-core/platform/public-fetch'
import { chosenSignIn } from '@workers-intelligence-commons/wica-core/platform/sign-in'
import { smtpSender } from '@workers-intelligence-commons/wica-core/platform/smtp'
import {
  defaultSuite,
  type Suite,
  webSuites,
} from '@workers-intelligence-commons/wica-core/protocol/suites'
import { slhDsaSuite } from '@workers-intelligence-commons/wica-core/protocol/suites/node'
import { Hono } from 'hono'
import type { Sql } from 'postgres'
import { checkedFetch } from './checked-fetch.ts'
import type { NodeConfig } from './config.ts'
import { nodeScripts, nodeTurnScripts } from './scripts.ts'
import { ADDRESS_HEADER, PROXY, senders } from './sender.ts'

/** The addresses a name has now. */
const addressesOf = async (hostname: string) =>
  (await lookup(hostname, { all: true, verbatim: true })).map((found) => found.address)

/** `LISTEN/NOTIFY` over postgres.js, which listens on a connection of its own. */
export function postgresJsNotifications(sql: Sql): PostgresNotifications {
  return {
    async listen(channel, onPayload) {
      const { unlisten } = await sql.listen(channel, onPayload)
      return unlisten
    },
    async notify(channel, payload) {
      await sql.notify(channel, payload)
    },
  }
}

const now = () => new Date()

type Arrived = { readonly headers: Headers; readonly peer?: string | undefined }

export type ComposedWica = {
  readonly app: Hono
  /** Fires the agents' timers and runs their waiting queues; the process calls it on a schedule. */
  readonly agents: { tick(): Promise<{ ok: true; value: Date | null } | { ok: false }> }
  /** Forgets the guests idle for 30 days; the process calls it on a timer. */
  readonly forgetIdleGuests: () => Promise<unknown>
  /** Settles the files and finishes what stopped half-way; the process calls it on a timer. */
  readonly tidyFiles: () => Promise<unknown>
  /** Goes on with a change of the files' place; the process calls it every few seconds. */
  readonly moveFiles: () => Promise<unknown>
  /** Asks the SSO whether people still have access; the process calls it on a timer. */
  readonly askAgain: () => Promise<unknown>
  readonly close: () => Promise<void>
}

/** The suites of machine keys this server runs: those of WebCrypto, and SLH-DSA on Node. */
const SUITES: readonly Suite[] = [...webSuites, slhDsaSuite]

/** Wica over a Postgres database and its notifications, already migrated. */
export async function nodeWica(
  config: NodeConfig,
  db: PostgresDatabase,
  notifications: PostgresNotifications,
  /** Where the files are while no S3 service keeps them. */
  objects: ObjectStore,
): Promise<ComposedWica> {
  const { url: publicUrl, masterKey, interfaceAddress } = config
  const woken = await postgresWake(notifications)
  if (!woken.ok)
    throw new Error('could not listen to Postgres notifications', { cause: woken.failure })
  const { wake, close: closeWake } = woken.value
  const ports = postgresPorts(
    db,
    { guestDailyMessages: () => settings.current().limits.guestDailyMessages },
    accessEndedOn(wake),
  )
  // A machine's socket lands in one process; the other processes reach it through Postgres.
  const linked = await postgresLinks(notifications)
  if (!linked.ok)
    throw new Error('could not listen to Postgres notifications', { cause: linked.failure })
  const sockets = linked.value.links
  const close = async () => {
    await linked.value.close()
    await closeWake()
  }
  // Wica sits on the deployment's network: the addresses people give it, of Connectors, of
  // machine endpoints, of notification servers, of the token endpoints that refresh a
  // Connector's sign-in and of model providers, may reach only public addresses.
  const outward = publicOnlyFetch({ resolve: addressesOf })
  // Anyone chooses where their notifications go, a guest too, so their connection is checked as well.
  const notifying = publicOnlyFetch({ resolve: addressesOf, fetch: checkedFetch() })
  const secrets = createSecrets({ store: ports.secrets, masterKey, now, fetch: outward })
  // A master key that changed leaves data keys under the older one until they are rewrapped.
  await rewrapDataKeysAtStart(secrets, (line) => console.error(line))
  const settings: InstanceSettings = createInstanceSettings({ store: ports.settings, secrets, now })
  const email: NonNullable<InstancePlatform['email']> = {
    kind: 'smtp',
    sender: ({ from, smtp }) => smtpSender({ host: '', ...smtp, from }),
  }
  const signIn = await chosenSignIn(config.signIn, {
    stores: ports.auth,
    secrets,
    now,
    wicaUrl: publicUrl,
    interfaceAddress,
    email: () => {
      const setting = settings.current().email
      return setting && email.sender(setting)
    },
    directory: () => settings.current().scim,
    orgs: ports.orgs,
    settings,
  })
  const instance = instanceAt(publicUrl)
  const senderOf = senders({
    onFly: config.onFly === true,
    proxies: async () => (await lookup(PROXY, { all: true })).map((found) => found.address),
    proxy: () => settings.current().proxy,
    now: Date.now,
  })
  /** The headers each request had, and what sent it here, before Wica wrote over them. */
  const arrived = new WeakMap<Request, Arrived>()
  const wica = assembleWica({
    ports,
    agentsStorage: postgresAgentsStorage(db),
    files: { objects },
    settings,
    instance: {
      several: true,
      server: os.hostname(),
      email,
      // Fly.io says who sent each request, so nothing is left to set there.
      ...(config.onFly
        ? {}
        : {
            visitors: async (request, proxy) => {
              const { headers, peer } = arrived.get(request) ?? { headers: new Headers() }
              return senderOf(headers, peer, proxy)
            },
          }),
      // Only the official instance links Claude organizations, with its own OAuth app (ADR 0050).
      ...(instance.kind === 'official'
        ? {
            linkedBilling: linkedBillingApp({
              readFile: (path) => fs.readFile(path, 'utf8'),
              fetch: outward,
              now,
            }),
          }
        : {}),
    },
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', signIn } },
    now,
    modelFetch: outward,
    ...(config.testTools ? { testModels: { namedCalls: true } } : {}),
    // The agents reach the machines through the Machines MCP, whichever process holds them.
    machines: {
      links: withEndpointLinks(ports.machines, sockets, { fetch: outward }),
      routes: {
        host: sockets,
        suites: SUITES,
        suite: defaultSuite,
        endpoints: { allow: (url) => url.protocol === 'https:' },
      },
    },
    connectors: { fetch: outward },
    channels: (sender) =>
      notificationChannels({
        now,
        email: sender,
        secrets,
        address: publicUrl,
        outward: notifying,
      }),
    secrets,
    scripts: nodeScripts(),
    turnScripts: nodeTurnScripts(),
    consents: createConsents(ports.consent, instance),
    interfaceAddress,
    ownAddress: () => publicUrl,
    // Written on every request below, over anything the request said.
    clientAddress: (request) => request.headers.get(ADDRESS_HEADER) ?? undefined,
  })
  return {
    app: atPublicOrigin(wica.app, publicUrl, senderOf, arrived),
    agents: wica.agents,
    forgetIdleGuests: wica.forgetIdleGuests,
    tidyFiles: wica.tidyFiles,
    moveFiles: wica.moveFiles,
    askAgain: async () => signIn.tend(),
    close,
  }
}

/**
 * Wica as people reach it through the reverse proxy: each request takes the public origin, so
 * the addresses Wica writes, such as its OAuth issuer, are the ones people use, and the address of
 * who sent it, as far as something the request cannot make up tells it.
 */
function atPublicOrigin(
  wica: Hono,
  publicUrl: string,
  senderOf: ReturnType<typeof senders>,
  arrived: WeakMap<Request, Arrived>,
): Hono {
  const origin = new URL(publicUrl).origin
  return new Hono().all('*', async (c) => {
    const url = new URL(c.req.url)
    const request = new Request(`${origin}${url.pathname}${url.search}`, c.req.raw)
    const served = c.env as { readonly incoming?: IncomingMessage } | undefined
    const peer = served?.incoming?.socket.remoteAddress
    arrived.set(request, { headers: new Headers(request.headers), peer })
    const { address } = await senderOf(request.headers, peer)
    request.headers.delete(ADDRESS_HEADER)
    if (address !== null) request.headers.set(ADDRESS_HEADER, address)
    return wica.fetch(request, c.env)
  })
}
