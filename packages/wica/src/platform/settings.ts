// The settings a hosted instance reads from its deployment (environment variables on Compose, vars and
// secrets on Cloudflare), turned into the adapters they turn on. A company adds its directory or
// a notification channel by setting them, without changing the code (ADR 0014, 0015, 0016).
// Every function throws on a malformed setting, naming it, so a misconfigured server does not start.

import type { Embeddings, NotificationChannel } from '../agents/port.ts'
import { openAiEmbeddings } from '../agents/adapters/openai-embeddings/embeddings.ts'
import { emailChannel } from '../agents/adapters/email/channel.ts'
import { ntfyChannel } from '../agents/adapters/ntfy/channel.ts'
import { webPushChannel } from '../agents/adapters/web-push/channel.ts'
import {
  appleSignIn,
  githubSignIn,
  googleSignIn,
  microsoftSignIn,
  oidcSignIn,
} from '../auth/adapters/oauth-client/presets.ts'
import type { SignInMethod } from '../auth/port.ts'
import { CLIENT_VENDORS, type ConnectorClients } from '../connectors/catalog.ts'
import type { GroupRole, ScimOptions } from '../auth/scim.ts'
import { ROLES, type Role } from '../orgs/port.ts'
import type { ConsentText, Instance } from '../consent/port.ts'
import type { SmtpOptions } from '../email/adapters/smtp/sender.ts'
import type {
  CloudflareEmailOptions,
  SendEmailBinding,
} from '../email/adapters/cloudflare/sender.ts'
import type { EmailSender } from '../email/port.ts'
import type { TokenPrices } from '../quotas/model.ts'
import { DEFAULT_DAILY_WAKES } from '../quotas/quotas.ts'
import { environmentMasterKey } from '../secrets/adapters/environment/master-key.ts'
import type { MasterKey } from '../secrets/port.ts'
import type { S3Options } from '../files/adapters/s3/store.ts'
import { type R2Binding, r2Objects } from '../files/adapters/r2/store.ts'
import type { FilesOptions } from './assemble.ts'
import type { Suite } from '@workers-intelligence-commons/wica-machine/suites'
import type { DefaultModelOptions } from './models.ts'
import type { ModelWays } from '../models/providers.ts'
import type { ModelChoice } from '../models/port.ts'
import { reasoningOf } from '../models/choice.ts'

export type { ModelWays }
export type { ConnectorClients }
import { type LinkedBillingApp, workloadIdentityToken } from '../models/sign-ins/linked-billing.ts'

export type Settings = Readonly<Record<string, string | undefined>>

const value = (settings: Settings, name: string): string | null => {
  const found = settings[name]
  return found === undefined || found === '' ? null : found
}

/**
 * The settings of a group, all set or all absent: the `required` ones and any of the `optional`
 * ones. A required one missing among others set stops the start.
 */
function group<R extends string, O extends string = never>(
  settings: Settings,
  required: Record<R, string>,
  optional: Record<O, string> = {} as Record<O, string>,
): (Record<R, string> & Partial<Record<O, string>>) | null {
  const pick = (names: Record<string, string>) =>
    Object.entries(names).map(([key, name]) => [key, name, value(settings, name)] as const)
  const needed = pick(required)
  const extra = pick(optional)
  if ([...needed, ...extra].every(([, , v]) => v === null)) return null
  const missing = needed.filter(([, , v]) => v === null).map(([, name]) => name)
  if (missing.length > 0) throw new Error(`${missing.join(', ')} must be set with the others`)
  return Object.fromEntries(
    [...needed, ...extra].filter(([, , v]) => v !== null).map(([key, , v]) => [key, v]),
  ) as Record<R, string> & Partial<Record<O, string>>
}

/**
 * The sign-in methods through an identity provider: Google, Microsoft, Apple, GitHub, and one
 * OpenID Connect provider such as a company's directory. Each turns on when its client is set. The
 * OpenID Connect provider gives organizations and roles when `WICA_OIDC_ORGS_CLAIM` names the
 * claim that lists them, with `WICA_OIDC_ROLES_CLAIM` for the roles (ADR 0030).
 */
