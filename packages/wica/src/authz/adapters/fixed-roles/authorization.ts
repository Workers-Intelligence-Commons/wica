// Authorization with the fixed roles of ADR 0020: owner, admin, member and viewer, each a set of
// actions, given to a person within an organization. A resource's owner and visibility (ADR 0004)
// say whose roles count on it. Custom roles or a relationship-based engine would be another
// adapter of the same port.

import { AGENTS_RIGHT } from '@workers-intelligence-commons/wica-client/api'
import { ALL_RIGHTS, type Right } from '../../../auth/port.ts'
import type { OrgStore, Placement, Role, Viewer } from '../../../orgs/port.ts'
import { fail, ok, type Result } from '../../../result.ts'
import {
  ACTIONS,
  type Action,
  type Authorization,
  type AuthorizationFailure,
  guestOwnerId,
  type Principal,
  type Resource,
} from '../../port.ts'

const VIEWER: readonly Action[] = ['conversation.see', 'organization.see']
const MEMBER: readonly Action[] = [
  ...VIEWER,
  'conversation.talk',
  'conversation.start',
  'agent.tools',
  'agent.create',
  'machine.use',
  'connector.use',
  'skill.use',
  'secret.use',
  'model.use',
]
const ADMIN: readonly Action[] = [
  ...MEMBER,
  'conversation.manage',
  'agent.manage',
  'machine.manage',
  'connector.manage',
  'skill.manage',
  'secret.manage',
  'model.manage',
  'organization.administer',
  'quota.set',
]

/** What each role may do within its organization. */
export const ROLE_ACTIONS: Readonly<Record<Role, ReadonlySet<Action>>> = {
  viewer: new Set(VIEWER),
  member: new Set(MEMBER),
  admin: new Set(ADMIN),
  owner: new Set([...ADMIN, 'organization.own']),
}

/** The actions that administer an organization or the instance, never a person's own. */
const ADMINISTRATION: ReadonlySet<Action> = new Set([
  'organization.see',
  'organization.administer',
  'organization.own',
  'quota.set',
  'instance.administer',
])

/** What a person may do with what is theirs: everything but administration and others' settings. */
const OWN: ReadonlySet<Action> = new Set(ACTIONS.filter((a) => !ADMINISTRATION.has(a)))

/** What an instance's admin may do with what the instance owns. */
const EVERYTHING: ReadonlySet<Action> = new Set(ACTIONS)

/**
 * What a credential's rights allow. `wica` allows everything; `agents`, the right of API keys and
 * OAuth tokens for the API, allows everything but pairing machines and administration; any other
 * right allows the action of the same name.
 */
function rightsAllow(rights: readonly Right[], action: Action): boolean {
  if (rights.includes(ALL_RIGHTS)) return true
  if (rights.includes(AGENTS_RIGHT) && OWN.has(action) && action !== 'machine.manage') return true
  return rights.includes(action)
}

/** The narrower of a role and member: sharing with an organization never makes anyone admin. */
const usingRole = (role: Role): Role => (role === 'viewer' ? 'viewer' : 'member')

/** The actions `viewer` has on a resource at `placement`. */
function actionsOn(viewer: Viewer, admin: boolean, placement: Placement): Set<Action> {
  const granted = new Set<Action>()
  const add = (actions: ReadonlySet<Action>) => actions.forEach((a) => granted.add(a))
  const { owner, visibility } = placement
  switch (owner.kind) {
    case 'person':
      if (owner.personId === viewer.personId) add(OWN)
      break
    case 'organization': {
      const role = viewer.organizations.get(owner.organizationId)
      if (role) add(ROLE_ACTIONS[role])
      if (admin) add(EVERYTHING)
      break
    }
    case 'instance':
      if (admin) add(EVERYTHING)
      break
  }
  switch (visibility.level) {
    case 'private':
      break
    case 'organization': {
      const role = viewer.organizations.get(visibility.organizationId)
      if (role) add(ROLE_ACTIONS[usingRole(role)])
      break
    }
    case 'instance':
      add(ROLE_ACTIONS.member)
      break
  }
  return granted
}

/** Whether a resource's answer can depend on the person being an admin of the instance. */
const needsAdmin = (action: Action, resource: Resource) =>
  action === 'instance.administer' ||
  resource.kind === 'organization' ||
  ('placement' in resource && resource.placement.owner.kind !== 'person')

/**
 * What a guest may do: start, see and talk to its own conversations, which never have an agent
 * since a guest creates none, on the instance's model.
 */
function guestMay(guestId: string, action: Action, resource: Resource): boolean {
  const own = guestOwnerId(guestId)
  switch (resource.kind) {
    case 'person':
      return (
        resource.id === own && (action === 'conversation.start' || action === 'conversation.see')
      )
    case 'conversation': {
      const { owner } = resource.placement
      return (
        owner.kind === 'person' &&
        owner.personId === own &&
        (action === 'conversation.see' || action === 'conversation.talk')
      )
    }
    case 'model':
      return action === 'model.use' && resource.placement.owner.kind === 'instance'
    default:
      return false
  }
}

export type FixedRolesOptions = {
  /** The roles of each person, and whether the API made them an admin of the instance. */
  readonly orgs: Pick<OrgStore, 'viewer'>
  /**
   * Whether the directory deactivated the person. A deactivated person may do nothing, and
   * neither may their agents, even those a timer, a webhook or a Connector wakes.
   */
  readonly deactivated: (
    personId: string,
  ) => Promise<Result<boolean, { readonly _tag: string; readonly cause: unknown }>>
  /**
   * Whether the instance's setting names the person among its first admins; absent, it names
   * none.
   */
  readonly firstAdmin?: (
    personId: string,
  ) => Promise<Result<boolean, { readonly _tag: string; readonly cause: unknown }>>
}

const unavailable = (cause: unknown) =>
  fail<AuthorizationFailure>({ _tag: 'RightsUnavailable', cause })

export function fixedRolesAuthorization(options: FixedRolesOptions): Authorization {
  async function personMay(
    personId: string,
    action: Action,
    resource: Resource,
  ): Promise<Result<boolean, AuthorizationFailure>> {
    const found = await options.orgs.viewer(personId)
    if (!found.ok)
      return unavailable('cause' in found.failure ? found.failure.cause : found.failure)
    const viewer = found.value
    let admin = viewer.instanceAdmin
    if (!admin && options.firstAdmin && needsAdmin(action, resource)) {
      const first = await options.firstAdmin(personId)
      if (!first.ok) return unavailable(first.failure.cause)
      admin = first.value
    }
    switch (resource.kind) {
      case 'instance':
        return ok(action === 'instance.administer' && admin)
      case 'organization': {
        if (admin) return ok(true)
        const role = viewer.organizations.get(resource.id)
        return ok(role !== undefined && ROLE_ACTIONS[role].has(action))
      }
      case 'person':
        return ok(resource.id === personId && OWN.has(action))
      default:
        return ok(actionsOn(viewer, admin, resource.placement).has(action))
    }
  }

  return {
    async may(principal: Principal, action, resource) {
      switch (principal.kind) {
        case 'guest':
          return ok(guestMay(principal.guestId, action, resource))
        case 'person':
        case 'agent':
          // An agent holds no more than its own rights and no more than its person.
          if (!rightsAllow(principal.rights, action)) return ok(false)
          {
            const gone = await options.deactivated(principal.personId)
            if (!gone.ok) return unavailable(gone.failure.cause)
            if (gone.value) return ok(false)
          }
          return personMay(principal.personId, action, resource)
      }
    },
  }
}
