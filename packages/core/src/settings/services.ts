// The settings of the instance as services (ADR 0056, 0080), for its administrators only. What sends
// something of the people to another service, such as an email server or a place for files, and what
// declares that a provider's terms are met, needs the person each time, whatever the rules allow. A setting is tried before it is kept, so what does not
// work changes nothing. A saved secret is never given back, and serves only the address it was
// saved for: another address asks for it again.

import { languageAsked, reasonIn } from '../texts/port.ts'
import type {
  FilesPlaceView,
  ProxyTrialView,
  InstanceSettingsView,
  ScimTokenView,
  SettingCheckView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Authorization, rightsOf } from '../authz/port.ts'
import { leftBehind, movingTo } from './places.ts'
import { type GroupRole, newScimToken, type SignIn, SUBJECT_CLAIM } from '../auth/port.ts'
import { isOrganizationId, type OrgStore, ROLES } from '../orgs/port.ts'
import {
  flag,
  idOf,
  type Input,
  isRecord,
  NOTHING,
  number,
  object,
  oneOf,
  quoted,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  WithSecret,
} from '../services/port.ts'
import {
  EMAIL_SECURITY,
  type EmailSecurity,
  type EmailSetting,
  HERE,
  type ModelSetting,
  type Prices,
  type ProxySetting,
  PROVIDER_WAYS,
  type ProviderWay,
  type S3Setting,
  serversApart,
  type SearchSetting,
  type SettingAdministration,
  type SettingFailure,
  type SettingName,
  type Settings,
  type Trial,
  stopped,
} from './port.ts'

export type SettingServicesOptions = {
  readonly authorization: Authorization
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly administration: SettingAdministration
  /** How people come in, which the variables of the server choose; `null` on a Wica of one person. */
  readonly signIn: Pick<SignIn, 'way' | 'sso' | 'trouble'> | null
  readonly now: () => Date
  readonly newId: () => string
}

const TEXT_MAX = 500
/**
 * The claims of OpenID Connect that name nobody for good, since people edit them, share them or have
 * them change: with one of these, someone could come in as someone else of the directory.
 */
const EDITABLE_CLAIMS = new Set(
  (
    'name given_name family_name middle_name nickname preferred_username unique_name upn profile ' +
    'picture website email email_verified gender birthdate zoneinfo locale phone_number ' +
    'phone_number_verified address updated_at iss aud exp iat nbf nonce auth_time acr amr azp tid ' +
    'groups roles'
  ).split(' '),
)
/** More proxies one behind the other than anyone has. */
const PROXIES_MAX = 10
const PORTS = { starttls: 587, tls: 465, none: 25 } as const
/** Above it, one request to an S3 service could not carry a file, nor a ZIP file hold it simply. */
const LARGEST_FILE_MB = 4000
/** A thousand terabytes, far more than anyone keeps. */
const PERSON_FILES_MB = 1_000_000_000
/** A dollar for each kind of token, until an administrator says what the model costs. */

const wrong = (reason: string) => new Refusal('InvalidRequest', reason)

/** What is wrong with a setting, in the language the page that asks shows (ADR 0098). */
const problemIn = ({ request }: ServiceCall, problem: string | null): string | null =>
  problem === null
    ? null
    : reasonIn(languageAsked(request?.headers.get('accept-language')), problem)

const textIn = (input: Input, name: string): string => {
  const value = input[name]
  return typeof value === 'string' ? value.trim() : ''
}

/** The text of a field that must be there, or why it is refused. */
function needed(input: Input, name: string, said: string): string | Refusal {
  const value = textIn(input, name)
  if (value === '') return wrong(`Give ${said}.`)
  return value.length > TEXT_MAX
    ? wrong(`${said[0]?.toUpperCase()}${said.slice(1)} is too long.`)
    : value
}

/** The base address of a service, without its last slash, or why it is refused. */
function addressIn(input: Input, name: string, example: string): string | Refusal {
  const value = textIn(input, name)
  const url = URL.canParse(value.replace('{bucket}', 'bucket'))
    ? new URL(value.replace('{bucket}', 'bucket'))
    : null
  if (url === null || !/^https?:$/u.test(url.protocol) || url.search !== '' || url.hash !== '')
    return wrong(`The address starts with http:// or https://, such as ${example}.`)
  if (url.username !== '' || url.password !== '')
    return wrong('The address holds a name or a password. Put them in their own fields.')
  return value.replace(/\/+$/u, '')
}

const wholeIn = (value: unknown, least: number, most: number): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= least && value <= most
    ? value
    : null

function pricesIn(value: unknown, before: Prices | undefined): Prices | undefined | Refusal {
  if (value === undefined) return before
  if (value === null) return undefined
  const prices = isRecord(value) ? value : {}
  const each = (name: keyof Prices) => prices[name]
  const kinds = [each('input'), each('output'), each('cacheRead'), each('cacheWrite')]
  if (!kinds.every((it) => typeof it === 'number' && Number.isFinite(it) && it >= 0))
    return wrong('Each price is a number of dollars, 0 or more.')
  return prices as Prices
}

/** Whether `text` is an address of the network, or a range of them such as `203.0.113.0/24`. */
function isRange(given: string): boolean {
  const [address = '', bits, ...rest] = given.split('/')
  const six = address.includes(':')
  const url = `http://${six ? `[${address}]` : address}`
  if (rest.length > 0 || !URL.canParse(url) || (!six && new URL(url).hostname !== address))
    return false
  if (!six && !/^[\d.]+$/u.test(address)) return false
  return bits === undefined || (/^\d{1,3}$/u.test(bits) && Number(bits) <= (six ? 128 : 32))
}