export function providerSignIns(settings: Settings): SignInMethod[] {
  const methods: SignInMethod[] = []
  const google = group(settings, {
    clientId: 'WICA_GOOGLE_CLIENT_ID',
    clientSecret: 'WICA_GOOGLE_CLIENT_SECRET',
  })
  if (google) methods.push(googleSignIn(google))
  const microsoft = group(
    settings,
    {
      clientId: 'WICA_MICROSOFT_CLIENT_ID',
      clientSecret: 'WICA_MICROSOFT_CLIENT_SECRET',
    },
    { tenant: 'WICA_MICROSOFT_TENANT' },
  )
  if (microsoft) methods.push(microsoftSignIn(microsoft))
  const github = group(settings, {
    clientId: 'WICA_GITHUB_CLIENT_ID',
    clientSecret: 'WICA_GITHUB_CLIENT_SECRET',
  })
  if (github) methods.push(githubSignIn(github))
  const apple = group(settings, {
    clientId: 'WICA_APPLE_CLIENT_ID',
    teamId: 'WICA_APPLE_TEAM_ID',
    keyId: 'WICA_APPLE_KEY_ID',
    privateKey: 'WICA_APPLE_PRIVATE_KEY',
  })
  if (apple) methods.push(appleSignIn(apple))
  const oidc = group(
    settings,
    {
      issuer: 'WICA_OIDC_ISSUER',
      clientId: 'WICA_OIDC_CLIENT_ID',
    },
    {
      clientSecret: 'WICA_OIDC_CLIENT_SECRET',
      label: 'WICA_OIDC_LABEL',
      orgsClaim: 'WICA_OIDC_ORGS_CLAIM',
      rolesClaim: 'WICA_OIDC_ROLES_CLAIM',
    },
  )
  if (oidc?.rolesClaim !== undefined && oidc.orgsClaim === undefined)
    throw new Error('WICA_OIDC_ROLES_CLAIM needs WICA_OIDC_ORGS_CLAIM')
  if (oidc) methods.push(oidcSignIn({ id: 'oidc', ...oidc, label: oidc.label ?? 'Single sign-on' }))
  return methods
}

/**
 * The names of the two settings that hold the client of a vendor of Connectors (ADR 0064):
 * `WICA_CONNECTOR_<VENDOR>_CLIENT_ID` and `WICA_CONNECTOR_<VENDOR>_CLIENT_SECRET`, where the vendor
 * is `GOOGLE` for the whole Google Workspace suite, `GITHUB` or `ASANA`.
 */
export const connectorClientSettings = (vendor: string) => ({
  clientId: `WICA_CONNECTOR_${vendor.toUpperCase()}_CLIENT_ID`,
  clientSecret: `WICA_CONNECTOR_${vendor.toUpperCase()}_CLIENT_SECRET`,
})

/**
 * The clients registered with the vendors whose services accept only a registered client, each set
 * with both its identifier and its secret or not at all (ADR 0064). The Connectors' services that
 * need one show only where it is set. They are not the identity providers' clients: a person
 * signs in to Wica through those, and Wica signs in to a vendor through these, with other scopes
 * and another redirect address.
 */
export function connectorClientsSetting(settings: Settings): ConnectorClients {
  const clients: Record<string, { clientId: string; clientSecret: string }> = {}
  for (const vendor of CLIENT_VENDORS) {
    const found = group(settings, connectorClientSettings(vendor))
    if (found) clients[vendor] = found
  }
  return clients
}

/**
 * SCIM provisioning, when its token and the method whose identities it provisions are set. With
 * `WICA_SCIM_GROUPS`, JSON such as `{ "Engineering": { "organization": "acme", "role": "member" } }`,
 * each group of the directory named there gives its members that role.
 */
export function scimSetting(settings: Settings): ScimOptions | null {
  const found = group(settings, { token: 'WICA_SCIM_TOKEN', method: 'WICA_SCIM_METHOD' })
  const raw = value(settings, 'WICA_SCIM_GROUPS')
  if (found === null) {
    if (raw !== null) throw new Error('WICA_SCIM_GROUPS needs WICA_SCIM_TOKEN and WICA_SCIM_METHOD')
    return null
  }
  return raw === null ? found : { ...found, groups: groupRoles(raw) }
}

/** A company's LDAP directory, through which people sign in (ADR 0030). */
export type LdapSettings = {
  readonly url: string
  readonly bindDn: string
  readonly bindPassword: string
  readonly baseDn: string
  /** The attribute a person's username is in; the directory adapter's default when absent. */
  readonly userAttribute?: string
  /** What the sign-in page calls it. */
  readonly label: string
}

