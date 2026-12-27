import { type Context, Hono } from 'hono'
import { type DirectoryGroup, type OrgStore, ROLES, type Role } from '../orgs/port.ts'
import { isOneAddress } from '../email/port.ts'
import type { Clock } from './authenticator.ts'
import type { AuthStores, GroupRole, Person, ScimSetting, ScimUser as KnownUser } from './port.ts'
import { ok } from '../result.ts'
import { bearer, hashToken, sameSecret } from './tokens.ts'

// SCIM 2.0 provisioning of people (RFC 7643, RFC 7644), Users and Groups. A company's directory
// creates people before they come in through its SSO, which then finds them by the identifier the
// directory gives them or by their address. Removing a user deactivates the person: their sessions
// end, and their API keys, OAuth tokens and Wicamarades stop working while they stay deactivated.
// A group the instance's setting maps to a role in an organization gives that role to its members
// (ADR 0020): in such an organization, the directory decides who is a member.

const USER = 'urn:ietf:params:scim:schemas:core:2.0:User'
const LIST = 'urn:ietf:params:scim:api:messages:2.0:ListResponse'
const ERROR = 'urn:ietf:params:scim:api:messages:2.0:Error'
const PATCH = 'urn:ietf:params:scim:api:messages:2.0:PatchOp'

type GivenUser = {
  userName?: unknown
  externalId?: unknown
  emails?: unknown
  displayName?: unknown
  name?: { formatted?: unknown; givenName?: unknown; familyName?: unknown }
  active?: unknown
}

const text = (value: unknown) =>
  typeof value === 'string' && value.trim() !== '' ? value.trim() : null

function displayName(user: GivenUser, fallback: string): string {
  const given = text(user.name?.givenName)
  const family = text(user.name?.familyName)
  return (
    text(user.displayName) ??
    text(user.name?.formatted) ??
    ([given, family].filter((part) => part !== null).join(' ') || fallback)
  )
}

/** The first address of the user, or its `userName` when that is one, as directories often send. */
function emailOf(user: GivenUser, userName: string): string | null {
  const emails = Array.isArray(user.emails)
    ? (user.emails as { value?: unknown; primary?: unknown }[])
    : []
  const given = text((emails.find((it) => it?.primary === true) ?? emails[0])?.value) ?? userName
  return isOneAddress(given) ? given.toLowerCase() : null
}

const error = (c: Context, status: 400 | 401 | 404 | 409 | 503, detail: string) =>
  c.json({ schemas: [ERROR], status: String(status), detail }, status)

type Provisioned = { readonly person: Person; readonly user: KnownUser }