function proxyIn(input: Input): ProxySetting | Refusal {
  const header = textIn(input, 'header').toLowerCase()
  if (!/^[a-z0-9][a-z0-9-]{0,99}$/u.test(header))
    return wrong('Give the name of the header, such as X-Forwarded-For.')
  if (header.startsWith('x-wica-'))
    return wrong('Wica writes this header itself. Give another one.')
  const count = input['count'] === undefined ? 1 : wholeIn(input['count'], 1, PROXIES_MAX)
  if (count === null) return wrong(`The number of proxies goes from 1 to ${PROXIES_MAX}.`)
  const from = textIn(input, 'from')
    .split(/[\s,]+/u)
    .filter(Boolean)
  const none = from.find((it) => !isRange(it))
  if (from.some((it) => Number(it.split('/')[1] ?? 1) === 0))
    return wrong(
      'A range that ends in /0 is every address, so anyone could write who they are. Give the addresses of the proxy alone.',
    )
  if (none !== undefined || from.length > 100)
    return wrong(
      none === undefined
        ? 'Give at most 100 addresses.'
        : `“${none.slice(0, 60)}” is no address, such as 203.0.113.4 or 203.0.113.0/24.`,
    )
  return { header, count, from }
}

const done = (failure: SettingFailure): Refusal => {
  switch (failure._tag) {
    case 'SettingChanged':
      return new Refusal(
        'Changed',
        'Someone else changed this at the same moment. Look at it, then save again.',
      )
    case 'NoSecrets':
      return new Refusal('NotOffered', 'This Wica has no key to keep a secret with.')
    default:
      return new Refusal('StorageUnavailable')
  }
}

/** Why the header of `proxy` tells nothing of the request of the administrator who sets it. */
const unread = ({ header, count }: ProxySetting, address: string | null) =>
  new Refusal(
    'NotWorking',
    address !== null
      ? `You reached this Wica from ${address}, which is on the internet and is not an address you gave for the proxy. If it is the proxy's, add it. If it is yours, you came without the proxy: open this Wica as everyone does.`
      : count === 1
        ? `Your own request had no address in the header ${header}. Look at the name of the header in the settings of the proxy, and open this Wica through it.`
        : `Your own request had fewer than ${count} addresses in the header ${header}. Try a smaller number of proxies.`,
  )

const notWorking = (trial: Trial): Refusal | null =>
  trial.ok ? null : new Refusal('NotWorking', trial.failure.reason)

const placeView = (settings: Settings, place: string): FilesPlaceView => {
  const service = settings.files.services[place]
  if (service === undefined) return { kind: 'here' }
  const { endpoint, bucket, region, accessKeyId, secretAccessKey } = service
  return { kind: 's3', endpoint, bucket, region, accessKeyId, key: secretAccessKey !== '' }
}

const keyField = (saved: boolean, label: string) => ({
  name: 'key',
  label: saved ? `${label} (leave it empty to keep the saved one)` : `${label}, if it needs one`,
  optional: true as const,
})

/** The role each group of the directory gives, as the administrator wrote it. */
function groupsIn(input: Input): Readonly<Record<string, GroupRole>> | Refusal {
  const given = Array.isArray(input.groups) ? (input.groups as unknown[]) : null
  if (given === null || given.length > 200) return new Refusal('InvalidRequest')
  const groups: Record<string, GroupRole> = {}
  for (const it of given) {
    if (!isRecord(it)) return new Refusal('InvalidRequest')
    const group = textIn(it, 'group')
    const organization = textIn(it, 'organization')
    const role = ROLES.find((known) => known === it.role)
    if (group === '' || group.length > TEXT_MAX) return wrong('Give the name of each group.')
    if (group in groups) return wrong(`The group ${group} is there twice.`)
    if (!isOrganizationId(organization))
      return wrong(
        'An organization has an id of lowercase letters, digits and dashes, such as sales.',
      )
    if (role === undefined) return wrong(`A role is one of ${ROLES.join(', ')}.`)
    groups[group] = { organization, role }
  }
  return groups
}