/**
 * The LDAP sign-in, on when `WICA_LDAP_URL` is set with the account Wica binds as and the base
 * of the search. A part missing among the others stops the start.
 */
export function ldapSetting(settings: Settings): LdapSettings | null {
  const found = group(
    settings,
    {
      url: 'WICA_LDAP_URL',
      bindDn: 'WICA_LDAP_BIND_DN',
      bindPassword: 'WICA_LDAP_BIND_PASSWORD',
      baseDn: 'WICA_LDAP_BASE_DN',
    },
    { userAttribute: 'WICA_LDAP_USER_ATTRIBUTE', label: 'WICA_LDAP_LABEL' },
  )
  return found === null ? null : { ...found, label: found.label ?? 'Directory' }
}

/** A company's SAML identity provider, through which people sign in (ADR 0030). */
export type SamlSettings = {
  /** The identity provider's metadata, as XML. */
  readonly metadata: string
  /** What the sign-in page calls it. */
  readonly label: string
}

/** The SAML sign-in, on when `WICA_SAML_METADATA` holds the identity provider's metadata. */
export function samlSetting(settings: Settings): SamlSettings | null {
  const found = group(settings, { metadata: 'WICA_SAML_METADATA' }, { label: 'WICA_SAML_LABEL' })
  return found === null
    ? null
    : { metadata: found.metadata, label: found.label ?? 'Single sign-on' }
}

const ORGANIZATION_ID = /^[a-z0-9][a-z0-9-]{0,62}$/

const invalid = () =>
  new Error(
    `WICA_SCIM_GROUPS must map group names to { "organization": "<id>", "role": "${ROLES.join('" | "')}" }`,
  )

function groupRoles(raw: string): Record<string, GroupRole> {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw invalid()
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw invalid()
  const roles: Record<string, GroupRole> = {}
  for (const [name, entry] of Object.entries(parsed)) {
    const { organization, role } = (entry ?? {}) as { organization?: unknown; role?: unknown }
    if (typeof organization !== 'string' || !ORGANIZATION_ID.test(organization)) throw invalid()
    if (!ROLES.includes(role as Role)) throw invalid()
    roles[name] = { organization, role: role as Role }
  }
  return roles
}

/** Messages a guest may send per day: `WICA_GUEST_DAILY_MESSAGES`, Wica's default when unset. */
export function guestDailyMessagesSetting(settings: Settings): number | null {
  const raw = value(settings, 'WICA_GUEST_DAILY_MESSAGES')
  if (raw === null) return null
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 0)
    throw new Error('WICA_GUEST_DAILY_MESSAGES must be a whole number')
  return parsed
}

/**
 * The interface's public address (ADR 0041): `WICA_INTERFACE_URL`, its origin and base path, such
 * as `https://wica.app/space`; `''` when unset, for an interface at the root of Wica's own origin.
 * When its origin is another than the server's, that origin is also the page that may call the
 * server with the person's cookie (ADR 0042).
 */
export function interfaceAddressSetting(settings: Settings): string {
  const raw = value(settings, 'WICA_INTERFACE_URL')
  if (raw === null) return ''
  let url: URL | null = null
  try {
    url = new URL(raw)
  } catch {
    url = null
  }
  if (url === null || !['http:', 'https:'].includes(url.protocol) || url.search || url.hash)
    throw new Error(
      `WICA_INTERFACE_URL is the interface's address, such as https://wica.app/space, not ${raw}`,
    )
  return `${url.origin}${url.pathname.replace(/\/+$/u, '')}`
}

const isText = (text: unknown): text is ConsentText => {
  if (typeof text !== 'object' || text === null) return false
  const t = text as Record<string, unknown>
  return ['id', 'version', 'title', 'body'].every((key) => typeof t[key] === 'string')
}

/**
 * Whether this server is the association's official instance (ADR 0015). `WICA_OFFICIAL_INSTANCE`
 * holds its texts as JSON, `{ "texts": [...], "contribution": {...} }`, each text with its `id`,
 * `version`, `title` and `body`; absent, Wica is self-hosted.
 */
