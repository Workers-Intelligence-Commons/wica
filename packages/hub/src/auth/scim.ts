import { type Context, Hono } from 'hono'
import type { Clock } from './authenticator.ts'
import type { AuthStores, Person } from './port.ts'
import { bearer, sameSecret } from './tokens.ts'

// SCIM 2.0 provisioning of people (RFC 7643, RFC 7644), Users only. A company's directory creates
// a person together with their identity at the company's sign-in method, so that the person's
// first sign-in through SAML, LDAP or OIDC finds them. Removing a user deactivates the person: their
// sessions end, and their API keys and OAuth tokens stop working while they stay deactivated.

export type ScimOptions = {
  /** The bearer token the directory sends, configured on both sides. */
  readonly token: string
  /**
   * The sign-in method whose identities the directory provisions; SCIM's `userName` is the
   * subject that method proves (the SAML NameID, the LDAP username, the OIDC `sub`).
   */
  readonly method: string
}

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User'
const LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse'
const ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error'
const PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp'

type ScimUser = {
  userName?: unknown
  displayName?: unknown
  name?: { formatted?: unknown; givenName?: unknown; familyName?: unknown }
  active?: unknown
}

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

function displayName(user: ScimUser, fallback: string): string {
  const given = text(user.name?.givenName)
  const family = text(user.name?.familyName)
  return (
    text(user.displayName) ??
    text(user.name?.formatted) ??
    ([given, family].filter((part) => part !== null).join(' ') || fallback)
  )
}

const error = (c: Context, status: 400 | 401 | 404 | 409 | 503, detail: string) =>
  c.json({ schemas: [ERROR], status: String(status), detail }, status)

const resource = (c: Context, person: Person, userName: string) => ({
  schemas: [USER],
  id: person.id,
  userName,
  displayName: person.name,
  active: person.deactivatedAt === null,
  meta: {
    resourceType: 'User',
    created: person.createdAt.toISOString(),
    location: new URL(`/scim/v2/Users/${person.id}`, c.req.url).href,
  },
})

