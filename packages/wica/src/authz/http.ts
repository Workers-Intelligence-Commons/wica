// The one set of route helpers every module of Wica's HTTP API uses to ask the authorization
// (ADR 0040): who the request acts as, whether it may do an action, the resource of a route it may
// manage, what it may see of a list, and whether it may place a resource where it asks. Each module
// keeps its own routes; none rebuilds these.

import {
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  type OwnerView,
  type VisibilityView,
} from '@workers-intelligence-commons/wica-client/api'
import type { Context, MiddlewareHandler } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Authenticator, Principal } from '../auth/port.ts'
import { checkPlacement, type OrgStore, type Owner, type Placement } from '../orgs/port.ts'
import type { Result } from '../result.ts'
import type { Action, Authorization, PlacedKind, Resource } from './actions.ts'

/** What the routes of a module know of a request once `authenticated` let it through. */
export type AuthorizedEnv = {
  Variables: {
    principal: Principal
    /** The person the request acts for: their conversations, settings and resources. */
    person: string
  }
}

/** The API's answer to a refused request, with its status. */
export const refuse = (c: Context, error: ApiErrorTag, reason?: string) =>
  c.json(
    { error, ...(reason === undefined ? {} : { reason }) } satisfies ApiError,
    API_ERROR_STATUS[error] as ContentfulStatusCode,
  )

/** Lets through only a request that acts as someone, and keeps who in the context. */
export function authenticated(authenticator: Authenticator): MiddlewareHandler<AuthorizedEnv> {
  return async (c, next) => {
    const found = await authenticator.authenticate(c.req.raw)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    if (found.value === null) return refuse(c, 'Unauthenticated')
    c.set('principal', found.value)
    c.set('person', found.value.personId)
    await next()
  }
}

/** The owner an API body names. */
export const ownerFromView = (owner: OwnerView): Owner =>
  owner.kind === 'person'
    ? { kind: 'person', personId: owner.id }
    : owner.kind === 'organization'
      ? { kind: 'organization', organizationId: owner.id }
      : { kind: 'instance' }

/** An owner as the API shows it. */
export const ownerView = (owner: Owner): OwnerView =>
  owner.kind === 'person'
    ? { kind: 'person', id: owner.personId }
    : owner.kind === 'organization'
      ? { kind: 'organization', id: owner.organizationId }
      : { kind: 'instance' }

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The owner of a request's body, or `null` when it is of the wrong shape. */
export function readOwner(value: unknown): OwnerView | null {
  if (!isRecord(value)) return null
  if (value.kind === 'instance') return { kind: 'instance' }
  if ((value.kind === 'person' || value.kind === 'organization') && typeof value.id === 'string')
    return { kind: value.kind, id: value.id }
  return null
}

/** The visibility of a request's body, or `null` when it is of the wrong shape. */
export function readVisibility(value: unknown): VisibilityView | null {
  if (!isRecord(value)) return null
  if (value.level === 'private' || value.level === 'instance') return { level: value.level }
  if (value.level === 'organization' && typeof value.organizationId === 'string')
    return { level: 'organization', organizationId: value.organizationId }
  return null
}

/** The actions on one kind of resource and how the API names one that is not found. */
export type KindRights = {
  readonly use: Action
  readonly manage: Action
  readonly unknown: ApiErrorTag
}

/** Why a placement was refused, as the person reads it. */
const PLACE_REFUSED = {
  instance: 'Only an administrator of this Wica shares with everyone on it.',
  organization: 'Only an admin or an owner of the organization shares with it.',
  owner: 'You do not manage what this owner holds.',
} as const

