// What every route of Wica's HTTP API shares (ADR 0040): who a request acts as, how a refusal is
// answered, and how the API names an owner and a visibility.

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
import type { Owner } from '../orgs/port.ts'
import type { Action } from './actions.ts'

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
  readonly see: Action
  readonly use: Action
  readonly manage: Action
  readonly unknown: ApiErrorTag
}
