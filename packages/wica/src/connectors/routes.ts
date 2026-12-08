// The Connectors in the public API (ADR 0008), mounted under `/api/connectors`: a person lists the
// Connectors they may use, adds theirs or their organization's, signs them in with OAuth or a key,
// and removes them. Every route asks the authorization first (ADR 0020), and a secret goes in and
// never comes back (ADR 0013).

import {
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  apiPaths,
  type ConnectorPatchBody,
  type ConnectorView,
  type NewConnectorBody,
  type OwnerView,
  type VisibilityView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Authenticator, Principal } from '../auth/port.ts'
import { type Action, type Authorization, ownerIdOf, type Resource } from '../authz/port.ts'
import { checkPlacement, type OrgStore, type Owner, type Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import type { Secrets } from '../secrets/port.ts'
import {
  CONNECTOR_NAME,
  type Connector,
  type ConnectorStore,
  type ConnectorStoreFailure,
  connectorResource,
  credentialRef,
} from './port.ts'
import type { ConnectorSignIn } from './sign-in.ts'

/** Where the person lands after a sign-in, in Wica's interface. */
export const CONNECTORS_SETTINGS_PATH = '/settings/connectors'

export type ConnectorRoutesOptions = {
  readonly authenticator: Authenticator
  readonly authorization: Authorization
  readonly store: ConnectorStore
  readonly orgs: Pick<OrgStore, 'viewer'>
  /** Absent, Connectors work without a credential only, and signing in is not offered. */
  readonly secrets?: Pick<Secrets, 'write' | 'remove'>
  readonly signIn?: ConnectorSignIn
  readonly now: () => Date
  readonly newId: () => string
  /** Which server addresses people may connect; only `https:` ones when absent. */
  readonly allow?: (url: URL) => boolean
  /**
   * Names no Connector may take: the prefixes of Wica's own tool sources, whose tools a
   * Connector of that name would pass for, permission rules included.
   */
  readonly reservedNames?: readonly string[]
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
const RESERVED = 'Wica names its own tools with this name.'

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

function readNew(value: unknown): NewConnectorBody | null {
  if (!isRecord(value) || !isName(value.name) || typeof value.url !== 'string') return null
  const owner = value.owner === undefined ? undefined : readOwner(value.owner)
  const visibility = value.visibility === undefined ? undefined : readVisibility(value.visibility)
  if (owner === null || visibility === null) return null
  return {
    name: value.name,
    url: value.url,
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

export const connectorView = (connector: Connector, manage: boolean): ConnectorView => ({
  id: connector.id,
  name: connector.name,
  url: connector.url,
  owner: ownerView(connector.placement.owner),
  visibility: connector.placement.visibility,
  auth: connector.auth,
  status: connector.status,
  manage,
  createdAt: connector.createdAt.toISOString(),
  updatedAt: connector.updatedAt.toISOString(),
})

const storeRefusal = (c: Context, failure: ConnectorStoreFailure) => {
  switch (failure._tag) {
    case 'NameTaken':
      return refuse(c, 'NameTaken')
    case 'UnknownConnector':
      return refuse(c, 'UnknownConnector')
    case 'StorageUnavailable':
      return refuse(c, 'StorageUnavailable')
  }
}

const answer = (c: Context, result: Result<Connector, ConnectorStoreFailure>, status = 200) =>
  result.ok
    ? c.json(connectorView(result.value, true), status as 200 | 201)
    : storeRefusal(c, result.failure)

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

  app.post('/', async (c) => {
    const refused = await denyOwn(c, 'connector.manage')
    if (refused) return refused
    const given = readNew(await body(c))
    if (given === null) return refuse(c, 'InvalidRequest')
    if (reserved.has(given.name)) return refuse(c, 'NameTaken', RESERVED)
    const owner = ownerOf(given.owner ?? { kind: 'person', id: c.var.person })
    const allowed = await may(c, creating(owner), ownerResource(owner))
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    if (!allowed) return refuse(c, 'Forbidden')
    const url = address(given.url)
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
    return answer(
      c,
      await store.create({
        id: options.newId(),
        name: given.name,
        url,
        placement,
        auth: 'none',
        status: 'ready',
        client: null,
        createdBy: c.var.person,
        createdAt: at,
        updatedAt: at,
      }),
      201,
    )
  })

  /** The refusal of a placement that does not hold together for the request's person. */
  const placementRefusal = async (c: Context<Env>, placement: Placement) => {
    const viewer = await orgs.viewer(c.var.person)
    if (!viewer.ok) return refuse(c, 'StorageUnavailable')
    const checked = checkPlacement(viewer.value, placement)
    if (checked.ok) return null
    return checked.failure._tag === 'NotAMember'
      ? refuse(c, 'NotAMember')
      : refuse(c, 'InvalidRequest', checked.failure._tag)
  }

  // Before `/:id`, which would read `callback` as an id.
  app.get('/callback', async (c) => {
    const back = (query: string) => c.redirect(`${CONNECTORS_SETTINGS_PATH}?${query}`, 303)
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
    return back(`connected=${encodeURIComponent(done.value.id)}`)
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
    const placement =
      patch.visibility === undefined
        ? undefined
        : { owner: connector.placement.owner, visibility: patch.visibility }
    if (placement) {
      const placed = await placementRefusal(c, placement)
      if (placed) return placed
    }
    // A credential belongs to the server it was given for: a new address drops it.
    const moved = url !== undefined && url !== connector.url
    if (moved && secrets) {
      const removed = await secrets.remove(credentialRef(connector))
      if (!removed.ok) return refuse(c, 'StorageUnavailable')
    }
    return answer(
      c,
      await store.update(
        connector.id,
        {
          ...(patch.name === undefined ? {} : { name: patch.name }),
          ...(url === undefined ? {} : { url }),
          ...(placement ? { placement } : {}),
          ...(moved ? { auth: 'none', status: 'ready', client: null } : {}),
        },
        now(),
      ),
    )
  })

  app.delete('/:id', async (c) => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    // The credential goes first: a failure between the two leaves a Connector to sign in again.
    if (secrets) {
      const removed = await secrets.remove(credentialRef(connector))
      if (!removed.ok) return refuse(c, 'StorageUnavailable')
    }
    const removed = await store.remove(connector.id)
    return removed.ok ? c.body(null, 204) : refuse(c, 'StorageUnavailable')
  })

  app.post('/:id/sign-in', async (c) => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    if (!signIn) return refuse(c, 'NotOffered')
    const redirectUrl = new URL(apiPaths.connectorCallback(), c.req.url).href
    const started = await signIn.start(connector, c.var.person, redirectUrl)
    if (started.ok) return c.json(started.value)
    return started.failure._tag === 'StorageUnavailable'
      ? refuse(c, 'StorageUnavailable')
      : refuse(c, 'SignInFailed', started.failure._tag)
  })

  app.put('/:id/key', async (c) => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    if (!secrets) return refuse(c, 'NotOffered')
    const given = await body(c)
    const value = isRecord(given) ? given.value : undefined
    if (typeof value !== 'string' || value === '' || value.length > KEY_MAX)
      return refuse(c, 'InvalidRequest')
    const written = await secrets.write(credentialRef(connector), { kind: 'key', key: value })
    if (!written.ok) return refuse(c, 'StorageUnavailable')
    return answer(
      c,
      await store.update(connector.id, { auth: 'key', status: 'ready', client: null }, now()),
    )
  })

  app.delete('/:id/credential', async (c) => {
    const connector = await managed(c)
    if (connector instanceof Response) return connector
    if (secrets) {
      const removed = await secrets.remove(credentialRef(connector))
      if (!removed.ok) return refuse(c, 'StorageUnavailable')
    }
    const signedOut =
      connector.auth === 'none'
        ? { status: 'ready' as const }
        : { status: 'sign-in' as const, client: null }
    return answer(c, await store.update(connector.id, signedOut, now()))
  })

  return app
}
