// What a person spent on models this month, read by the person themself, mounted under
// `/api/me/spending`: the meter of the interface shows it on every screen (the wica-interface
// skill, "Costs"). The limits of everyone stay with the administrators (ADR 0005, 0028); this
// route tells a person only their own line, for their own work or for an organization they
// belong to.

import {
  API_ERROR_STATUS,
  type ApiError,
  type ApiErrorTag,
  type OwnSpendingView,
} from '@workers-intelligence-commons/wica-client/api'
import { type Context, Hono } from 'hono'
import type { ContentfulStatusCode } from 'hono/utils/http-status'
import type { Authenticator } from '../auth/port.ts'
import type { Authorization } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { QuotaPath, Quotas } from '../quotas/port.ts'

const refuse = (c: Context, error: ApiErrorTag) =>
  c.json({ error } satisfies ApiError, API_ERROR_STATUS[error] as ContentfulStatusCode)

/** The first day of the month that holds `at`, in UTC: usage limits count by month (ADR 0028). */
const monthOf = (at: Date) => new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), 1))

export function spendingRoutes(options: {
  readonly authenticator: Authenticator
  readonly authorization: Authorization
  readonly orgs: Pick<OrgStore, 'viewer'>
  readonly quotas: Pick<Quotas, 'spending'>
  readonly now: () => Date
}): Hono {
  const app = new Hono()
  app.get('/', async (c) => {
    const found = await options.authenticator.authenticate(c.req.raw)
    if (!found.ok) return refuse(c, 'StorageUnavailable')
    if (found.value === null) return refuse(c, 'Unauthenticated')
    const principal = found.value
    if (principal.kind !== 'person') return refuse(c, 'Forbidden')
    const { personId } = principal
    const allowed = await options.authorization.may(principal, 'settings.manage', {
      kind: 'person',
      id: personId,
    })
    if (!allowed.ok) return refuse(c, 'StorageUnavailable')
    if (!allowed.value) return refuse(c, 'Forbidden')
    // The person's own work, or their work for an organization they belong to.
    const organization = c.req.query('organization')
    let path: QuotaPath = [`person:${personId}`]
    if (organization !== undefined && organization !== '') {
      const viewer = await options.orgs.viewer(personId)
      if (!viewer.ok) return refuse(c, 'StorageUnavailable')
      if (!viewer.value.organizations.has(organization)) return refuse(c, 'UnknownOrganization')
      path = [`organization:${organization}`, `person:${personId}`]
    }
    const at = options.now()
    const read = await options.quotas.spending([path], at)
    if (!read.ok) return refuse(c, 'StorageUnavailable')
    const own = read.value[0]
    return c.json({
      since: monthOf(at).toISOString(),
      spent: own?.used ?? 0,
      limit: own?.limit ?? null,
    } satisfies OwnSpendingView)
  })
  return app
}
