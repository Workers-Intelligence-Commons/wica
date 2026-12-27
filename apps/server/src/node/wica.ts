// The Node entry of Wica: Postgres for every port, `LISTEN/NOTIFY` to wake streams across
// processes, Node's WebSocket for the streams and the machines, the ways to sign in that its
// variables turn on, and what the settings of the instance may choose here: email over SMTP and an
// S3 service (ADR 0080).

import { lookup } from 'node:dns/promises'
import * as fs from 'node:fs/promises'
import * as os from 'node:os'
import { upgradeWebSocket } from '@hono/node-server'
import {
  createConsents,
  type PostgresDatabase,
  type SignInMethod,
} from '@workers-intelligence-commons/wica-core'
import { assembleWica } from '@workers-intelligence-commons/wica-core/platform/assemble'
import {
  type Directory,
  ldapSignIn,
  ldaptsDirectory,
  samlSignIn,
} from '@workers-intelligence-commons/wica-core/platform/directory'
import {
  postgresAccountsDatabase,
  postgresAgentsStorage,
  type PostgresNotifications,
  postgresPorts,
  postgresLinks,
  postgresWake,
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
import {
  ldapSetting,
  providerSignIns,
  samlSetting,
  scimSetting,
} from '@workers-intelligence-commons/wica-core/platform/sign-in-variables'
import type { Variables } from '@workers-intelligence-commons/wica-core/platform/variables'
import type { ObjectStore } from '@workers-intelligence-commons/wica-core/platform/files'
import { withEndpointLinks } from '@workers-intelligence-commons/wica-core/platform/links'
import { publicOnlyFetch } from '@workers-intelligence-commons/wica-core/platform/public-fetch'
import { accountsSignIn } from '@workers-intelligence-commons/wica-core/platform/sign-in'
import { smtpSender } from '@workers-intelligence-commons/wica-core/platform/smtp'
import {
  defaultSuite,
  type Suite,
  webSuites,
} from '@workers-intelligence-commons/wica-core/protocol/suites'
import { slhDsaSuite } from '@workers-intelligence-commons/wica-core/protocol/suites/node'
import { Hono } from 'hono'
import type { Sql } from 'postgres'
import type { NodeConfig } from './config.ts'
import { nodeScripts } from './scripts.ts'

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
  readonly close: () => Promise<void>
}

/** The suites of machine keys this server runs: those of WebCrypto, and SLH-DSA on Node. */
const SUITES: readonly Suite[] = [...webSuites, slhDsaSuite]

/**
 * The sign-in methods through a company's directory, which need Node: LDAP when `WICA_LDAP_URL`
 * is set, SAML when `WICA_SAML_METADATA` holds the identity provider's metadata.
 */
function directorySignIns(settings: Variables, publicUrl: string): SignInMethod[] {
  const methods: SignInMethod[] = []
  const ldap = ldapSetting(settings)
  if (ldap !== null) {
    const { label, ...connection } = ldap
    const directory: Directory = ldaptsDirectory(connection)
    methods.push(ldapSignIn({ id: 'ldap', label, directory }))
  }
  const saml = samlSetting(settings)
  if (saml !== null)
    methods.push(
      samlSignIn({
        id: 'saml',
        label: saml.label,
        identityProviderMetadata: saml.metadata,
        wicaUrl: publicUrl,
      }),
    )
  return methods
}

/** Wica over a Postgres database and its notifications, already migrated. */
export async function nodeWica(
  config: NodeConfig,
  db: PostgresDatabase,
  notifications: PostgresNotifications,
  /** Where the files are while no S3 service keeps them. */
  objects: ObjectStore,
): Promise<ComposedWica> {
  const { variables, url: publicUrl, masterKey } = config
  const ports = postgresPorts(db, {
    guestDailyMessages: () => settings.current().limits.guestDailyMessages,
  })
  const woken = await postgresWake(notifications)
  if (!woken.ok)
    throw new Error('could not listen to Postgres notifications', { cause: woken.failure })
  const { wake, close: closeWake } = woken.value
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
  const outward = publicOnlyFetch({
    resolve: async (hostname) =>
      (await lookup(hostname, { all: true, verbatim: true })).map((found) => found.address),
  })
  const secrets = createSecrets({ store: ports.secrets, masterKey, now, fetch: outward })
  // A master key that changed leaves data keys under the older one until they are rewrapped.
  await rewrapDataKeysAtStart(secrets, (line) => console.error(line))
  const settings: InstanceSettings = createInstanceSettings({ store: ports.settings, secrets, now })
  const email: NonNullable<InstancePlatform['email']> = {
    kind: 'smtp',
    sender: ({ from, smtp }) => smtpSender({ host: '', ...smtp, from }),
  }
  const { WICA_ACCOUNTS_SECRET: accountsSecret } = variables
  const methods: SignInMethod[] = [
    ...(accountsSecret
      ? [
          accountsSignIn({
            database: postgresAccountsDatabase(db),
            wicaUrl: publicUrl,
            secret: accountsSecret,
            email: () => {
              const setting = settings.current().email
              return setting && email.sender(setting)
            },
          }),
        ]
      : []),
    ...providerSignIns(variables),
    ...directorySignIns(variables, publicUrl),
  ]
  const scim = scimSetting(variables)
  const instance = instanceAt(publicUrl)
  const wica = assembleWica({
    ports,
    agentsStorage: postgresAgentsStorage(db),
    files: { objects },
    settings,
    instance: {
      several: true,
      server: os.hostname(),
      email,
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
    auth: { mode: { kind: 'sign-in', methods, ...(scim ? { scim } : {}) } },
    now,
    modelFetch: outward,
    ...(config.testTools ? { testModels: { namedCalls: true } } : {}),
    quotas: { kind: 'caps' },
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
      notificationChannels({ now, email: sender, secrets, address: publicUrl, outward }),
    secrets,
    scripts: nodeScripts(),
    consents: createConsents(ports.consent, instance),
    interfaceAddress: config.interfaceAddress,
    ownAddress: () => publicUrl,
    // Caddy writes the address each request came from, over anything the request said.
    clientAddress: (request) => request.headers.get('x-wica-client-address') ?? undefined,
  })
  return {
    app: atPublicOrigin(wica.app, publicUrl),
    agents: wica.agents,
    forgetIdleGuests: wica.forgetIdleGuests,
    tidyFiles: wica.tidyFiles,
    moveFiles: wica.moveFiles,
    close,
  }
}

/**
 * Wica as people reach it through the reverse proxy: each request takes the public origin, so
 * the addresses Wica writes, such as its OAuth issuer, are the ones people use.
 */
function atPublicOrigin(wica: Hono, publicUrl: string): Hono {
  const origin = new URL(publicUrl).origin
  return new Hono().all('*', (c) => {
    const url = new URL(c.req.url)
    return wica.fetch(new Request(`${origin}${url.pathname}${url.search}`, c.req.raw), c.env)
  })
}
