// The Node entry of Wica: Postgres for every port, `LISTEN/NOTIFY` to wake streams across
// processes, Node's WebSocket for the streams and the machines, and the adapters the deployment's
// settings turn on: sign-in methods, SCIM, email over SMTP, notification channels, secrets and the
// official instance.

import { lookup } from 'node:dns/promises'
import * as fs from 'node:fs/promises'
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
import {
  checkObjects,
  folderObjects,
  type ObjectStore,
  s3Objects,
} from '@workers-intelligence-commons/wica/platform/files'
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
  linkedBillingSetting,
  connectorClientsSetting,
  modelWaysSetting,
  ldapSetting,
  machineSuiteSetting,
  masterKeySetting,
  pricesSetting,
  providerSignIns,
  samlSetting,
  scimSetting,
  interfaceAddressSetting,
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
import type { NodeConfig } from './config.ts'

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

/** The store of the files, once it has answered: a store that does not stops the start (ADR 0072). */
async function openObjects(place: NodeConfig['files']['place']): Promise<ObjectStore> {
  const objects =
    place.kind === 's3' ? s3Objects(place) : folderObjects({ folder: place.folder, fs })
  const checked = await checkObjects(objects)
  if (checked.ok) return objects
  const { cause } = checked.failure
  const why = cause instanceof Error ? cause.message : String(cause)
  const what =
    place.kind === 's3'
      ? `the bucket ${place.bucket} of WICA_S3_BUCKET`
      : `the folder ${place.folder} of WICA_FILES_FOLDER`
  throw new Error(`Wica cannot keep files in ${what}: ${why}`, { cause })
}

/** Wica over a Postgres database and its notifications, already migrated. */
export async function nodeWica(
  config: Omit<NodeConfig, 'databaseUrl' | 'port' | 'migrations'>,
  db: PostgresDatabase,
  notifications: PostgresNotifications,
): Promise<ComposedWica> {
  const { settings } = config
  const objects = await openObjects(config.files.place)
  const guestDailyMessages = guestDailyMessagesSetting(settings)
  const ports = postgresPorts(db, guestDailyMessages === null ? {} : { guestDailyMessages })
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
  const instance = instanceSetting(settings)
  // Only the official instance links Claude organizations, with its own OAuth app (ADR 0050).
  const linkedBilling = linkedBillingSetting(settings, {
    instance,
    readFile: (path) => fs.readFile(path, 'utf8'),
    fetch: outward,
    now,
  })
  const wica = assembleWica({
    ports,
    agentsStorage: postgresAgentsStorage(db),
    files: { objects, maxBytes: config.files.maxBytes },
    wake,
    upgradeWebSocket,
    auth: { mode: { kind: 'sign-in', methods, ...(scim ? { scim } : {}) } },
    now,
    ...(config.model ? { defaultModel: defaultModel(config.model) } : {}),
    ...(config.defaultChoice ? { instanceDefault: config.defaultChoice } : {}),
    modelFetch: outward,
    modelWays: { ...modelWaysSetting(settings), ...(linkedBilling ? { linkedBilling } : {}) },
    ...(config.testMode ? { testModels: { namedCalls: true } } : {}),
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
    connectors: { fetch: outward, clients: connectorClientsSetting(settings) },
    channels: channelsSetting(settings, now, email, outward),
    ...(embeddings ? { embeddings } : {}),
    ...(secrets ? { secrets } : {}),
    consents: createConsents(ports.consent, instance),
    interfaceAddress: interfaceAddressSetting(settings),
    ownAddress: () => config.publicUrl,
    // Caddy writes the address each request came from, over anything the request said.
    clientAddress: (request) => request.headers.get('x-wica-client-address') ?? undefined,
  })
  return {
    app: atPublicOrigin(wica.app, config.publicUrl),
    agents: wica.agents,
    forgetIdleGuests: wica.forgetIdleGuests,
    tidyFiles: wica.tidyFiles,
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