export function settingServices(options: SettingServicesOptions): readonly Service[] {
  const { administration, now, newId } = options
  const { settings, tries } = administration
  const { signIn } = options
  const offers = { ...administration.offers, scim: signIn?.way === 'sso' }
  const { deny } = rightsOf(options.authorization, options.orgs)
  const right = ({ principal }: ServiceCall) =>
    deny(principal, 'instance.administer', { kind: 'instance' })

  const countOf = async (place: string) => {
    const counted = place === HERE ? null : await administration.files.counted(place)
    return counted?.ok ? counted.value : { alone: 0, lost: 0 }
  }

  /** Who sent this very request, as Wica sees it now or would with `proxy`. */
  const seenBy = async ({ request }: ServiceCall, proxy?: ProxySetting) =>
    request === undefined || administration.visitors === null
      ? { address: null, through: null }
      : administration.visitors(request, proxy)

  const throughProxy = object(
    {
      header: text(
        'The header in which the proxy writes the address of the visitor, such as X-Forwarded-For.',
      ),
      count: number('How many proxies write in that header, one behind the other; 1 when absent.'),
      from: text(
        'The addresses or ranges the proxy comes from, separated by commas, when it is on the internet and not on the network of this Wica.',
      ),
    },
    ['header'],
  )

  async function view(call: ServiceCall): Promise<InstanceSettingsView | Refusal> {
    const current = settings.current()
    const { model, email, search, files, providers, clients } = current
    const [left] = files.former
    const held = files.next === null ? null : await administration.files.held(files.next)
    if (held !== null && !held.ok) return new Refusal('StorageUnavailable')
    const alone = left === undefined ? null : await administration.files.left(left)
    if (alone !== null && !alone.ok) return new Refusal('StorageUnavailable')
    const { alone: only } = await countOf(files.use)
    const behind = await Promise.all(
      files.left.map(async ({ place, mark: _mark, ...service }) => ({
        place: { kind: 's3', ...service, key: false } as const,
        files: (await countOf(place)).lost,
      })),
    )
    return {
      offers,
      model:
        model && offers.several
          ? {
              baseUrl: model.baseUrl,
              model: model.model,
              prices: model.prices ?? null,
              key: Boolean(model.apiKey),
            }
          : null,
      providers: administration.providers.map((provider) => ({
        ...provider,
        offered: !providers.off.includes(provider.id),
      })),
      ways: PROVIDER_WAYS.map((id) => ({
        id,
        ...administration.ways[id],
        on: providers.ways.includes(id),
      })),
      linkedBilling: current.linkedBilling,
      clients: administration.vendors.map(({ id, name, opens }) => ({
        vendor: id,
        name,
        opens,
        clientId: clients[id]?.clientId ?? null,
        secret: Boolean(clients[id]?.clientSecret),
      })),
      clientReturnAddress:
        // A program is given the path alone, as everywhere.
        `${call.address === undefined ? '' : new URL(call.address).origin}/api/connectors/callback`,
      email: email && {
        from: email.from,
        smtp: email.smtp
          ? {
              host: email.smtp.host,
              port: email.smtp.port,
              security: email.smtp.security,
              user: email.smtp.user ?? null,
              password: Boolean(email.smtp.password),
            }
          : null,
      },
      search: search && {
        baseUrl: search.baseUrl,
        model: search.model,
        price: search.price ?? null,
        key: Boolean(search.apiKey),
      },
      limits: { ...current.limits, personFilesMb: current.limits.personFilesMb ?? null },
      visitors:
        administration.visitors === null ? null : { proxy: current.proxy, ...(await seenBy(call)) },
      signIn: signIn && { way: signIn.way, sso: signIn.sso ?? null },
      scim:
        current.scim === null || !offers.scim
          ? null
          : {
              claim: current.scim.claim ?? SUBJECT_CLAIM,
              groups: Object.entries(current.scim.groups).map(
                ([group, { organization, role }]) => ({
                  group,
                  organization,
                  role,
                }),
              ),
            },
      files: {
        use: placeView(current, files.use),
        next:
          files.next === null || held === null
            ? null
            : { place: placeView(current, files.next), ...held.value },
        leaving:
          left === undefined || alone === null
            ? null
            : { place: placeView(current, left), ...alone.value },
        problem: problemIn(call, files.problem),
        missing: files.missing,
        without: files.without,
        gaveUp: files.gaveUp,
        only,
        left: behind,
      },
    }
  }

  /** Changes a setting, then answers all of them. */
  async function changed<N extends SettingName>(
    call: ServiceCall,
    name: N,
    change: (now: Settings[N]) => Settings[N] | undefined,
  ): Promise<InstanceSettingsView | Refusal> {
    const kept = await settings.change(name, change)
    return kept.ok ? view(call) : done(kept.failure)
  }

  /** A service of this module: for administrators, and refused where this Wica has no use of it. */
  const service = (
    given: Pick<Service, 'name' | 'description' | 'run'> &
      Partial<Pick<Service, 'kind' | 'personal' | 'input' | 'secrets' | 'makesSecret' | 'says'>> & {
        readonly offered?: boolean
      },
  ): Service => {
    const { offered = true, run, description, ...rest } = given
    return {
      kind: 'change',
      personal: true,
      input: NOTHING,
      ...rest,
      administers: true,
      right,
      description: `For an administrator of this Wica: ${description}`,
      async run(call, input) {
        if (!offered) return new Refusal('NotOffered', 'This Wica has no such setting.')
        // What was just saved through another server is what the administrator sees and changes.
        const read = await settings.reload()
        return read.ok ? run(call, input) : new Refusal('StorageUnavailable')
      },
    }
  }

  /**
   * The files now go to `target`, `null` for where Wica runs, once it was tried. A bucket Wica
   * already uses only takes its new address and key, however its address is written.
   */
  async function toPlace(call: ServiceCall, target: S3Setting | null) {
    const proof = await administration.files.prove(target)
    if (!proof.ok) return new Refusal('NotWorking', proof.failure.reason)
    const { same, witness, returned } = proof.value
    if (same === HERE || (same !== null && target === null))
      return wrong('Wica already keeps the files in this place, so nothing changed.')
    let busy = false
    const kept = await settings.change('files', (setting) => {
      const next =
        same === null || target === null
          ? movingTo(
              setting,
              target === null ? HERE : (returned ?? newId()),
              now(),
              witness,
              target ?? undefined,
            )
          : same === setting.use || same === setting.next
            ? { ...setting, services: { ...setting.services, [same]: target } }
            : undefined
      busy = next === undefined
      return next
    })
    if (!kept.ok || busy) await administration.files.withdraw(target, proof.value)
    if (!kept.ok) return done(kept.failure)
    if (busy) return new Refusal('Changed', BUSY)
    // The files of a service that was left are found again at once.
    if (returned !== null) await administration.files.follow()
    administration.files.move()
    return view(call)
  }

  /** Whether a server does not see the files, this one first, and what to do about it. */
  async function apart(call: ServiceCall): Promise<SettingCheckView> {
    await administration.files.look()
    const { files } = settings.current()
    const [first, ...others] = serversApart(files, now())
    if (first === undefined) return { problem: null, server: null }
    const bucket = files.services[files.use]?.bucket
    const said =
      first.problem !== null
        ? `The server ${first.server} does not reach the files. ${first.problem}`
        : bucket === undefined
          ? `The server ${first.server} does not see the files, which are kept in a folder. Give it the folder that holds them, at the same path as on the other servers, then start it again. Or use an S3 service, which every server reaches.`
          : `The server ${first.server} does not see the files in the bucket ${bucket}. Check that the address of the service leads this server to the same bucket as the others.`
    const names = others.map(({ server }) => server).join(', ')
    return {
      problem: problemIn(call, names === '' ? said : `${said} The same goes for ${names}.`),
      server: first.server,
    }
  }

  return [
    service({
      name: 'read_instance_settings',
      kind: 'read',
      description:
        'read the settings of this Wica: its own model, the providers it offers, the clients of its Connectors, email, search by meaning, limits and where files are kept. Read them before you change one.',
      run: (call) => view(call),
    }),
    service({
      name: 'set_instance_model',
      offered: offers.several,
      description:
        'set the model this Wica gives everyone, served over the Open Responses API. Wica reaches its server first and keeps nothing when it does not answer.',
      input: object(
        {
          baseUrl: text('The base address of the API, such as https://models.example.org/v1.'),
          model: text('The name of the model at that address.'),
          prices: {
            type: ['object', 'null'],
            description:
              'What a million tokens cost, in US dollars: 0 for a model that costs nothing. Left out or null, nobody knows what the model costs: its calls count for no amount, and whoever has a spending limit cannot use it.',
            properties: {
              input: number('Tokens sent.'),
              output: number('Tokens written.'),
              cacheRead: number('Tokens read again from the cache.'),
              cacheWrite: number('Tokens written to the cache.'),
            },
            required: ['input', 'output', 'cacheRead', 'cacheWrite'],
            additionalProperties: false,
          },
          key: text('The API key.'),
        },
        ['baseUrl', 'model'],
      ),
      secrets: async (_call, input) => [
        keyField(
          settings.current().model?.baseUrl === textIn(input, 'baseUrl').replace(/\/+$/u, '') &&
            Boolean(settings.current().model?.apiKey),
          'API key',
        ),
      ],
      async run(call, input) {
        const baseUrl = addressIn(input, 'baseUrl', 'https://models.example.org/v1')
        if (baseUrl instanceof Refusal) return baseUrl
        const model = needed(input, 'model', 'the name of the model')
        if (model instanceof Refusal) return model
        const before = settings.current().model
        // Another model costs something else.
        const same = before?.baseUrl === baseUrl && before.model === model
        const prices = pricesIn(input.prices, same ? before.prices : undefined)
        if (prices instanceof Refusal) return prices
        const apiKey =
          call.secrets?.key || (before?.baseUrl === baseUrl ? before.apiKey : undefined)
        const next: ModelSetting = {
          baseUrl,
          model,
          ...(prices ? { prices } : {}),
          ...(apiKey ? { apiKey } : {}),
        }
        return notWorking(await tries.model(next)) ?? (await changed(call, 'model', () => next))
      },
    }),
    service({
      name: 'remove_instance_model',
      kind: 'change',
      personal: true,
      offered: offers.several,
      description:
        'stop giving everyone the model of this Wica. The Wicamarades that used it take another one their person or this Wica reaches.',
      run: (call) => changed(call, 'model', () => null),
    }),
    service({
      name: 'offer_provider',
      kind: 'change',
      description:
        'offer a provider of models on this Wica, or stop. Nobody connects or uses a provider that is not offered; what people connected is kept for when it is offered again.',
      input: object(
        {
          provider: text('The provider, from read_instance_settings.'),
          offered: flag('Whether this Wica offers it.'),
        },
        ['provider', 'offered'],
      ),
      async run(call, input) {
        const id = idOf(input.provider)
        if (!administration.providers.some((provider) => provider.id === id))
          return new Refusal('UnknownProvider')
        if (typeof input.offered !== 'boolean') return new Refusal('InvalidRequest')
        return changed(call, 'providers', (setting) => ({
          ...setting,
          off: [...setting.off.filter((it) => it !== id), ...(input.offered ? [] : [id])],
        }))
      },
    }),
    service({
      name: 'set_provider_way',
      description:
        'turn on or off a way to a provider that its terms open only to some Wicas. Tell the person its condition, from read_instance_settings, before you turn it on: they declare that this Wica meets it.',
      input: object({ way: oneOf(PROVIDER_WAYS, 'The way.'), on: flag('Whether it is on.') }, [
        'way',
        'on',
      ]),
      async run(call, input) {
        const way = PROVIDER_WAYS.find((it) => it === input.way)
        if (way === undefined || typeof input.on !== 'boolean') return new Refusal('InvalidRequest')
        return changed(call, 'providers', (setting) => ({
          ...setting,
          ways: [
            ...setting.ways.filter((it: ProviderWay) => it !== way),
            ...(input.on ? [way] : []),
          ],
        }))
      },
    }),
    service({
      name: 'set_linked_billing',
      offered: offers.linkedBilling,
      description:
        "set the registration through which people link their Claude organization, which Anthropic then bills. It is the official instance's alone.",
      input: object(
        {
          clientId: text('The client ID of the OAuth app.'),
          federationRuleId: text('The workload identity federation rule.'),
          organizationId: text("The operator's organization at Anthropic."),
          serviceAccountId: text("The operator's service account."),
          workspaceId: text('The workspace, when the rule covers several.'),
        },
        ['clientId', 'federationRuleId', 'organizationId', 'serviceAccountId'],
      ),
      async run(call, input) {
        const clientId = needed(input, 'clientId', 'the client ID')
        const federationRuleId = needed(input, 'federationRuleId', 'the federation rule')
        const organizationId = needed(input, 'organizationId', 'the organization')
        const serviceAccountId = needed(input, 'serviceAccountId', 'the service account')
        if (clientId instanceof Refusal) return clientId
        if (federationRuleId instanceof Refusal) return federationRuleId
        if (organizationId instanceof Refusal) return organizationId
        if (serviceAccountId instanceof Refusal) return serviceAccountId
        const workspaceId = textIn(input, 'workspaceId')
        return changed(call, 'linkedBilling', () => ({
          clientId,
          federationRuleId,
          organizationId,
          serviceAccountId,
          ...(workspaceId === '' ? {} : { workspaceId }),
        }))
      },
    }),
    service({
      name: 'remove_linked_billing',
      kind: 'change',
      personal: true,
      offered: offers.linkedBilling,
      description: 'stop offering people to link their Claude organization.',
      run: (call) => changed(call, 'linkedBilling', () => null),
    }),
    service({
      name: 'set_connector_client',
      description:
        'set the client that a vendor issued for this Wica, which its Connectors need to sign people in. The administrator first registers this Wica with the vendor.',
      input: object(
        {
          vendor: text('The vendor, from read_instance_settings, such as google.'),
          clientId: text('The client ID the vendor gave.'),
          clientSecret: text('The client secret.'),
        },
        ['vendor', 'clientId'],
      ),
      secrets: async (_call, input) => {
        const saved = settings.current().clients[idOf(input.vendor)]
        return [
          saved?.clientSecret && saved.clientId === textIn(input, 'clientId')
            ? {
                name: 'clientSecret',
                label: 'Client secret (leave it empty to keep the saved one)',
                optional: true,
              }
            : { name: 'clientSecret', label: 'Client secret' },
        ]
      },
      async run(call, input) {
        const vendor = idOf(input.vendor)
        if (!administration.vendors.some(({ id }) => id === vendor))
          return wrong('No Connector needs a client of this vendor.')
        const clientId = needed(input, 'clientId', 'the client ID')
        if (clientId instanceof Refusal) return clientId
        const saved = settings.current().clients[vendor]
        const clientSecret =
          call.secrets?.clientSecret || (saved?.clientId === clientId ? saved.clientSecret : '')
        if (!clientSecret) return wrong('Give the client secret.')
        return changed(call, 'clients', (clients) => ({
          ...clients,
          [vendor]: { clientId, clientSecret },
        }))
      },
    }),
    service({
      name: 'remove_connector_client',
      kind: 'change',
      personal: true,
      description:
        'remove the client of a vendor. The accounts people connected through it stop working.',
      input: object({ vendor: text('The vendor, from read_instance_settings.') }, ['vendor']),
      run: (call, input) =>
        changed(call, 'clients', (clients) => {
          const { [idOf(input.vendor)]: removed, ...rest } = clients
          return removed === undefined ? undefined : rest
        }),
    }),
    service({
      name: 'set_email',
      offered: offers.email !== null,
      description:
        'set how this Wica sends its emails: sign-in links, address confirmations and notifications. Wica signs in to the server first, sends nothing, and keeps nothing when that fails. Offer send_trial_email after it.',
      input: object(
        {
          from: text('The address the emails come from, such as Wica <wica@example.org>.'),
          host: text('The SMTP server, such as smtp.example.org.'),
          port: number('Its port; the usual one of the security chosen when left out.'),
          security: oneOf(
            EMAIL_SECURITY,
            'starttls (the usual one), tls, often with port 465, or none, only for a server on the same private network.',
          ),
          user: text('The account on that server; none when left out.'),
          password: text('The password of that account.'),
        },
        ['from'],
      ),
      secrets: async (_call, input) => {
        if (textIn(input, 'user') === '') return []
        const kept = keptPassword(settings.current().email, input)
        return [
          kept === undefined
            ? { name: 'password', label: 'Password of the email account' }
            : {
                name: 'password',
                label: 'Password of the email account (leave it empty to keep the saved one)',
                optional: true,
              },
        ]
      },
      async run(call, input) {
        const from = needed(input, 'from', 'the address emails come from')
        if (from instanceof Refusal) return from
        if (!/^(?:[^<>\r\n]*<[^\s@<>]+@[^\s@<>]+>|[^\s@<>]+@[^\s@<>]+)$/u.test(from))
          return wrong('The sender is an address such as Wica <wica@example.org>.')
        let next: EmailSetting = { from }
        if (offers.email === 'smtp') {
          const host = needed(input, 'host', 'the email server')
          if (host instanceof Refusal) return host
          if (!/^[\w.:-]+$/u.test(host))
            return wrong(
              'The server is a name such as smtp.example.org, with no http:// before it.',
            )
          const security = (input.security ?? 'starttls') as EmailSecurity
          if (!EMAIL_SECURITY.includes(security)) return new Refusal('InvalidRequest')
          const port = wholeIn(input.port ?? PORTS[security], 1, 65_535)
          if (port === null) return wrong('A port is a whole number from 1 to 65535.')
          const user = textIn(input, 'user')
          const password = call.secrets?.password || keptPassword(settings.current().email, input)
          if (user !== '' && !password) return wrong('Give the password of the email account.')
          next = {
            from,
            smtp: { host, port, security, ...(user && password ? { user, password } : {}) },
          }
        }
        return notWorking(await tries.email(next)) ?? (await changed(call, 'email', () => next))
      },
    }),
    service({
      name: 'remove_email',
      kind: 'change',
      personal: true,
      offered: offers.email !== null,
      description:
        'stop sending emails. People then come in with a passkey or a password, and an administrator makes a link for whoever lost both.',
      run: (call) => changed(call, 'email', () => null),
    }),
    service({
      name: 'send_trial_email',
      kind: 'change',
      offered: offers.email !== null,
      description: 'send one email to an address, to see that it arrives.',
      input: object({ to: text('The address that receives it.') }, ['to']),
      async run({ request }, input) {
        const to = needed(input, 'to', 'the address that receives the email')
        if (to instanceof Refusal) return to
        if (settings.current().email === null)
          return new Refusal('NotOffered', 'Set how this Wica sends emails first.')
        return notWorking(
          await administration.sendTrial(
            to,
            languageAsked(request?.headers.get('accept-language')),
          ),
        )
      },
    }),
    service({
      name: 'set_history_search',
      description:
        'set the service that lets Wicamarades find what was said by its meaning and not only by its words. It receives what Wicamarades and people wrote. Wica tries it on one word first.',
      input: object(
        {
          baseUrl: text(
            'The base address of an OpenAI-compatible API, such as https://api.example.org/v1.',
          ),
          model: text('The name of its embeddings model.'),
          price: {
            type: ['number', 'null'],
            description:
              'What a million tokens cost, in US dollars: 0 when it costs nothing. Left out or null, nobody knows, and whoever has a spending limit searches by words only.',
          },
          key: text('The API key.'),
        },
        ['baseUrl', 'model'],
      ),
      secrets: async (_call, input) => [
        keyField(
          settings.current().search?.baseUrl === textIn(input, 'baseUrl').replace(/\/+$/u, '') &&
            Boolean(settings.current().search?.apiKey),
          'API key',
        ),
      ],
      async run(call, input) {
        const baseUrl = addressIn(input, 'baseUrl', 'https://api.example.org/v1')
        if (baseUrl instanceof Refusal) return baseUrl
        const model = needed(input, 'model', 'the name of the model')
        if (model instanceof Refusal) return model
        const before = settings.current().search
        const apiKey =
          call.secrets?.key || (before?.baseUrl === baseUrl ? before.apiKey : undefined)
        const same = before?.baseUrl === baseUrl && before.model === model
        const price = input.price === undefined && same ? before.price : input.price
        if (price != null && !(typeof price === 'number' && Number.isFinite(price) && price >= 0))
          return wrong('The price is a number of dollars, 0 or more.')
        const next: SearchSetting = {
          baseUrl,
          model,
          ...(price == null ? {} : { price }),
          ...(apiKey ? { apiKey } : {}),
        }
        return notWorking(await tries.search(next)) ?? (await changed(call, 'search', () => next))
      },
    }),
    service({
      name: 'remove_history_search',
      kind: 'change',
      personal: true,
      description: 'stop searching by meaning. Wicamarades go on searching by words.',
      run: (call) => changed(call, 'search', () => null),
    }),
    service({
      name: 'set_proxy',
      // Whoever may write that header chooses where they seem to come from.
      kind: 'change',
      offered: administration.visitors !== null,
      description:
        'say which header holds the address of a visitor, when this Wica is behind a proxy it does not know by itself. Refused when that header says no address for the person who asks.',
      input: throughProxy,
      async run(call, input) {
        const proxy = proxyIn(input)
        if (proxy instanceof Refusal) return proxy
        const { address, through } = await seenBy(call, proxy)
        if (address === null || through === null) return unread(proxy, address)
        return changed(call, 'proxy', () => proxy)
      },
    }),
    service({
      name: 'try_proxy',
      kind: 'read',
      offered: administration.visitors !== null,
      description:
        'the address this Wica would see for the person who asks, with another proxy setting, which changes nothing.',
      input: throughProxy,
      async run(call, input) {
        const proxy = proxyIn(input)
        if (proxy instanceof Refusal) return proxy
        const seen = await seenBy(call, proxy)
        return seen.address === null || seen.through === null
          ? unread(proxy, seen.address)
          : ({ address: seen.address } satisfies ProxyTrialView)
      },
    }),
    service({
      name: 'remove_proxy',
      kind: 'change',
      offered: administration.visitors !== null,
      description: 'stop reading the address of visitors in the header of a proxy.',
      run: (call) => changed(call, 'proxy', () => null),
    }),
    service({
      name: 'set_server_limits',
      kind: 'change',
      description:
        'set how often a Wicamarade may wake by itself a day, how many messages a visitor without an account may send a day, the largest file kept, and how much the files of one person may take together. What is left out stays.',
      input: object({
        dailyWakes: number('Times a Wicamarade may wake a day, unless it has its own limit.'),
        guestDailyMessages: number('Messages a visitor without an account may send a day.'),
        fileMaxMb: number(`The largest file, in megabytes, from 1 to ${LARGEST_FILE_MB}.`),
        personFilesMb: {
          type: ['number', 'null'],
          description:
            'What all the files of one person may take together, in megabytes, or null for no limit. A person who already has more keeps their files, and adds none.',
        },
      }),
      async run(call, input) {
        const { dailyWakes, guestDailyMessages, fileMaxMb, personFilesMb } = input
        if (guestDailyMessages !== undefined && !offers.several)
          return new Refusal('NotOffered', 'This Wica has no visitor without an account.')
        const most = 1_000_000
        if (
          [dailyWakes, guestDailyMessages].some(
            (it) => it !== undefined && wholeIn(it, 0, most) === null,
          )
        )
          return wrong(`A number a day is a whole number from 0 to ${most}.`)
        if (fileMaxMb !== undefined && wholeIn(fileMaxMb, 1, LARGEST_FILE_MB) === null)
          return wrong(
            `The largest file is a whole number of megabytes from 1 to ${LARGEST_FILE_MB}.`,
          )
        const unlimited = personFilesMb === null
        if (
          personFilesMb !== undefined &&
          !unlimited &&
          wholeIn(personFilesMb, 1, PERSON_FILES_MB) === null
        )
          return wrong(
            `What a person may keep is a whole number of megabytes from 1 to ${PERSON_FILES_MB}.`,
          )
        const given = Object.fromEntries(
          Object.entries({ dailyWakes, guestDailyMessages, fileMaxMb, personFilesMb }).filter(
            ([, value]) => value !== undefined && value !== null,
          ),
        )
        return changed(call, 'limits', ({ personFilesMb: before, ...limits }) => ({
          ...limits,
          ...(before === undefined || unlimited ? {} : { personFilesMb: before }),
          ...given,
        }))
      },
    }),
    service({
      name: 'make_scim_token',
      offered: offers.scim,
      kind: 'permission',
      makesSecret: true,
      says: async () => (say) => say('agreements', 'scimToken'),
      description:
        'let the directory behind the SSO create and remove people (SCIM), with a new token that is shown once, to the administrator alone. A former token stops working at once.',
      async run(_call) {
        const { token, hash: tokenHash } = await newScimToken()
        const kept = await settings.change('scim', (scim) => ({
          groups: {},
          ...scim,
          tokenHash,
        }))
        return kept.ok
          ? new WithSecret(null, { token } satisfies ScimTokenView)
          : done(kept.failure)
      },
    }),
    service({
      name: 'set_scim_groups',
      kind: 'permission',
      offered: offers.scim,
      description:
        'set the role that each group of the directory gives its members in an organization, which is created when it does not exist. In such an organization the directory alone decides who is a member. The list takes the place of the former one, and applies as the directory next sends a group.',
      input: object(
        {
          groups: {
            type: 'array',
            description: 'Each group with what it gives.',
            items: object(
              {
                group: text('The name of the group in the directory.'),
                organization: text('The id of the organization.'),
                role: oneOf(ROLES, 'The role.'),
              },
              ['group', 'organization', 'role'],
            ),
          },
        },
        ['groups'],
      ),
      async says(_call, input) {
        const groups = groupsIn(input)
        if (groups instanceof Refusal) return groups
        const each = Object.entries(groups)
        if (each.length === 0) return (say) => say('agreements', 'noGroups')
        return (say) => {
          const given = each.map(([group, { organization, role }]) =>
            say('agreements', 'groupGives', {
              group: quoted(group),
              role: say('agreements', role),
              organization: quoted(organization),
            }),
          )
          return say('agreements', 'groups', { given: given.join(say('agreements', 'separator')) })
        }
      },
      async run(call, input) {
        const groups = groupsIn(input)
        if (groups instanceof Refusal) return groups
        if (settings.current().scim === null)
          return new Refusal('NotOffered', 'Make a token for the directory first.')
        return changed(call, 'scim', (scim) => scim && { ...scim, groups })
      },
    }),
    service({
      name: 'set_scim_claim',
      kind: 'permission',
      offered: offers.scim,
      description:
        'set the claim in which the SSO says the identifier that the directory gives each person (the externalId of SCIM), so that Wica knows that both speak of the same person. It is sub unless the directory gives another identifier than the SSO.',
      input: object({ claim: text('The name of the claim, such as sub or oid.') }, ['claim']),
      says: async (_call, input) => (say) =>
        say('agreements', 'scimClaim', { claim: quoted(textIn(input, 'claim')) }),
      async run(call, input) {
        const claim = textIn(input, 'claim')
        if (!/^[\w:/.-]{1,200}$/u.test(claim))
          return wrong('Give the name of one claim, such as oid.')
        if (EDITABLE_CLAIMS.has(claim))
          return wrong(
            `People may change what ${claim} says, or two of them may share it. Give a claim that names one person for good.`,
          )
        if (settings.current().scim === null)
          return new Refusal('NotOffered', 'Make a token for the directory first.')
        return changed(call, 'scim', (scim) => scim && { ...scim, claim })
      },
    }),
    service({
      name: 'remove_scim',
      kind: 'permission',
      offered: offers.scim,
      description:
        'stop the directory from creating and removing people. Those it made stay, and come in through the SSO.',
      says: async () => (say) => say('agreements', 'removeScim'),
      run: (call) => changed(call, 'scim', () => null),
    }),
    service({
      name: 'set_files_service',
      offered: offers.several,
      description:
        'keep the files in a bucket of an S3 service. Wica writes, reads and removes a small file there first. It then copies every file, and uses the bucket once all are there. For the bucket already in use, it only takes the new key.',
      input: object(
        {
          endpoint: text(
            'The address of the service, such as https://s3.example.org. Write {bucket} where the name of the bucket goes, for a service that wants it in the address.',
          ),
          bucket: text('The name of the bucket.'),
          region: text('Its region, such as eu-west-3; auto for a service that has none.'),
          accessKeyId: text('The access key ID.'),
          secretAccessKey: text('The secret access key.'),
        },
        ['endpoint', 'bucket', 'region', 'accessKeyId'],
      ),
      secrets: async (_call, input) => [
        keptKey(settings.current(), input) === undefined
          ? { name: 'secretAccessKey', label: 'Secret access key' }
          : {
              name: 'secretAccessKey',
              label: 'Secret access key (leave it empty to keep the saved one)',
              optional: true,
            },
      ],
      async run(call, input) {
        const endpoint = addressIn(input, 'endpoint', 'https://s3.example.org')
        if (endpoint instanceof Refusal) return endpoint
        const bucket = needed(input, 'bucket', 'the name of the bucket')
        if (bucket instanceof Refusal) return bucket
        if (!/^[\w.-]+$/u.test(bucket))
          return wrong('The name of a bucket has letters, digits, dashes and dots only.')
        const region = needed(input, 'region', 'the region')
        if (region instanceof Refusal) return region
        const accessKeyId = needed(input, 'accessKeyId', 'the access key ID')
        if (accessKeyId instanceof Refusal) return accessKeyId
        const secretAccessKey = call.secrets?.secretAccessKey || keptKey(settings.current(), input)
        if (!secretAccessKey) return wrong('Give the secret access key.')
        return toPlace(call, { endpoint, bucket, region, accessKeyId, secretAccessKey })
      },
    }),
    service({
      name: 'keep_files_here',
      kind: 'change',
      offered: offers.several,
      description:
        'keep the files where this Wica runs again. It copies every file back first, then stops using the S3 service.',
      async run(call) {
        const { use, next } = settings.current().files
        if (next !== null) return new Refusal('Changed', BUSY)
        return use === HERE ? view(call) : toPlace(call, null)
      },
    }),
    service({
      name: 'change_place_without_missing_files',
      offered: offers.several,
      description:
        'use the new place of the files although some were found nowhere, as read_instance_settings counts them in files.missing. Tell the person first that these files cannot be opened, and that Wica goes on looking for them in the former place.',
      input: object({ missing: number('How many files the person agreed to go without.') }, [
        'missing',
      ]),
      async run(call, input) {
        let other = false
        const kept = await settings.change('files', (setting) => {
          other =
            setting.next === null || setting.missing === 0 || setting.missing !== input.missing
          return other ? undefined : { ...setting, without: true }
        })
        if (!kept.ok) return done(kept.failure)
        if (other)
          return new Refusal('Changed', 'The number of missing files changed. Look at it again.')
        administration.files.move()
        return view(call)
      },
    }),
    service({
      name: 'stop_moving_files',
      kind: 'change',
      offered: offers.several,
      description:
        'stop copying the files to another place. They stay where they are, and the copies already made are removed.',
      async run(call) {
        const answered = await changed(call, 'files', (setting) => stopped(setting, now()))
        administration.files.move()
        return answered
      },
    }),
    service({
      name: 'leave_files_service',
      offered: offers.several,
      description:
        'forget a place the files have left, because it no longer answers or never will have what is missing. The copies there stay. The files it holds alone, as read_instance_settings counts them in files.leaving.alone, are lost for good, and a file still being sent there fails: tell the person both first.',
      input: object({
        alone: number('How many files the person agreed to lose; none when left out.'),
      }),
      async run(call, input) {
        const without = wholeIn(input.alone ?? 0, 0, Number.MAX_SAFE_INTEGER)
        if (without === null) return new Refusal('InvalidRequest')
        const left = await administration.files.leave(without)
        if (left.ok) return view(call)
        const { failure } = left
        if (failure._tag === 'TooSoon')
          return new Refusal('Changed', 'The files changed place a moment ago. Wait a minute.')
        if (failure._tag === 'HeldAlone')
          return new Refusal(
            'Changed',
            `Files that are only there: ${failure.count}. Nothing was forgotten. Look at it again.`,
          )
        return new Refusal('StorageUnavailable')
      },
    }),
    service({
      name: 'give_up_files_service',
      offered: offers.several,
      description:
        'leave the S3 service in use because it stopped for good, and keep new files where this Wica runs, or in the place a change under way goes to. The files only it holds, as read_instance_settings counts them in files.only, are lost and cannot come back unless the service does. Advise the person to wait first when it may only be down. Wica erases nothing there, and finds these files again if the person sets this bucket again later. It is refused while the service works.',
      input: object({ lost: number('How many files the person agreed to lose.') }, ['lost']),
      async run(call, input) {
        const { use, next } = settings.current().files
        if (use === HERE) return wrong('The files are not in an S3 service.')
        const works = await tries.place(use)
        if (works.ok)
          return wrong(
            'This service works, so nothing changed. Keep the files here instead: Wica copies them first, and none is lost.',
          )
        const to = next ?? HERE
        const ready = await tries.place(to)
        if (!ready.ok)
          return new Refusal(
            'NotWorking',
            next === null
              ? ready.failure.reason
              : `${ready.failure.reason} The files were going there. Stop that change first.`,
          )
        const counted = await administration.files.counted(use)
        if (!counted.ok) return new Refusal('StorageUnavailable')
        if (counted.value.alone !== input.lost)
          return new Refusal(
            'Changed',
            `Files that are only there: ${counted.value.alone}. Nothing changed. Look at it again.`,
          )
        let other = false
        const kept = await settings.change('files', (setting) => {
          other = setting.use !== use || (setting.next ?? HERE) !== to
          return other ? undefined : leftBehind(setting, to, now())
        })
        if (!kept.ok) return done(kept.failure)
        if (other) return new Refusal('Changed', 'The files changed place. Look at it again.')
        const followed = await administration.files.follow()
        if (!followed.ok) return new Refusal('StorageUnavailable')
        administration.files.move()
        return view(call)
      },
    }),
    service({
      name: 'check_instance_setting',
      kind: 'read',
      description:
        'try a saved setting now and say what is wrong with it. It sends no email and asks a model nothing.',
      input: object(
        { setting: oneOf(['model', 'email', 'search', 'files', 'sso'], 'The setting to try.') },
        ['setting'],
      ),
      async run(call, input) {
        const { model, email, search, files } = settings.current()
        const working: Trial = { ok: true, value: undefined }
        const trials: Record<string, () => Promise<Trial>> = {
          model: async () => (model ? tries.model(model) : working),
          email: async () => (email ? tries.email(email) : working),
          search: async () => (search ? tries.search(search) : working),
          files: () => tries.place(files.use),
          sso: async () => {
            const reason = (await signIn?.trouble?.()) ?? null
            return reason === null
              ? working
              : { ok: false, failure: { _tag: 'NotWorking', reason } }
          },
        }
        const lost = lostSecret(settings.current(), idOf(input.setting))
        if (lost !== null) return { problem: problemIn(call, lost), server: null }
        const tried = await trials[idOf(input.setting)]?.()
        if (tried === undefined) return new Refusal('InvalidRequest')
        if (!tried.ok) return { problem: problemIn(call, tried.failure.reason), server: null }
        return input.setting === 'files' ? apart(call) : { problem: null, server: null }
      },
    }),
  ]
}

