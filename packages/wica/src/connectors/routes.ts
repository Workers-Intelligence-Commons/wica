// The Connectors in the public API (ADR 0008), mounted under `/api/connectors`: a person reads the
// catalog of known servers, lists the Connectors they may use, adds theirs or their
// organization's from the catalog or by address, adds accounts to them, signs each account in
// with OAuth or a key, and removes them (ADR 0024). The administrators of this Wica give the
// clients of the services that accept only a registered one. Every route asks the authorization
// first (ADR 0020), and a secret goes in and never comes back (ADR 0013).

import {
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  apiPaths,
  type CatalogEntryView,
  type ConnectorClientView,
  type ConnectorAccountView,
  type ConnectorPatchBody,
  type ConnectorView,
  interfacePages,
  type OwnerView,
  type VisibilityView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Authenticator, Principal } from '../auth/port.ts'
import { type Action, type Authorization, ownerIdOf, type Resource } from '../authz/port.ts'
import { checkPlacement, type OrgStore, type Owner, type Placement } from '../orgs/port.ts'
import type { Secrets } from '../secrets/port.ts'
import {
  type CatalogEntry,
  catalogEntry,
  CONNECTOR_CATALOG,
  connectable,
  REGISTERED_SERVICES,
  signsInRegistered,
} from './catalog.ts'
import {
  type AccountStoreFailure,
  CONNECTOR_NAME,
  type Connector,
  type ConnectorAccount,
  type ConnectorStore,
  type ConnectorStoreFailure,
  connectorResource,
  credentialRef,
  type LabelTaken,
  type LastAccount,
} from './port.ts'
import { clientMaterial, registeredClientRef, registeredServices } from './registered.ts'
import type { ConnectorSignIn } from './sign-in.ts'

/** Where the person lands after a sign-in, in Wica's interface. */
export const CONNECTORS_SETTINGS_PATH = interfacePages.connectors

export type ConnectorRoutesOptions = {
  readonly authenticator: Authenticator
  readonly authorization: Authorization
  readonly store: ConnectorStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  /** Absent, Connectors work without a credential only, and signing in is not offered. */
  readonly secrets?: Pick<Secrets, 'write' | 'remove' | 'list'>
  readonly signIn?: ConnectorSignIn
  readonly now: () => Date
  readonly newId: () => string
  /** Which server addresses people may connect; only `https:` ones when absent. */
  readonly allow?: (url: URL) => boolean
  /**
   * Names no Connector may take: the prefixes of Wica's own tool sources, whose tools the
   * Connector's first account would pass for, permission rules included.
   */
  readonly reservedNames?: readonly string[]
  /** The interface's page of the Connectors, where a sign-in ends; `CONNECTORS_SETTINGS_PATH` when absent. */
  readonly settingsPage?: string
}

type Env = { Variables: { principal: Principal; person: string } }

const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    { error, ...(reason === undefined ? {} : { reason }) } satisfies ApiError,
    API_ERROR_STATUS[error] as ContentfulStatusCode,
  )

const body = (c: Context): Promise<unknown> => c.req.json().catch(() => undefined)
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const KEY_MAX = 10_000
/** A value given in a field: some text, not too long. */
const isValue = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= KEY_MAX
const RESERVED = 'Wica names its own tools with this name.'
/** Why Wica refuses a catalog entry none of whose sign-ins it offers yet. */
const UNAVAILABLE = 'Wica cannot connect this service yet.'
const LABEL_TAKEN = 'Another account has this label.'
const SHARE_REFUSED = 'Only an admin or an owner of the organization shares a Connector with it.'
const SHARE_INSTANCE_REFUSED =
  'Only an administrator of this Wica shares a Connector with everyone on it.'

function readOwner(value: unknown): OwnerView | null {
  if (!isRecord(value)) return null
  if (value.kind === 'instance') return { kind: 'instance' }
  if ((value.kind === 'person' || value.kind === 'organization') && typeof value.id === 'string')
    return { kind: value.kind, id: value.id }
  return null
}

function readVisibility(value: unknown): VisibilityView | null {
  if (!isRecord(value)) return null
  if (value.level === 'private' || value.level === 'instance') return { level: value.level }
  if (value.level === 'organization' && typeof value.organizationId === 'string')
    return { level: 'organization', organizationId: value.organizationId }
  return null
}

const isName = (value: unknown): value is string =>
  typeof value === 'string' && CONNECTOR_NAME.test(value)