export function instanceSetting(settings: Settings): Instance {
  const raw = value(settings, 'WICA_OFFICIAL_INSTANCE')
  if (raw === null) return { kind: 'self-hosted' }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error('WICA_OFFICIAL_INSTANCE must be JSON')
  }
  const { texts, contribution } = (parsed ?? {}) as { texts?: unknown; contribution?: unknown }
  if (!Array.isArray(texts) || !texts.every(isText) || !isText(contribution))
    throw new Error('WICA_OFFICIAL_INSTANCE must hold texts and a contribution text')
  return { kind: 'official', texts, contribution }
}

/**
 * The channels that carry notifications: ntfy, which needs nothing of Wica, Web Push once its
 * VAPID keys are set, and email once the platform has an email sender (ADR 0021). ntfy and Web Push
 * post to addresses people give, so they go through `outward`, which a platform on a private
 * network limits to public addresses.
 */
export function channelsSetting(
  settings: Settings,
  now: () => Date,
  email: EmailSender | null,
  outward: typeof fetch = fetch,
): NotificationChannel[] {
  const channels: NotificationChannel[] = [ntfyChannel({ fetch: outward })]
  if (email) channels.push(emailChannel({ sender: email }))
  const vapid = group(settings, {
    publicKey: 'WICA_VAPID_PUBLIC_KEY',
    privateKey: 'WICA_VAPID_PRIVATE_KEY',
    subject: 'WICA_VAPID_SUBJECT',
  })
  if (vapid) channels.push(webPushChannel({ vapid, now, fetch: outward }))
  return channels
}

/**
 * The address Wica's emails come from, such as `Wica <wica@example.org>`: `WICA_EMAIL_FROM`.
 * Every email sender needs it.
 */
export function emailFromSetting(settings: Settings): string | null {
  return value(settings, 'WICA_EMAIL_FROM')
}

/**
 * Cloudflare's email service (ADR 0021), through the Worker's `EMAIL` binding, sending from
 * `WICA_EMAIL_FROM`: the two are set together. Absent both, Wica sends no email this way.
 */
export function cloudflareEmailSetting(
  settings: Settings,
  binding: SendEmailBinding | undefined,
): CloudflareEmailOptions | null {
  const from = emailFromSetting(settings)
  if (binding === undefined && from === null) return null
  if (binding === undefined) throw new Error('WICA_EMAIL_FROM is set, but the EMAIL binding is not')
  if (from === null) throw new Error('WICA_EMAIL_FROM must be set with the EMAIL binding')
  return { binding, from }
}

const SMTP_SECURITY = ['starttls', 'tls', 'none'] as const

/**
 * The SMTP server Wica sends its emails through (ADR 0021): `WICA_SMTP_HOST`, with
 * `WICA_SMTP_PORT`, `WICA_SMTP_SECURITY` (`starttls`, the default, `tls` or `none`) and the account
 * `WICA_SMTP_USER` and `WICA_SMTP_PASSWORD` when it needs one, sending from `WICA_EMAIL_FROM`.
 * Absent, Wica sends no email through SMTP.
 */
export function smtpSetting(settings: Settings): SmtpOptions | null {
  const smtp = group(
    settings,
    { host: 'WICA_SMTP_HOST' },
    {
      port: 'WICA_SMTP_PORT',
      security: 'WICA_SMTP_SECURITY',
      user: 'WICA_SMTP_USER',
      password: 'WICA_SMTP_PASSWORD',
    },
  )
  if (smtp === null) return null
  const from = emailFromSetting(settings)
  if (from === null) throw new Error('WICA_EMAIL_FROM must be set with WICA_SMTP_HOST')
  if ((smtp.user === undefined) !== (smtp.password === undefined))
    throw new Error('WICA_SMTP_USER and WICA_SMTP_PASSWORD are set together or not at all')
  let port: number | undefined
  if (smtp.port !== undefined) {
    port = Number(smtp.port)
    if (!Number.isSafeInteger(port) || port < 1 || port > 65_535)
      throw new Error('WICA_SMTP_PORT must be a port number')
  }
  const security = smtp.security ?? 'starttls'
  if (!(SMTP_SECURITY as readonly string[]).includes(security))
    throw new Error('WICA_SMTP_SECURITY must be starttls, tls or none')
  return {
    host: smtp.host,
    from,
    security: security as (typeof SMTP_SECURITY)[number],
    ...(port === undefined ? {} : { port }),
    ...(smtp.user === undefined ? {} : { user: smtp.user }),
    ...(smtp.password === undefined ? {} : { password: smtp.password }),
  }
}

