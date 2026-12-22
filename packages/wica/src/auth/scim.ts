import { type Context, Hono } from 'hono'
import { type DirectoryGroup, type OrgStore, ROLES, type Role } from '../orgs/port.ts'
import type { Clock } from './authenticator.ts'
import type { AuthStores, Person } from './port.ts'
import { bearer, sameSecret } from './tokens.ts'

// SCIM 2.0 provisioning of people (RFC 7643, RFC 7644), Users and Groups. A company's directory
// creates a person together with their identity at the company's sign-in method, so that the
// person's first sign-in through SAML, LDAP or OIDC finds them. Removing a user deactivates the
// person: their sessions end, and their API keys and OAuth tokens stop working while they stay
// deactivated. A group the instance's setting maps to a role in an organization gives that role to
// its members (ADR 0020): in such an organization, the directory decides who is a member.

export type ScimOptions = {
  /** The bearer token the directory sends, configured on both sides. */
  readonly token: string
  /**
   * The sign-in method whose identities the directory provisions; SCIM's `userName` is the
   * subject that method proves (the SAML NameID, the LDAP username, the OIDC `sub`).
   */
  readonly method: string
  /**
   * The role each group gives, by the group's display name, in an organization created on first
   * use. A person in several groups of one organization takes the widest role. Absent, groups are
   * kept and give no role.
   */
  readonly groups?: Readonly<Record<string, GroupRole>>
}

/** The role a group of the directory gives its members in an organization. */
export type GroupRole = { readonly organization: string; readonly role: Role }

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

