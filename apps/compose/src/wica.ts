// Wica on Compose: Postgres for every port, `LISTEN/NOTIFY` to wake streams across processes,
// Node's WebSocket for the streams and the machines, and the adapters the deployment's settings
// turn on: sign-in methods, SCIM, email over SMTP, notification channels, secrets and the official
// instance.

import { lookup } from 'node:dns/promises'
import { upgradeWebSocket } from '@hono/node-server'
import {
  createConsents,
  type PostgresDatabase,
  type SignInMethod,
} from '@workers-intelligence-commons/wica'
import { assembleWica } from '@workers-intelligence-commons/wica/platform/assemble'
import {
  type Directory,
  ldapSignIn,
  ldaptsDirectory,
  samlSignIn,
} from '@workers-intelligence-commons/wica/platform/directory'
import { defaultModel } from '@workers-intelligence-commons/wica/platform/models'
import {
  postgresAccountsDatabase,
  postgresAgentsStorage,
  type PostgresNotifications,
  postgresPorts,
  postgresLinks,
  postgresWake,
} from '@workers-intelligence-commons/wica/platform/postgres'
import {
  createSecrets,
  rewrapDataKeysAtStart,
} from '@workers-intelligence-commons/wica/platform/secrets'
import {
  channelsSetting,
  embeddingsSetting,
  instanceSetting,
  machineSuiteSetting,
  masterKeySetting,
  pricesSetting,
  providerSignIns,
  scimSetting,
  firstAdminsSetting,
  embedOriginsSetting,
  guestDailyMessagesSetting,
  type Settings,
  smtpSetting,
} from '@workers-intelligence-commons/wica/platform/settings'
import { withEndpointLinks } from '@workers-intelligence-commons/wica/platform/links'
import { publicOnlyFetch } from '@workers-intelligence-commons/wica/platform/public-fetch'
import { accountsSignIn } from '@workers-intelligence-commons/wica/platform/sign-in'
import { smtpSender } from '@workers-intelligence-commons/wica/platform/smtp'
import { type Suite, webSuites } from '@workers-intelligence-commons/wica-machine/suites'
import { slhDsaSuite } from '@workers-intelligence-commons/wica-machine/suites/node'
import { Hono } from 'hono'
import type { Sql } from 'postgres'
import type { ComposeConfig } from './config.ts'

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
  readonly close: () => Promise<void>
}

/** The suites of machine keys this server runs: those of WebCrypto, and SLH-DSA on Node. */
const SUITES: readonly Suite[] = [...webSuites, slhDsaSuite]

/**
 * The sign-in methods through a company's directory, which need Node: LDAP when `WICA_LDAP_URL`
 * is set, SAML when `WICA_SAML_METADATA` holds the identity provider's metadata.
 */
function directorySignIns(settings: Settings, publicUrl: string): SignInMethod[] {
  const methods: SignInMethod[] = []
  const set = (name: string) => {
    const found = settings[name]
    return found === undefined || found === '' ? null : found
  }
  const ldapUrl = set('WICA_LDAP_URL')
  if (ldapUrl !== null) {
    const needed = (name: string) => {
      const found = set(name)
      if (found === null) throw new Error(`${name} must be set with WICA_LDAP_URL`)
      return found
    }
    const directory: Directory = ldaptsDirectory({
      url: ldapUrl,
      bindDn: needed('WICA_LDAP_BIND_DN'),
      bindPassword: needed('WICA_LDAP_BIND_PASSWORD'),
      baseDn: needed('WICA_LDAP_BASE_DN'),
      ...(set('WICA_LDAP_USER_ATTRIBUTE')
        ? { userAttribute: set('WICA_LDAP_USER_ATTRIBUTE')! }
        : {}),
    })
    methods.push(
      ldapSignIn({ id: 'ldap', label: set('WICA_LDAP_LABEL') ?? 'Directory', directory }),
    )
  }
  const samlMetadata = set('WICA_SAML_METADATA')
  if (samlMetadata !== null) {
    methods.push(
      samlSignIn({
        id: 'saml',
        label: set('WICA_SAML_LABEL') ?? 'Single sign-on',
        identityProviderMetadata: samlMetadata,
        wicaUrl: publicUrl,
      }),
    )
  }
  return methods
}

/** Wica over a Postgres database and its notifications, already migrated. */
export async function composeWica(
  config: Omit<ComposeConfig, 'databaseUrl' | 'port' | 'migrations'>,
  db: PostgresDatabase,
  notifications: PostgresNotifications,
): Promise<ComposedWica> {
  const { settings } = config
  const ports = postgresPorts(db, { firstAdmins: firstAdminsSetting(settings) })
  const guestDailyMessages = guestDailyMessagesSetting(settings)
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
  const smtp = smtpSetting(settings)
  // With a sender, the accounts send their links by email and email carries notifications.
  const email = smtp ? smtpSender(smtp) : null
  const methods: SignInMethod[] = [
    ...(config.accountsSecret
      ? [
          accountsSignIn({
            database: postgresAccountsDatabase(db),
            wicaUrl: config.publicUrl,
            secret: config.accountsSecret,
            ...(email ? { email } : {}),
          }),
        ]
      : []),
    ...providerSignIns(settings),
    ...directorySignIns(settings, config.publicUrl),
  ]
  const scim = scimSetting(settings)
  const masterKey = masterKeySetting(settings)
  const embeddings = embeddingsSetting(settings)
  // Wica sits on the deployment's network: the addresses people give it, of Connectors, of
  // machine endpoints, of notification servers, of the token endpoints that refresh a
  // Connector's sign-in and of model providers, may reach only public addresses.
  const outward = publicOnlyFetch({
    resolve: async (hostname) =>
      (await lookup(hostname, { all: true, verbatim: true })).map((found) => found.address),
  })
  const secrets = masterKey
    ? createSecrets({ store: ports.secrets, masterKey, now, fetch: outward })
    : null
  // A master key that changed leaves data keys under the older one until they are rewrapped.
  if (secrets) await rewrapDataKeysAtStart(secrets, (line) => console.error(line))
  const wica = assembleWica({
    ports,
    agentsStorage: postgresAgentsStorage(db),
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', methods, ...(scim ? { scim } : {}) } },
    now,
    ...(config.model ? { defaultModel: defaultModel(config.model) } : {}),
    modelFetch: outward,
    quotas: { kind: 'caps', dailyWakes: config.dailyWakes, prices: pricesSetting(settings) },
    // The agents reach the machines through the Machines MCP, whichever process holds them.
    machines: {
      links: withEndpointLinks(ports.machines, sockets, { fetch: outward }),
      routes: {
        host: sockets,
        suites: SUITES,
        suite: machineSuiteSetting(settings, SUITES),
        endpoints: { allow: (url) => url.protocol === 'https:' },
      },
    },
    connectors: { fetch: outward },
    channels: channelsSetting(settings, now, email, outward),
    ...(embeddings ? { embeddings } : {}),
    ...(secrets ? { secrets } : {}),
    consents: createConsents(ports.consent, instanceSetting(settings)),
    ...(guestDailyMessages === null ? {} : { guestDailyMessages }),
    embedOrigins: embedOriginsSetting(settings),
    // Caddy writes the address each request came from, over anything the request said.
    clientAddress: (request) => request.headers.get('x-wica-client-address') ?? undefined,
  })
  return {
    app: atPublicOrigin(wica.app, config.publicUrl),
    agents: wica.agents,
    forgetIdleGuests: wica.forgetIdleGuests,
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