/**
 * The embeddings that let agents search their history by meaning, over an OpenAI-compatible
 * `/embeddings` endpoint: `WICA_EMBEDDINGS_URL` and `WICA_EMBEDDINGS_MODEL`, with
 * `WICA_EMBEDDINGS_API_KEY` if it needs one. Absent, agents search by words only.
 */
export function embeddingsSetting(settings: Settings): Embeddings | null {
  const found = group(
    settings,
    { baseUrl: 'WICA_EMBEDDINGS_URL', model: 'WICA_EMBEDDINGS_MODEL' },
    { apiKey: 'WICA_EMBEDDINGS_API_KEY' },
  )
  return found ? openAiEmbeddings(found) : null
}

const price = (settings: Settings, name: string, fallback: number): number => {
  const raw = value(settings, name)
  if (raw === null) return fallback
  const parsed = Number(raw)
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error(`${name} must be a number`)
  return parsed
}

/**
 * What a million tokens of each kind of the instance's own model (`WICA_MODEL`) cost, in US
 * dollars, as the usage limits count them (ADR 0028). Unset, each kind costs one dollar. The
 * providers' models cost what their descriptions say (ADR 0050), whatever these are.
 */
export function pricesSetting(settings: Settings): TokenPrices {
  return {
    input: price(settings, 'WICA_PRICE_INPUT', 1),
    output: price(settings, 'WICA_PRICE_OUTPUT', 1),
    cacheRead: price(settings, 'WICA_PRICE_CACHE_READ', 1),
    cacheWrite: price(settings, 'WICA_PRICE_CACHE_WRITE', 1),
  }
}

/**
 * The master key of the secrets, 32 bytes in base64 in `WICA_MASTER_KEY`, with the keys it
 * replaced, separated by commas, in `WICA_PREVIOUS_MASTER_KEYS`; absent, Wica keeps no secret.
 */
export function masterKeySetting(settings: Settings): MasterKey | null {
  const current = value(settings, 'WICA_MASTER_KEY')
  if (current === null) return null
  const previous = (value(settings, 'WICA_PREVIOUS_MASTER_KEYS') ?? '')
    .split(',')
    .map((key) => key.trim())
    .filter((key) => key !== '')
  return environmentMasterKey({ current, previous })
}

/** Wake-ups an agent may take per day when it has no limit of its own: `WICA_DAILY_WAKES`, 100. */
export function dailyWakesSetting(settings: Settings): number {
  const raw = value(settings, 'WICA_DAILY_WAKES')
  if (raw === null) return DEFAULT_DAILY_WAKES
  const parsed = Number(raw)
  if (!Number.isSafeInteger(parsed) || parsed < 0)
    throw new Error('WICA_DAILY_WAKES must be a whole number')
  return parsed
}

/**
 * The instance's own model (ADR 0022): `WICA_MODEL` served at `WICA_MODEL_URL`, with the key
 * `WICA_API_KEY` when set, which the instance's access reaches. Both are set or neither is; with
 * neither, `null`. What a Wicamarade uses by default is `defaultChoiceSetting` (ADR 0065).
 */
export function defaultModelSetting(settings: Settings): DefaultModelOptions | null {
  const baseUrl = value(settings, 'WICA_MODEL_URL')
  const model = value(settings, 'WICA_MODEL')
  if (baseUrl === null && model === null) return null
  if (baseUrl === null) throw new Error('WICA_MODEL_URL is not set')
  if (model === null) throw new Error('WICA_MODEL is not set')
  const apiKey = value(settings, 'WICA_API_KEY')
  return { baseUrl, model, ...(apiKey ? { apiKey } : {}) }
}

/**
 * The model the instance uses by default (ADR 0065), which whoever runs the server sets:
 * `WICA_DEFAULT_MODEL`, as the models module names it, such as `openrouter/qwen/qwen4-35b-a3b`,
 * with its thinking level in `WICA_DEFAULT_REASONING`, which leaves it to the provider when unset.
 * Unset, the instance sets none.
 */