export function scimRoutes(
  stores: AuthStores,
  now: Clock,
  options: ScimOptions,
  orgs?: OrgStore,
): Hono {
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

  if (orgs) groupRoutes(app, orgs, now, options.groups ?? {})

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

const GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group'

type ScimGroup = { displayName?: unknown; members?: unknown }

/** The person ids of a SCIM `members` value, `[{ value }]`; `null` when malformed. */
function memberIds(value: unknown): string[] | null {
  if (value === undefined) return []
  if (!Array.isArray(value)) return null
  const ids = value.map((m) =>
    typeof m === 'object' && m !== null ? text((m as { value?: unknown }).value) : null,
  )
  return ids.every((id) => id !== null) ? (ids as string[]) : null
}

const groupResource = (c: Context, group: DirectoryGroup) => ({
  schemas: [GROUP],
  id: group.id,
  displayName: group.name,
  members: group.members.map((value) => ({ value })),
  meta: {
    resourceType: 'Group',
    location: new URL(`/scim/v2/Groups/${group.id}`, c.req.url).href,
  },
})

/** Ranks of the roles, the widest first, as `ROLES` lists them. */
const rank = (role: Role) => ROLES.indexOf(role)

/**
 * The directory's groups, and the roles they give: after each change, the roles of the people the
 * change touched are set again from all their groups.
 */
function groupRoutes(
  app: Hono,
  orgs: OrgStore,
  now: Clock,
  mapping: Readonly<Record<string, GroupRole>>,
): void {
  const organizations = [...new Set(Object.values(mapping).map((m) => m.organization))]

  /** Sets the role of each person in each mapped organization from the groups they are in. */
  async function settle(people: Iterable<string>): Promise<boolean> {
    for (const organization of organizations) {
      const found = await orgs.organization(organization)
      if (!found.ok) return false
      if (found.value === null) {
        const created = await orgs.createOrganization({
          id: organization,
          name: organization,
          createdAt: now(),
        })
        if (!created.ok && created.failure._tag !== 'OrganizationExists') return false
      }
    }
    for (const personId of people) {
      const groups = await orgs.groupsOf(personId)
      if (!groups.ok) return false
      for (const organization of organizations) {
        const roles = groups.value
          .map((g) => mapping[g.name])
          .filter((m) => m !== undefined && m.organization === organization)
          .map((m) => m!.role)
          .toSorted((a, b) => rank(a) - rank(b))
        const role = roles[0]
        // A role the directory confirms changes nothing, so it ends no temporary one (ADR 0056).
        const lasting = await orgs.lastingRole(organization, personId)
        if (lasting.ok && lasting.value === (role ?? null)) continue
        const changed =
          role === undefined
            ? await orgs.removeMember(organization, personId)
            : await orgs.setMember(organization, { personId, role })
        // The directory cannot take away an organization's last owner: they stay its owner until
        // it has another.
        if (!changed.ok && changed.failure._tag !== 'LastOwner') return false
      }
    }
    return true
  }

  /** Answers with the group after settling the roles of `touched`. */
  async function answer(
    c: Context,
    group: DirectoryGroup,
    touched: Iterable<string>,
    status: 200 | 201 = 200,
  ) {
    if (!(await settle(touched))) return error(c, 503, 'Storage unavailable.')
    return c.json(groupResource(c, group), status)
  }

  app.get('/Groups', async (c) => {
    const listed = await orgs.groups()
    if (!listed.ok) return error(c, 503, 'Storage unavailable.')
    // The filter directories send before creating a group: `displayName eq "..."`.
    const filter = c.req.query('filter')
    const match = filter?.match(/^displayName eq "([^"]*)"$/i)
    if (filter !== undefined && !match) return error(c, 400, 'Only `displayName eq` is supported.')
    const resources = listed.value
      .filter((g) => !match || g.name === match[1])
      .map((g) => groupResource(c, g))
    return c.json({
      schemas: [LIST],
      totalResults: resources.length,
      startIndex: 1,
      itemsPerPage: resources.length,
      Resources: resources,
    })
  })

  app.post('/Groups', async (c) => {
    const given = (await c.req.json().catch(() => ({}))) as ScimGroup
    const name = text(given.displayName)
    const members = memberIds(given.members)
    if (name === null || members === null) return error(c, 400, 'displayName is required.')
    const put = await orgs.putGroup({ id: crypto.randomUUID(), name, members })
    if (!put.ok) return error(c, 503, 'Storage unavailable.')
    return answer(c, put.value, put.value.members, 201)
  })

  app.get('/Groups/:id', async (c) => {
    const found = await orgs.group(c.req.param('id'))
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such group.')
    return c.json(groupResource(c, found.value))
  })

  app.put('/Groups/:id', async (c) => {
    const found = await orgs.group(c.req.param('id'))
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such group.')
    const given = (await c.req.json().catch(() => ({}))) as ScimGroup
    const name = text(given.displayName) ?? found.value.name
    const members = memberIds(given.members)
    if (members === null) return error(c, 400, 'members must be a list of { value }.')
    const put = await orgs.putGroup({ id: found.value.id, name, members })
    if (!put.ok) return error(c, 503, 'Storage unavailable.')
    return answer(c, put.value, [...found.value.members, ...put.value.members])
  })

  // The operations directories send: members added and removed, and the display name replaced.
  app.patch('/Groups/:id', async (c) => {
    const found = await orgs.group(c.req.param('id'))
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such group.')
    const body = (await c.req.json().catch(() => ({}))) as {
      schemas?: unknown
      Operations?: { op?: unknown; path?: unknown; value?: unknown }[]
    }
    if (!Array.isArray(body.schemas) || !body.schemas.includes(PATCH))
      return error(c, 400, 'A PatchOp was expected.')
    let group = found.value
    const touched = new Set(group.members)
    for (const operation of body.Operations ?? []) {
      const op = typeof operation.op === 'string' ? operation.op.toLowerCase() : ''
      const path = typeof operation.path === 'string' ? operation.path : ''
      // `members[value eq "id"]` names one member to remove.
      const one = path.match(/^members\[value eq "([^"]*)"\]$/i)
      let add: string[] = []
      let remove: string[] = []
      let name: string | null = null
      if (one && op === 'remove') remove = [one[1]!]
      else if (path === 'members' || path === '') {
        const value =
          path === '' && typeof operation.value === 'object' && operation.value !== null
            ? (operation.value as ScimGroup)
            : { members: operation.value }
        if (path === '') name = text(value.displayName)
        const ids = memberIds(value.members)
        if (ids === null) return error(c, 400, 'members must be a list of { value }.')
        if (op === 'add') add = ids
        else if (op === 'remove')
          remove = path === 'members' && ids.length === 0 ? [...group.members] : ids
        else if (op === 'replace' && value.members !== undefined) {
          add = ids
          remove = group.members.filter((m) => !ids.includes(m))
        }
      } else if (path === 'displayName' && op !== 'remove') name = text(operation.value)
      if (name !== null) {
        const renamed = await orgs.putGroup({ ...group, name })
        if (!renamed.ok) return error(c, 503, 'Storage unavailable.')
        group = renamed.value
      }
      if (add.length > 0 || remove.length > 0) {
        const changed = await orgs.changeGroupMembers(group.id, add, remove)
        if (!changed.ok || changed.value === null) return error(c, 503, 'Storage unavailable.')
        group = changed.value
      }
      for (const id of [...add, ...remove]) touched.add(id)
    }
    return answer(c, group, touched)
  })

  app.delete('/Groups/:id', async (c) => {
    const found = await orgs.group(c.req.param('id'))
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such group.')
    const removed = await orgs.removeGroup(found.value.id)
    if (!removed.ok || !(await settle(found.value.members)))
      return error(c, 503, 'Storage unavailable.')
    return c.body(null, 204)
  })
}