/** A new Connector as the request gives it: the server from the catalog or by its address. */
type NewConnector = {
  readonly server: { readonly entry: CatalogEntry } | { readonly url: string }
  readonly name: string
  readonly label: string
  readonly owner?: OwnerView
  readonly visibility?: VisibilityView
}

/** The new Connector, `null` for a body of the wrong shape, or `'unknown'` for an unknown entry. */
function readNew(value: unknown): NewConnector | null | 'unknown' {
  if (!isRecord(value)) return null
  if (value.name !== undefined && !isName(value.name)) return null
  if (value.label !== undefined && !isName(value.label)) return null
  const owner = value.owner === undefined ? undefined : readOwner(value.owner)
  const visibility = value.visibility === undefined ? undefined : readVisibility(value.visibility)
  if (owner === null || visibility === null) return null
  let server: NewConnector['server']
  let name: string
  if (value.catalogId !== undefined) {
    if (typeof value.catalogId !== 'string' || value.url !== undefined) return null
    const entry = catalogEntry(value.catalogId)
    if (entry === undefined) return 'unknown'
    server = { entry }
    name = (value.name as string | undefined) ?? entry.id
  } else {
    if (typeof value.url !== 'string' || value.name === undefined) return null
    server = { url: value.url }
    name = value.name as string
  }
  return {
    server,
    name,
    label: (value.label as string | undefined) ?? name,
    ...(owner ? { owner } : {}),
    ...(visibility ? { visibility } : {}),
  }
}

function readPatch(value: unknown): ConnectorPatchBody | null {
  if (!isRecord(value)) return null
  if (value.name !== undefined && !isName(value.name)) return null
  if (value.url !== undefined && typeof value.url !== 'string') return null
  const visibility = value.visibility === undefined ? undefined : readVisibility(value.visibility)
  if (visibility === null) return null
  return {
    ...(value.name === undefined ? {} : { name: value.name as string }),
    ...(value.url === undefined ? {} : { url: value.url as string }),
    ...(visibility ? { visibility } : {}),
  }
}

/** The label of a body `{ label }`, or `null` when it has none of the right shape. */
const readLabel = (value: unknown): string | null =>
  isRecord(value) && isName(value.label) ? value.label : null

const ownerOf = (owner: OwnerView): Owner =>
  owner.kind === 'person'
    ? { kind: 'person', personId: owner.id }
    : owner.kind === 'organization'
      ? { kind: 'organization', organizationId: owner.id }
      : { kind: 'instance' }

const ownerView = (owner: Owner): OwnerView =>
  owner.kind === 'person'
    ? { kind: 'person', id: owner.personId }
    : owner.kind === 'organization'
      ? { kind: 'organization', id: owner.organizationId }
      : { kind: 'instance' }

/** The resource whose right creates a Connector for `owner`. */
const ownerResource = (owner: Owner): Resource =>
  owner.kind === 'person'
    ? { kind: 'person', id: owner.personId }
    : owner.kind === 'organization'
      ? { kind: 'organization', id: owner.organizationId }
      : { kind: 'instance' }

/** Adding a Connector for the instance is administering it; for anyone else, managing theirs. */
const creating = (owner: Owner): Action =>
  owner.kind === 'instance' ? 'instance.administer' : 'connector.manage'

const accountView = (account: ConnectorAccount): ConnectorAccountView => ({
  id: account.id,
  label: account.label,
  auth: account.auth,
  status: account.status,
  createdAt: account.createdAt.toISOString(),
  updatedAt: account.updatedAt.toISOString(),
})

export const connectorView = (connector: Connector, manage: boolean): ConnectorView => ({
  id: connector.id,
  name: connector.name,
  url: connector.url,
  catalogId: connector.catalogId,
  owner: ownerView(connector.placement.owner),
  visibility: connector.placement.visibility,
  accounts: connector.accounts.map(accountView),
  manage,
  createdAt: connector.createdAt.toISOString(),
  updatedAt: connector.updatedAt.toISOString(),
})

const catalogView = (entry: CatalogEntry, registered: ReadonlySet<string>): CatalogEntryView => ({
  id: entry.id,
  name: entry.name,
  description: entry.description,
  url: entry.url,
  signIn: entry.signIn,
  available: connectable(entry, registered),
  logo: entry.logo,
  documentation: entry.documentation,
})

/** Whether the server needs a credential: a known one always does; another one, once it did. */
const needsCredential = (connector: Pick<Connector, 'catalogId' | 'accounts'>) =>
  connector.catalogId !== null || connector.accounts.some((account) => account.auth !== 'none')