export function defaultChoiceSetting(settings: Settings): ModelChoice | null {
  const model = value(settings, 'WICA_DEFAULT_MODEL')
  const level = value(settings, 'WICA_DEFAULT_REASONING')
  if (model === null) {
    if (level !== null) throw new Error('WICA_DEFAULT_REASONING needs WICA_DEFAULT_MODEL')
    return null
  }
  if (!/^[^/\s]+\/\S+$/.test(model))
    throw new Error('WICA_DEFAULT_MODEL must name a model as <provider>/<model>')
  const reasoning = level === null ? null : reasoningOf(level)
  if (level !== null && reasoning === null)
    throw new Error(`WICA_DEFAULT_REASONING names no thinking level: ${level}`)
  return { model, reasoning }
}

/** The suite new machine keys use: the one `WICA_MACHINE_SUITE` names among `suites`, or the first. */
export function machineSuiteSetting(settings: Settings, suites: readonly Suite[]): Suite {
  const id = value(settings, 'WICA_MACHINE_SUITE')
  const first = suites[0]
  if (first === undefined) throw new Error('Wica runs no machine suite')
  if (id === null) return first
  const found = suites.find((suite) => suite.id === id)
  if (!found) throw new Error(`WICA_MACHINE_SUITE names no suite this server runs: ${id}`)
  return found
}

/** A setting that turns something on: `true` or `1`, `false` or `0`; off when unset. */
function switchSetting(settings: Settings, name: string): boolean {
  const raw = value(settings, name)
  if (raw === null) return false
  if (raw === 'true' || raw === '1') return true
  if (raw === 'false' || raw === '0') return false
  throw new Error(`${name} must be true or false`)
}

/**
 * The ways to the providers that a provider opens only to a kind of application, which the
 * operator turns on by declaring that this deployment is one (ADR 0050). All are off unless set:
 * `WICA_OFFER_CHATGPT_PLAN` for a person's ChatGPT plan, which OpenAI opens to open-source
 * applications that run where their user is, as Wica does on the person's own computer, and
 * `WICA_OFFER_OPENCODE_GO` for OpenCode Go, which its terms open to coding agents that a person
 * runs for their own use, not for others, as a Wica the person runs for themselves is.
 */
export function modelWaysSetting(settings: Settings): ModelWays {
  return {
    ...(switchSetting(settings, 'WICA_OFFER_CHATGPT_PLAN') ? { chatgptPlan: true } : {}),
    ...(switchSetting(settings, 'WICA_OFFER_OPENCODE_GO') ? { opencodeGo: true } : {}),
  }
}

/**
 * The official instance's OAuth app for Anthropic's linked billing (ADR 0050, 0015), set together:
 * `WICA_ANTHROPIC_CLIENT_ID`, the app's client ID; `WICA_ANTHROPIC_CLIENT_ASSERTION_FILE`, the file
 * where the identity provider keeps the app's client assertion; and the operator service
 * account's workload identity federation, `WICA_ANTHROPIC_IDENTITY_TOKEN_FILE`,
 * `WICA_ANTHROPIC_FEDERATION_RULE_ID`, `WICA_ANTHROPIC_ORGANIZATION_ID`,
 * `WICA_ANTHROPIC_SERVICE_ACCOUNT_ID`, and `WICA_ANTHROPIC_WORKSPACE_ID` when the rule covers
 * several workspaces. The files are read at each use, since the identity provider rotates them.
 * Only the official instance may set them; unset, Anthropic takes only API keys.
 */
export function linkedBillingSetting(
  settings: Settings,
  options: {
    readonly instance: Instance
    readonly readFile: (path: string) => Promise<string>
    readonly fetch: typeof fetch
    readonly now: () => Date
  },
): LinkedBillingApp | null {
  const found = group(
    settings,
    {
      clientId: 'WICA_ANTHROPIC_CLIENT_ID',
      assertionFile: 'WICA_ANTHROPIC_CLIENT_ASSERTION_FILE',
      identityFile: 'WICA_ANTHROPIC_IDENTITY_TOKEN_FILE',
      federationRuleId: 'WICA_ANTHROPIC_FEDERATION_RULE_ID',
      organizationId: 'WICA_ANTHROPIC_ORGANIZATION_ID',
      serviceAccountId: 'WICA_ANTHROPIC_SERVICE_ACCOUNT_ID',
    },
    { workspaceId: 'WICA_ANTHROPIC_WORKSPACE_ID' },
  )
  if (found === null) return null
  if (options.instance.kind !== 'official')
    throw new Error(
      "WICA_ANTHROPIC_CLIENT_ID is the official instance's: linked billing is offered there only (ADR 0050)",
    )
  const read = (path: string) => async () => (await options.readFile(path)).trim()
  return {
    clientId: found.clientId,
    clientAssertion: read(found.assertionFile),
    operatorToken: workloadIdentityToken(
      {
        identityToken: read(found.identityFile),
        federationRuleId: found.federationRuleId,
        organizationId: found.organizationId,
        serviceAccountId: found.serviceAccountId,
        ...(found.workspaceId === undefined ? {} : { workspaceId: found.workspaceId }),
      },
      { fetch: options.fetch, now: options.now },
    ),
  }
}