/** The helpers of one module's routes, over the one authorization. */
export type Gate = {
  /** Whether the request's principal may do `action` on `resource`; `null` when unknown. */
  readonly may: (
    c: Context<AuthorizedEnv>,
    action: Action,
    resource: Resource,
  ) => Promise<boolean | null>
  /** `null` when the principal may do `action` on `resource`, or the refusal to send. */
  readonly deny: (
    c: Context<AuthorizedEnv>,
    action: Action,
    resource: Resource,
  ) => Promise<Response | null>
  /**
   * `null` when the principal may do `action` on what its person holds at all, or the refusal: a
   * credential without the right goes no further, whatever resource it names.
   */
  readonly denyOwn: (c: Context<AuthorizedEnv>, action: Action) => Promise<Response | null>
  /**
   * The resource `find` gives once the principal may manage it, or the refusal: one it may not
   * even use looks unknown.
   */
  readonly managed: <T>(
    c: Context<AuthorizedEnv>,
    rights: KindRights,
    find: () => Promise<Result<T | null, { readonly _tag: string }>>,
    resourceOf: (item: T) => Resource,
  ) => Promise<T | Response>
  /** The items the principal may use or manage, each with whether it manages it, or the refusal. */
  readonly usable: <T>(
    c: Context<AuthorizedEnv>,
    rights: KindRights,
    items: readonly T[],
    resourceOf: (item: T) => Resource,
  ) => Promise<readonly { readonly item: T; readonly manage: boolean }[] | Response>
  /**
   * `null` when the principal may give resource `id` of `kind` the placement, or the refusal: the
   * placement must hold together (`checkPlacement`), and the one placement rule decides who may
   * share at each level (ADR 0040).
   */
  readonly placementRefusal: (
    c: Context<AuthorizedEnv>,
    kind: PlacedKind,
    id: string,
    placement: Placement,
  ) => Promise<Response | null>
}

export function gate(authorization: Authorization, orgs: Pick<OrgStore, 'viewer'>): Gate {
  const may: Gate['may'] = async (c, action, resource) => {
    const decided = await authorization.may(c.var.principal, action, resource)
    return decided.ok ? decided.value : null
  }
  const deny: Gate['deny'] = async (c, action, resource) => {
    const allowed = await may(c, action, resource)
    if (allowed === null) return refuse(c, 'StorageUnavailable')
    return allowed ? null : refuse(c, 'Forbidden')
  }
  const denyOwn: Gate['denyOwn'] = (c, action) =>
    deny(c, action, { kind: 'person', id: c.var.person })

  return {
    may,
    deny,
    denyOwn,
    async managed(c, rights, find, resourceOf) {
      const refused = await denyOwn(c, rights.manage)
      if (refused) return refused
      const found = await find()
      if (!found.ok) return refuse(c, 'StorageUnavailable')
      if (found.value === null) return refuse(c, rights.unknown)
      const resource = resourceOf(found.value)
      const [use, manage] = await Promise.all([
        may(c, rights.use, resource),
        may(c, rights.manage, resource),
      ])
      if (use === null || manage === null) return refuse(c, 'StorageUnavailable')
      if (!use && !manage) return refuse(c, rights.unknown)
      return manage ? found.value : refuse(c, 'Forbidden')
    },
    async usable(c, rights, items, resourceOf) {
      const shown: { item: (typeof items)[number]; manage: boolean }[] = []
      for (const item of items) {
        const resource = resourceOf(item)
        const [use, manage] = await Promise.all([
          may(c, rights.use, resource),
          may(c, rights.manage, resource),
        ])
        if (use === null || manage === null) return refuse(c, 'StorageUnavailable')
        if (use || manage) shown.push({ item, manage })
      }
      return shown
    },
    async placementRefusal(c, kind, id, placement) {
      const viewer = await orgs.viewer(c.var.person)
      if (!viewer.ok) return refuse(c, 'StorageUnavailable')
      const checked = checkPlacement(viewer.value, placement)
      if (!checked.ok)
        return checked.failure._tag === 'NotAMember'
          ? refuse(c, 'NotAMember')
          : refuse(c, 'InvalidRequest', checked.failure._tag)
      const allowed = await may(c, 'resource.place', { kind, id, placement })
      if (allowed === null) return refuse(c, 'StorageUnavailable')
      if (allowed) return null
      const { owner, visibility } = placement
      const reason =
        visibility.level === 'instance' || owner.kind === 'instance'
          ? PLACE_REFUSED.instance
          : visibility.level === 'organization' || owner.kind === 'organization'
            ? PLACE_REFUSED.organization
            : PLACE_REFUSED.owner
      return refuse(c, 'Forbidden', reason)
    },
  }
}