const storeRefusal = (
  c: Context,
  failure: ConnectorStoreFailure | AccountStoreFailure | LabelTaken | LastAccount,
) => {
  switch (failure._tag) {
    case 'NameTaken':
      return refuse(c, 'NameTaken')
    case 'LabelTaken':
      return refuse(c, 'NameTaken', LABEL_TAKEN)
    case 'UnknownConnector':
      return refuse(c, 'UnknownConnector')
    case 'UnknownAccount':
      return refuse(c, 'UnknownAccount')
    case 'LastAccount':
      return refuse(c, 'LastAccount')
    case 'StorageUnavailable':
      return refuse(c, 'StorageUnavailable')
  }
}

export function connectorRoutes(options: ConnectorRoutesOptions): Hono<Env> {
  const { authenticator, authorization, store, orgs, secrets, signIn, now } = options
  const allow = options.allow ?? ((url: URL) => url.protocol === 'https:')
  const reserved = new Set(options.reservedNames ?? [])
  const app = new Hono<Env>()

  app.use(async (c, next) => {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    if (found.value === null) return refuse(c, 'Unauthenticated')
    c.set('principal', found.value)
    c.set('person', ownerIdOf(found.value))
    await next()
  })

  const may = async (c: Context<Env>, action: Action, resource: Resource) => {
    const decided = await authorization.may(c.var.principal, action, resource)
    return decided.ok ? decided.value : null
  }
  /**
   * `null` when the principal may do `action` on Connectors of its person at all, or the refusal:
   * a credential without the right goes no further, whatever Connector it names.
   */
  const denyOwn = async (c: Context<Env>, action: Action) => {
    const allowed = await may(c, action, { kind: 'person', id: c.var.person })
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    return allowed ? null : refuse(c, 'Forbidden')
  }

  /** The address, when people may connect it. */
  const address = (text: string): string | null => {
    try {
      const url = new URL(text)
      return allow(url) ? url.href : null
    } catch {
      return null
    }
  }

  /**
   * The Connector of the route's `:id` once the principal may manage it, or the refusal: one it
   * may not even use looks unknown.
   */
  const managed = async (c: Context<Env>): Promise<Connector | Response> => {
    const refused = await denyOwn(c, 'connector.manage')
    if (refused) return refused
    const found = await store.get(c.req.param('id') ?? '')
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    const connector = found.value
    if (connector === null) return refuse(c, 'UnknownConnector')
    const resource = connectorResource(connector)
    const [use, manage] = await Promise.all([
      may(c, 'connector.use', resource),
      may(c, 'connector.manage', resource),
    ])
    if (use === null || manage === null) return refuse(c, 'StorageUnavailable')
    if (!use && !manage) return refuse(c, 'UnknownConnector')
    return manage ? connector : refuse(c, 'Forbidden')
  }

  /** The managed Connector and its account of the route's `:account`, or the refusal. */
  const managedAccount = async (
    c: Context<Env>,
  ): Promise<{ connector: Connector; account: ConnectorAccount } | Response> => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    const account = connector.accounts.find((it) => it.id === c.req.param('account'))
    return account ? { connector, account } : refuse(c, 'UnknownAccount')
  }

  /** The Connector as it is now, for the person who manages it. */
  const current = async (c: Context<Env>, id: string, status = 200) => {
    const found = await store.get(id)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    if (found.value === null) return refuse(c, 'UnknownConnector')
    return c.json(connectorView(found.value, true), status as 200 | 201)
  }

  /** Forgets the credentials of `accounts`; `false` when one could not be removed. */
  const forget = async (connector: Connector, accounts: readonly ConnectorAccount[]) => {
    if (!secrets) return true
    for (const account of accounts) {
      const removed = await secrets.remove(credentialRef(connector, account))
      if (!removed.ok) return false
    }
    return true
  }

  app.get('/', async (c) => {
    const refused = await denyOwn(c, 'connector.use')
    if (refused) return refused
    const viewer = await orgs.viewer(c.var.person)
    if (!viewer.ok) return refuse(c, 'StorageUnavailable')
    const visible = await store.visibleTo({
      personId: c.var.person,
      organizationIds: [...viewer.value.organizations.keys()],
    })
    if (!visible.ok) return refuse(c, 'StorageUnavailable')
    const views: ConnectorView[] = []
    for (const connector of visible.value) {
      const resource = connectorResource(connector)
      const [use, manage] = await Promise.all([
        may(c, 'connector.use', resource),
        may(c, 'connector.manage', resource),
      ])
      if (use === null || manage === null) return refuse(c, 'StorageUnavailable')
      if (use || manage) views.push(connectorView(connector, manage))
    }
    return c.json({ connectors: views })
  })

  // Before `/:id`, which would read `catalog` as an id.
  app.get('/catalog', async (c) => {
    const refused = await denyOwn(c, 'connector.use')
    if (refused) return refused
    const registered = await registeredServices(secrets)
    if (!registered.ok) return refuse(c, 'StorageUnavailable')
    return c.json({
      entries: CONNECTOR_CATALOG.map((entry) => catalogView(entry, registered.value)),
    })
  })

  // The clients registered with services, which only this Wica's administrators give (ADR 0024).
  const denyAdministration = async (c: Context<Env>) => {
    const allowed = await may(c, 'instance.administer', { kind: 'instance' })
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    return allowed ? null : refuse(c, 'Forbidden')
  }
  app.get('/clients', async (c) => {
    const refused = await denyAdministration(c)
    if (refused) return refused
    const registered = await registeredServices(secrets)
    if (!registered.ok) return refuse(c, 'StorageUnavailable')
    const redirectUrl = new URL(apiPaths.connectorCallback(), c.req.url).href
    const clients: ConnectorClientView[] = REGISTERED_SERVICES.map((entry) => ({
      service: entry.id,
      name: entry.name,
      configured: registered.value.has(entry.id),
      redirectUrl,
      registration: entry.registered?.registration ?? entry.documentation,
    }))
    return c.json({ clients })
  })
  app.put('/clients/:service', async (c) => {
    const refused = await denyAdministration(c)
    if (refused) return refused
    if (!secrets) return refuse(c, 'NotOffered', 'This server keeps no secrets.')
    const entry = catalogEntry(c.req.param('service'))
    if (entry?.registered === undefined) return refuse(c, 'UnknownCatalogEntry')
    const given = await body(c)
    const clientId = isRecord(given) ? given.clientId : undefined
    const clientSecret = isRecord(given) ? given.clientSecret : undefined
    if (!isValue(clientId) || !isValue(clientSecret)) return refuse(c, 'InvalidRequest')
    const written = await secrets.write(
      registeredClientRef(entry.id),
      clientMaterial({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
    )
    return written.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })
  app.delete('/clients/:service', async (c) => {
    const refused = await denyAdministration(c)
    if (refused) return refused
    if (!secrets) return refuse(c, 'NotOffered', 'This server keeps no secrets.')
    const entry = catalogEntry(c.req.param('service'))
    if (entry?.registered === undefined) return refuse(c, 'UnknownCatalogEntry')
    const removed = await secrets.remove(registeredClientRef(entry.id))
    return removed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  app.post('/', async (c) => {
    const refused = await denyOwn(c, 'connector.manage')
    if (refused) return refused
    const given = readNew(await body(c))
    if (given === 'unknown') return refuse(c, 'UnknownCatalogEntry')
    if (given === null) return refuse(c, 'InvalidRequest')
    if ('entry' in given.server) {
      const registered = await registeredServices(secrets)
      if (!registered.ok) return refuse(c, 'StorageUnavailable')
      if (!connectable(given.server.entry, registered.value))
        return refuse(c, 'NotOffered', UNAVAILABLE)
    }
    if (reserved.has(given.name)) return refuse(c, 'NameTaken', RESERVED)
    const owner = ownerOf(given.owner ?? { kind: 'person', id: c.var.person })
    const allowed = await may(c, creating(owner), ownerResource(owner))
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    if (!allowed) return refuse(c, 'Forbidden')
    const url = address('entry' in given.server ? given.server.entry.url : given.server.url)
    if (url === null)
      return refuse(c, 'InvalidRequest', 'This server does not connect this address.')
    const placement: Placement = {
      owner,
      visibility:
        given.visibility ??
        (owner.kind === 'organization'
          ? { level: 'organization', organizationId: owner.organizationId }
          : owner.kind === 'instance'
            ? { level: 'instance' }
            : { level: 'private' }),
    }
    const placed = await placementRefusal(c, placement)
    if (placed) return placed
    const at = now()
    const id = options.newId()
    const catalogId = 'entry' in given.server ? given.server.entry.id : null
    const created = await store.create({
      id,
      name: given.name,
      url,
      catalogId,
      placement,
      accounts: [
        {
          id: options.newId(),
          connectorId: id,
          label: given.label,
          auth: 'none',
          // A known server needs a sign-in before its tools work.
          status: catalogId === null ? 'ready' : 'sign-in',
          client: null,
          createdBy: c.var.person,
          createdAt: at,
          updatedAt: at,
        },
      ],
      createdBy: c.var.person,
      createdAt: at,
      updatedAt: at,
    })
    return created.ok
      ? c.json(connectorView(created.value, true), 201)
      : storeRefusal(c, created.failure)
  })

  /**
   * The refusal of a placement that does not hold together for the request's person. A person
   * shares their own Connector only with an organization whose Connectors they manage, as its
   * admins and owners do, and with everyone on this Wica only as one of its administrators
   * (ADR 0024).
   */
  const placementRefusal = async (c: Context<Env>, placement: Placement) => {
    const viewer = await orgs.viewer(c.var.person)
    if (!viewer.ok) return refuse(c, 'StorageUnavailable')
    const checked = checkPlacement(viewer.value, placement)
    if (!checked.ok)
      return checked.failure._tag === 'NotAMember'
        ? refuse(c, 'NotAMember')
        : refuse(c, 'InvalidRequest', checked.failure._tag)
    const { owner, visibility } = placement
    if (owner.kind === 'person' && visibility.level === 'instance') {
      const administers = await may(c, 'instance.administer', { kind: 'instance' })
      if (administers === null) return refuse(c, 'StorageUnavailable')
      return administers ? null : refuse(c, 'Forbidden', SHARE_INSTANCE_REFUSED)
    }
    if (owner.kind !== 'person' || visibility.level !== 'organization') return null
    const allowed = await may(c, 'connector.manage', {
      kind: 'organization',
      id: visibility.organizationId,
    })
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    return allowed ? null : refuse(c, 'Forbidden', SHARE_REFUSED)
  }

  // Before `/:id`, which would read `callback` as an id.
  app.get('/callback', async (c) => {
    const back = (query: string) =>
      c.redirect(`${options.settingsPage ?? CONNECTORS_SETTINGS_PATH}?${query}`, 303)
    const state = c.req.query('state')
    const code = c.req.query('code')
    const refused = await denyOwn(c, 'connector.manage')
    if (refused) return refused
    if (!signIn || state === undefined || code === undefined)
      return back(`error=${encodeURIComponent(c.req.query('error') ?? 'InvalidRequest')}`)
    // The rights are read again: they may have changed while the person was away.
    const done = await signIn.finish(state, c.var.person, code, c.req.query('iss') ?? null, (it) =>
      may(c, 'connector.manage', connectorResource(it)),
    )
    if (!done.ok) return back(`error=${done.failure._tag}`)
    return back(`connected=${encodeURIComponent(done.value.connectorId)}`)
  })

  app.patch('/:id', async (c) => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    const patch = readPatch(await body(c))
    if (patch === null) return refuse(c, 'InvalidRequest')
    if (patch.name !== undefined && reserved.has(patch.name))
      return refuse(c, 'NameTaken', RESERVED)
    const url = patch.url === undefined ? undefined : address(patch.url)
    if (url === null)
      return refuse(c, 'InvalidRequest', 'This server does not connect this address.')
    // A service from the catalog stays at its official server (ADR 0024).
    if (connector.catalogId !== null && url !== undefined && url !== connector.url)
      return refuse(c, 'InvalidRequest', 'A known service keeps its own address.')
    if (patch.visibility) {
      const placed = await placementRefusal(c, {
        owner: connector.placement.owner,
        visibility: patch.visibility,
      })
      if (placed) return placed
    }
    // A credential belongs to the server it was given for: a new address drops every one. A
    // failure part way leaves accounts whose credential is gone, which ask for a sign-in at use.
    const moved = url !== undefined && url !== connector.url
    if (moved && !(await forget(connector, connector.accounts)))
      return refuse(c, 'StorageUnavailable')
    const at = now()
    const changed = await store.update(
      connector.id,
      {
        ...(patch.name === undefined ? {} : { name: patch.name }),
        ...(url === undefined ? {} : { url }),
        ...(patch.visibility ? { visibility: patch.visibility } : {}),
      },
      at,
    )
    if (!changed.ok) return storeRefusal(c, changed.failure)
    if (moved)
      for (const account of connector.accounts) {
        const reset = await store.updateAccount(
          account.id,
          { auth: 'none', status: 'ready', client: null },
          at,
        )
        if (!reset.ok) return storeRefusal(c, reset.failure)
      }
    return current(c, connector.id)
  })

  app.delete('/:id', async (c) => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    // The credentials go first: a failure between leaves a Connector to sign in again.
    if (!(await forget(connector, connector.accounts))) return refuse(c, 'StorageUnavailable')
    const removed = await store.remove(connector.id)
    return removed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  app.post('/:id/accounts', async (c) => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    const label = readLabel(await body(c))
    if (label === null) return refuse(c, 'InvalidRequest')
    const at = now()
    const added = await store.addAccount({
      id: options.newId(),
      connectorId: connector.id,
      label,
      auth: 'none',
      status: needsCredential(connector) ? 'sign-in' : 'ready',
      client: null,
      createdBy: c.var.person,
      createdAt: at,
      updatedAt: at,
    })
    return added.ok ? current(c, connector.id, 201) : storeRefusal(c, added.failure)
  })

  app.patch('/:id/accounts/:account', async (c) => {
    const found = await managedAccount(c)
    if (found instanceof Response) return found
    const label = readLabel(await body(c))
    if (label === null) return refuse(c, 'InvalidRequest')
    const changed = await store.updateAccount(found.account.id, { label }, now())
    return changed.ok ? current(c, found.connector.id) : storeRefusal(c, changed.failure)
  })

  app.delete('/:id/accounts/:account', async (c) => {
    const found = await managedAccount(c)
    if (found instanceof Response) return found
    const { connector, account } = found
    // Checked before the credential goes, so the last account keeps it.
    if (connector.accounts.length === 1) return refuse(c, 'LastAccount')
    if (!(await forget(connector, [account]))) return refuse(c, 'StorageUnavailable')
    const removed = await store.removeAccount(account.id)
    return removed.ok ? current(c, connector.id) : storeRefusal(c, removed.failure)
  })

  app.post('/:id/accounts/:account/sign-in', async (c) => {
    const found = await managedAccount(c)
    if (found instanceof Response) return found
    if (!signIn) return refuse(c, 'NotOffered')
    const entry = found.connector.catalogId ? catalogEntry(found.connector.catalogId) : undefined
    if (entry && !entry.signIn.includes('oauth') && !signsInRegistered(entry))
      return refuse(c, 'NotOffered', 'This service does not offer this sign-in to Wica.')
    const redirectUrl = new URL(apiPaths.connectorCallback(), c.req.url).href
    const started = await signIn.start(found.connector, found.account, c.var.person, redirectUrl)
    if (started.ok) return c.json(started.value)
    switch (started.failure._tag) {
      case 'StorageUnavailable':
        return refuse(c, 'StorageUnavailable')
      case 'ClientMissing':
        return refuse(c, 'NotOffered', UNAVAILABLE)
      default:
        return refuse(c, 'SignInFailed', started.failure._tag)
    }
  })

  app.put('/:id/accounts/:account/key', async (c) => {
    const found = await managedAccount(c)
    if (found instanceof Response) return found
    if (!secrets) return refuse(c, 'NotOffered')
    const entry = found.connector.catalogId ? catalogEntry(found.connector.catalogId) : undefined
    if (entry && !entry.signIn.includes('key'))
      return refuse(c, 'NotOffered', 'This service takes no key: sign in instead.')
    const given = await body(c)
    const value = isRecord(given) ? given.value : undefined
    if (typeof value !== 'string' || value === '' || value.length > KEY_MAX)
      return refuse(c, 'InvalidRequest')
    const ref = credentialRef(found.connector, found.account)
    const written = await secrets.write(ref, { kind: 'key', key: value })
    if (!written.ok) return refuse(c, 'StorageUnavailable')
    const changed = await store.updateAccount(
      found.account.id,
      { auth: 'key', status: 'ready', client: null },
      now(),
    )
    return changed.ok ? current(c, found.connector.id) : storeRefusal(c, changed.failure)
  })

  app.delete('/:id/accounts/:account/credential', async (c) => {
    const found = await managedAccount(c)
    if (found instanceof Response) return found
    if (!(await forget(found.connector, [found.account]))) return refuse(c, 'StorageUnavailable')
    const signedOut = needsCredential(found.connector)
      ? { status: 'sign-in' as const, client: null }
      : { status: 'ready' as const }
    const changed = await store.updateAccount(found.account.id, signedOut, now())
    return changed.ok ? current(c, found.connector.id) : storeRefusal(c, changed.failure)
  })

  return app
}