const resource = (c: Context, { person, user }: Provisioned) => ({
  schemas: [USER],
  id: person.id,
  userName: user.userName,
  ...(user.externalId === null ? {} : { externalId: user.externalId }),
  displayName: person.name,
  ...(person.email === null ? {} : { emails: [{ value: person.email, primary: true }] }),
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
  setting: () => ScimSetting | null,
  orgs?: OrgStore,
): Hono {
  const app = new Hono()
  /** The person `id`, when the directory takes care of them. */
  async function provisioned(id: string) {
    const [person, user] = [await stores.people.get(id), await stores.scimUsers.get(id)]
    if (!person.ok) return person
    if (!user.ok) return user
    return ok(
      person.value === null || user.value === null
        ? null
        : { person: person.value, user: user.value },
    )
  }

  /** Sets whether the person is active; a deactivated person loses every way in. */
  async function setActive(person: Person, active: boolean) {
    // What the SSO took away, the person gets back by coming in through it.
    if (active)
      return person.deactivatedBy === 'scim'
        ? stores.people.setDeactivated(person.id, null)
        : ok(true)
    const changed = await stores.people.setDeactivated(person.id, { at: now(), by: 'scim' })
    return changed.ok ? stores.sessions.closeAll(person.id) : changed
  }

  /** The new values of `user` that Wica keeps, or why they cannot be. */
  async function change(
    { person, user }: Provisioned,
    given: { userName?: string; externalId?: string | null; email?: string | null },
  ): Promise<'taken' | 'failed' | null> {
    const put = await stores.scimUsers.put({
      personId: person.id,
      userName: given.userName ?? user.userName,
      externalId: given.externalId === undefined ? user.externalId : given.externalId,
    })
    if (!put.ok) return 'failed'
    if (!put.value) return 'taken'
    // An address fills an empty one and never replaces it: the person may have chosen another.
    if (person.email === null && given.email) {
      const set = await stores.people.setEmail(person.id, given.email)
      if (!set.ok && set.failure._tag !== 'EmailTaken') return 'failed'
    }
    return null
  }

  app.use('*', async (c, next) => {
    const token = bearer(c.req.raw)
    const kept = setting()
    if (kept === null) return error(c, 404, 'This Wica takes no directory.')
    if (token === undefined || !(await sameSecret(await hashToken(token), kept.tokenHash))) {
      return error(c, 401, 'A valid bearer token was expected.')
    }
    await next()
    c.header('content-type', 'application/scim+json')
  })

  app.get('/Users', async (c) => {
    // The filter directories send before creating a user: `userName eq "..."`.
    const filter = c.req.query('filter')
    const match = filter?.match(/^userName eq "([^"]*)"$/i)
    if (filter !== undefined && !match) return error(c, 400, 'Only `userName eq` is supported.')
    const listed = await stores.scimUsers.list(match?.[1])
    if (!listed.ok) return error(c, 503, 'Storage unavailable.')
    const resources = []
    for (const user of listed.value) {
      const person = await stores.people.get(user.personId)
      if (!person.ok) return error(c, 503, 'Storage unavailable.')
      if (person.value) resources.push(resource(c, { person: person.value, user }))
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
    const user = (await c.req.json().catch(() => ({}))) as GivenUser
    const userName = text(user.userName)
    if (userName === null) return error(c, 400, 'userName is required.')
    const email = emailOf(user, userName)
    const named = await stores.scimUsers.list(userName)
    const owner = email === null ? ok(null) : await stores.people.byEmail(email)
    if (!named.ok || !owner.ok) return error(c, 503, 'Storage unavailable.')
    if (named.value.length > 0) return error(c, 409, 'A user with this userName exists.')
    // Someone who had an account before the directory took care of them keeps it.
    let id = owner.value
    if (id !== null) {
      const already = await stores.scimUsers.get(id)
      if (!already.ok) return error(c, 503, 'Storage unavailable.')
      if (already.value !== null) return error(c, 409, 'Another user has this email address.')
    } else {
      id = crypto.randomUUID()
      const created = await stores.people.create({
        id,
        name: displayName(user, userName),
        email,
        at: now(),
      })
      if (!created.ok)
        return created.failure._tag === 'EmailTaken'
          ? error(c, 409, 'Another user has this email address.')
          : error(c, 503, 'Storage unavailable.')
    }
    const put = await stores.scimUsers.put({
      personId: id,
      userName,
      externalId: text(user.externalId),
    })
    if (!put.ok || !put.value) {
      // The person made above is nobody's yet.
      if (owner.value === null) await stores.people.erase(id)
      return put.ok
        ? error(c, 409, 'A user with this userName exists.')
        : error(c, 503, 'Storage unavailable.')
    }
    const made = await provisioned(id)
    if (!made.ok || made.value === null) return error(c, 503, 'Storage unavailable.')
    const active = await setActive(made.value.person, user.active !== false)
    const found = active.ok ? await provisioned(id) : active
    if (!found.ok || found.value === null) return error(c, 503, 'Storage unavailable.')
    return c.json(resource(c, found.value), 201)
  })

  app.get('/Users/:id', async (c) => {
    const found = await provisioned(c.req.param('id'))
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such user.')
    return c.json(resource(c, found.value))
  })

  app.put('/Users/:id', async (c) => {
    const id = c.req.param('id')
    const found = await provisioned(id)
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such user.')
    const user = (await c.req.json().catch(() => ({}))) as GivenUser
    const userName = text(user.userName) ?? found.value.user.userName
    const changed = await change(found.value, {
      userName,
      externalId: text(user.externalId),
      email: emailOf(user, userName),
    })
    if (changed === 'taken') return error(c, 409, 'A user with this userName exists.')
    const renamed = await stores.people.rename(id, displayName(user, userName))
    if (changed === 'failed' || !renamed.ok) return error(c, 503, 'Storage unavailable.')
    if (typeof user.active === 'boolean') {
      const set = await setActive(found.value.person, user.active)
      if (!set.ok) return error(c, 503, 'Storage unavailable.')
    }
    const updated = await provisioned(id)
    if (!updated.ok || updated.value === null) return error(c, 503, 'Storage unavailable.')
    return c.json(resource(c, updated.value))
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
          const changed = await setActive(found.value.person, active)
          if (!changed.ok) return error(c, 503, 'Storage unavailable.')
        }
        const name = text(value)
        if ((path === 'userName' && name !== null) || path === 'externalId') {
          const latest = await provisioned(id)
          if (!latest.ok || latest.value === null) return error(c, 503, 'Storage unavailable.')
          const changed = await change(
            latest.value,
            path === 'externalId' ? { externalId: name } : { userName: name as string },
          )
          if (changed === 'taken') return error(c, 409, 'A user with this userName exists.')
          if (changed === 'failed') return error(c, 503, 'Storage unavailable.')
        }
        if (path === 'displayName' && name !== null) {
          const renamed = await stores.people.rename(id, name)
          if (!renamed.ok) return error(c, 503, 'Storage unavailable.')
        }
      }
    }
    const updated = await provisioned(id)
    if (!updated.ok || updated.value === null) return error(c, 503, 'Storage unavailable.')
    return c.json(resource(c, updated.value))
  })

  if (orgs) groupRoutes(app, orgs, now, () => setting()?.groups ?? {})

  app.delete('/Users/:id', async (c) => {
    const id = c.req.param('id')
    const found = await provisioned(id)
    if (!found.ok) return error(c, 503, 'Storage unavailable.')
    if (found.value === null) return error(c, 404, 'No such user.')
    const removed = await setActive(found.value.person, false)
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
  roles: () => Readonly<Record<string, GroupRole>>,
): void {
  /** Sets the role of each person in each mapped organization from the groups they are in. */
  async function settle(people: Iterable<string>): Promise<boolean> {
    const mapping = roles()
    const organizations = [...new Set(Object.values(mapping).map((m) => m.organization))]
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
        const given = groups.value
          .map((g) => mapping[g.name])
          .filter((m) => m !== undefined && m.organization === organization)
          .map((m) => m!.role)
          .toSorted((a, b) => rank(a) - rank(b))
        const role = given[0]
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