export function scimRoutes(stores: AuthStores, now: Clock, options: ScimOptions): Hono {
  const app = new Hono()
  /** The person `id` and the userName the directory gave them, or `null`. */
  async function provisioned(id: string) {
    const person = await stores.people.get(id)
    if (!person.ok) return person
    if (person.value === null) return { ok: true as const, value: null }
    const identities = await stores.people.identities(id)
    if (!identities.ok) return identities
    const identity = identities.value.find((i) => i.provider === options.method)
    if (identity === undefined) return { ok: true as const, value: null }
    return { ok: true as const, value: { person: person.value, userName: identity.subject } }
  }

  /** Sets whether the person is active; a deactivated person loses every way in. */
  async function setActive(personId: string, active: boolean) {
    const changed = await stores.people.setDeactivated(personId, active ? null : now())
    if (!changed.ok || active) return changed
    return stores.sessions.closeAll(personId)
  }

  app.use('*', async (c, next) => {
    const token = bearer(c.req.raw)
    if (token === undefined || !(await sameSecret(token, options.token))) {
      return error(c, 401, 'A valid bearer token was expected.')
    }
    await next()
    c.header('content-type', 'application/scim+json')
  })

  app.get('/Users', async (c) => {
    const listed = await stores.people.byProvider(options.method)
    if (!listed.ok) return error(c, 503, 'Storage unavailable.')
    // The filter directories send before creating a user: `userName eq "..."`.
    const filter = c.req.query('filter')
    const match = filter?.match(/^userName eq "([^"]*)"$/i)
    if (filter !== undefined && !match) return error(c, 400, 'Only `userName eq` is supported.')
    const wanted = listed.value.filter((i) => !match || i.subject === match[1])
    const resources = []
    for (const identity of wanted) {
      const person = await stores.people.get(identity.personId)
      if (!person.ok) return error(c, 503, 'Storage unavailable.')
      if (person.value) resources.push(resource(c, person.value, identity.subject))
    }
    return c.json({
      schemas: [LIST],
      totalResults: resources.length,
      startIndex: 1,
      itemsPerPage: resources.length,
      Resources: resources,
    })
  })

  app.post('/Users', async (c) => {
    const user = (await c.req.json().catch(() => ({}))) as ScimUser
    const userName = text(user.userName)
    if (userName === null) return error(c, 400, 'userName is required.')
    const created = await stores.people.createWithIdentity(
      { id: crypto.randomUUID(), name: displayName(user, userName), at: now() },
      { provider: options.method, subject: userName },
    )
    if (!created.ok) {
      return created.failure._tag === 'IdentityTaken'
        ? error(c, 409, 'A user with this userName exists.')
        : error(c, 503, 'Storage unavailable.')
    }
    if (user.active === false) {
      const deactivated = await setActive(created.value.id, false)
      if (!deactivated.ok) return error(c, 503, 'Storage unavailable.')
    }
    const found = await provisioned(created.value.id)
    if (!found.ok || found.value === null) return error(c, 503, 'Storage unavailable.')
    return c.json(resource(c, found.value.person, userName), 201)
  })

  app.get('/Users/:id', async (c) => {
    const found = await provisioned(c.req.param('id'))
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such user.')
    return c.json(resource(c, found.value.person, found.value.userName))
  })

  app.put('/Users/:id', async (c) => {
    const id = c.req.param('id')
    const found = await provisioned(id)
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such user.')
    const user = (await c.req.json().catch(() => ({}))) as ScimUser
    const renamed = await stores.people.rename(id, displayName(user, found.value.userName))
    if (!renamed.ok) return error(c, 503, 'Storage unavailable.')
    if (typeof user.active === 'boolean') {
      const changed = await setActive(id, user.active)
      if (!changed.ok) return error(c, 503, 'Storage unavailable.')
    }
    const updated = await provisioned(id)
    if (!updated.ok || updated.value === null) return error(c, 503, 'Storage unavailable.')
    return c.json(resource(c, updated.value.person, updated.value.userName))
  })

  // The operations directories send: `active` and the display name, with or without a path.
  app.patch('/Users/:id', async (c) => {
    const id = c.req.param('id')
    const found = await provisioned(id)
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such user.')
    const body = (await c.req.json().catch(() => ({}))) as {
      schemas?: unknown
      Operations?: { op?: unknown; path?: unknown; value?: unknown }[]
    }
    if (!Array.isArray(body.schemas) || !body.schemas.includes(PATCH)) {
      return error(c, 400, 'A PatchOp was expected.')
    }
    for (const operation of body.Operations ?? []) {
      const op = typeof operation.op === 'string' ? operation.op.toLowerCase() : ''
      if (op !== 'replace' && op !== 'add') continue
      const changes: Record<string, unknown> =
        typeof operation.path === 'string'
          ? { [operation.path]: operation.value }
          : ((operation.value ?? {}) as Record<string, unknown>)
      for (const [path, value] of Object.entries(changes)) {
        const active = value === true || value === 'True' || value === 'true'
        const inactive = value === false || value === 'False' || value === 'false'
        if (path === 'active' && (active || inactive)) {
          const changed = await setActive(id, active)
          if (!changed.ok) return error(c, 503, 'Storage unavailable.')
        }
        const name = text(value)
        if (path === 'displayName' && name !== null) {
          const renamed = await stores.people.rename(id, name)
          if (!renamed.ok) return error(c, 503, 'Storage unavailable.')
        }
      }
    }
    const updated = await provisioned(id)
    if (!updated.ok || updated.value === null) return error(c, 503, 'Storage unavailable.')
    return c.json(resource(c, updated.value.person, updated.value.userName))
  })

  app.delete('/Users/:id', async (c) => {
    const id = c.req.param('id')
    const found = await provisioned(id)
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such user.')
    const removed = await setActive(id, false)
    if (!removed.ok) return error(c, 503, 'Storage unavailable.')
    return c.body(null, 204)
  })

  return app
}