const DEFAULT_FILE_MAX_MB = 100
/** Above it, one request to an S3 service could not carry a file, nor a ZIP file hold it simply. */
const LARGEST_FILE_MB = 4000

/** The largest file kept, in bytes, from `WICA_FILE_MAX_MB`: 100 MB when absent. */
export function fileMaxSetting(settings: Settings): number {
  const found = value(settings, 'WICA_FILE_MAX_MB')
  if (found === null) return DEFAULT_FILE_MAX_MB * 1_000_000
  const megabytes = Number(found)
  if (!Number.isSafeInteger(megabytes) || megabytes < 1 || megabytes > LARGEST_FILE_MB)
    throw new Error(`WICA_FILE_MAX_MB must be a whole number from 1 to ${LARGEST_FILE_MB}`)
  return megabytes * 1_000_000
}

/** Where a server on Node keeps its files. */
export type FilesPlace =
  | { readonly kind: 'folder'; readonly folder: string }
  | ({ readonly kind: 's3' } & S3Options)

/**
 * Where the files are kept (ADR 0072): the folder `WICA_FILES_FOLDER`, or the bucket `WICA_S3_BUCKET`
 * of the service at `WICA_S3_ENDPOINT`, with `WICA_S3_REGION`, `WICA_S3_ACCESS_KEY_ID` and
 * `WICA_S3_SECRET_ACCESS_KEY`. Wica does not start without one of the two.
 */
export function filesSetting(settings: Settings): FilesPlace {
  const folder = value(settings, 'WICA_FILES_FOLDER')
  const s3 = group(settings, {
    endpoint: 'WICA_S3_ENDPOINT',
    bucket: 'WICA_S3_BUCKET',
    region: 'WICA_S3_REGION',
    accessKeyId: 'WICA_S3_ACCESS_KEY_ID',
    secretAccessKey: 'WICA_S3_SECRET_ACCESS_KEY',
  })
  if (folder !== null && s3 !== null)
    throw new Error('Set WICA_FILES_FOLDER or the WICA_S3_ settings, not both')
  if (folder !== null) {
    if (!/^(?:\/|[A-Za-z]:[\\/])/u.test(folder))
      throw new Error('WICA_FILES_FOLDER must be the full path of a folder')
    return { kind: 'folder', folder }
  }
  if (s3 === null)
    throw new Error(
      'Wica has no place to keep files: set WICA_FILES_FOLDER to a folder that lasts, or ' +
        'WICA_S3_ENDPOINT, WICA_S3_BUCKET, WICA_S3_REGION, WICA_S3_ACCESS_KEY_ID and ' +
        'WICA_S3_SECRET_ACCESS_KEY to a bucket',
    )
  const address = s3.endpoint.replace('{bucket}', 'bucket')
  if (!URL.canParse(address) || !/^https?:$/u.test(new URL(address).protocol))
    throw new Error('WICA_S3_ENDPOINT must be an http or https address')
  if (/[?#]/u.test(address)) throw new Error('WICA_S3_ENDPOINT must have no query')
  return { kind: 's3', ...s3 }
}

/** Where a Worker keeps its files (ADR 0072): the R2 bucket of its `FILES` binding. */
export function cloudflareFilesSetting(
  settings: Settings,
  binding: R2Binding | undefined,
): FilesOptions {
  if (binding === undefined)
    throw new Error(
      'Wica has no place to keep files: make an R2 bucket and bind it as FILES in r2_buckets of ' +
        'packaging/cloudflare/wrangler.jsonc',
    )
  return { objects: r2Objects(binding), maxBytes: fileMaxSetting(settings) }
}