const BUSY =
  'The files are already changing place. Wait until they have, or stop it, then change it again.'

const again = (what: string) =>
  `Wica can no longer read the saved ${what}, because its master key is another one. Give it again.`

/** What is wrong with a setting whose saved secret Wica cannot read; `null` when it can. */
function lostSecret({ model, email, search, files }: Settings, setting: string): string | null {
  if (setting === 'model' && model?.apiKey === '') return again('API key of this model')
  if (setting === 'search' && search?.apiKey === '') return again('API key of this service')
  if (setting === 'email' && email?.smtp?.password === '')
    return again('password of the email account')
  const bucket = files.services[files.use]
  return setting === 'files' && bucket?.secretAccessKey === ''
    ? again(`secret access key of the bucket ${bucket.bucket}`)
    : null
}

/**
 * The saved password of the email account, when the input names the same account of the same server,
 * reached the same way.
 */
function keptPassword(saved: EmailSetting | null, input: Input): string | undefined {
  const smtp = saved?.smtp
  const security = (input.security ?? 'starttls') as EmailSecurity
  return smtp?.password &&
    smtp.host === textIn(input, 'host') &&
    smtp.security === security &&
    smtp.port === (input.port ?? PORTS[security]) &&
    smtp.user === textIn(input, 'user')
    ? smtp.password
    : undefined
}

/** The saved secret key of the bucket the input names, when the access key is the same. */
function keptKey(saved: Settings, input: Input): string | undefined {
  const endpoint = textIn(input, 'endpoint').replace(/\/+$/u, '')
  const found = Object.values(saved.files.services).find(
    (it) =>
      it.endpoint === endpoint &&
      it.bucket === textIn(input, 'bucket') &&
      it.accessKeyId === textIn(input, 'accessKeyId'),
  )
  return found?.secretAccessKey || undefined
}
