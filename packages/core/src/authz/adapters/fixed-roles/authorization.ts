// Authorization with the fixed roles of ADR 0020: owner, admin, member and viewer, each a set of
// actions, given to a person within an organization. A resource's owner and visibility (ADR 0004)
// say whose roles count on it, and the one placement rule of ADR 0040 says who may share at each
// level. An agent acts with its person's rights and the resources its person gave it (ADR 0056), and a
// guest with a guest's. Custom roles or a relationship-based engine would be another adapter of the same
// port.

import { AGENTS_RIGHT } from '@workers-intelligence-commons/wica-client/api'
import { ALL_RIGHTS, type Right } from '../../../auth/port.ts'
import type { OrgStore, Placement, Role, Viewer } from '../../../orgs/port.ts'
import { fail, ok, type Result } from '../../../result.ts'
import {
  ACTIONS,
  type Action,
  type Authorization,
  type AuthorizationFailure,
  type GrantedKind,
  givesAny,
  grantsGive,
  isGuest,
  type Principal,
  type Resource,
} from '../../port.ts'

const VIEWER: readonly Action[] = ['conversation.see', 'organization.see', 'note.read']
const MEMBER: readonly Action[] = [
  ...VIEWER,
  'note.write',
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

/** Messages a guest may send a day when the instance sets nothing else (ADR 0016). */
export const GUEST_DAILY_MESSAGES = 20

/**
 * What a credential's rights allow. `wica` allows everything; `agents`, the right of API keys and
 * OAuth tokens for the API, allows everything but pairing machines and administration; any other
 * right allows the action of the same name, as an agent's rights do.
 */
function rightsAllow(rights: readonly Right[], action: Action): boolean {
  if (rights.includes(ALL_RIGHTS)) return true
  if (rights.includes(AGENTS_RIGHT) && OWN.has(action) && action !== 'machine.manage') return true
  return rights.includes(action)
}

/** The narrower of a role and member: sharing with an organization never makes anyone admin. */
const usingRole = (role: Role): Role => (role === 'viewer' ? 'viewer' : 'member')

/** The actions `viewer` has on a resource at `placement`. */
function actionsOn(viewer: Viewer, placement: Placement): Set<Action> {
  const granted = new Set<Action>()
  const add = (actions: ReadonlySet<Action>) => actions.forEach((a) => granted.add(a))
  const admin = viewer.instanceAdmin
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
  // Placing is decided by the placement rule alone.
  granted.delete('resource.place')
  return granted
}

/**
 * What `granted` leaves a person on a resource made for an organization where they are a viewer
 * (ADR 0040): what a viewer does there, which is reading. They made it when they were a member,
 * and it is theirs again when they become one again.
 */
function whereViewing(viewer: Viewer, madeFor: string | undefined, granted: Set<Action>) {
  if (madeFor === undefined || viewer.organizations.get(madeFor) !== 'viewer') return granted
  return new Set([...granted].filter((a) => ROLE_ACTIONS.viewer.has(a)))
}

/** Whether `viewer` administers the organization: its admins and owners, and the instance's. */
const administers = (viewer: Viewer, organizationId: string): boolean =>
  viewer.instanceAdmin ||
  (viewer.organizations.get(organizationId) !== undefined &&
    ROLE_ACTIONS[viewer.organizations.get(organizationId) as Role].has('organization.administer'))

/**
 * The one placement rule (ADR 0040), the same for every kind of resource: a person places what is
 * theirs; what an organization owns, or what is shared with an organization, needs an admin or an
 * owner of that organization; what the instance owns, or what is shared with everyone on it, needs
 * an administrator of the instance.
 */
function mayPlace(viewer: Viewer, placement: Placement): boolean {
  const { owner, visibility } = placement
  const ownerHeld =
    owner.kind === 'person'
      ? owner.personId === viewer.personId
      : owner.kind === 'organization'
        ? administers(viewer, owner.organizationId)
        : viewer.instanceAdmin
  if (!ownerHeld) return false
  switch (visibility.level) {
    case 'private':
      return true
    case 'organization':
      return administers(viewer, visibility.organizationId)
    case 'instance':
      return viewer.instanceAdmin
  }
}

/**
 * What a guest may do, as the rules of a person without an account: start, see and talk to its own
 * conversations, which never have an agent since a guest creates none, on the instance's model.
 */
function guestMay(personId: string, action: Action, resource: Resource): boolean {
  switch (resource.kind) {
    case 'person':
      return (
        resource.id === personId &&
        (action === 'conversation.start' || action === 'conversation.see')
      )
    case 'conversation': {
      const { owner } = resource.placement
      return (
        owner.kind === 'person' &&
        owner.personId === personId &&
        (action === 'conversation.see' || action === 'conversation.talk')
      )
    }
    case 'model':
      return action === 'model.use' && resource.placement.owner.kind === 'instance'
    default:
      return false
  }
}

/**
 * The kind of grant an agent needs to use or manage a resource, if any. Where a resource is placed
 * is asked of it as it would be, before it exists too, so the one who places it was asked whether
 * it manages it first.
 */
const grantOf = (action: Action, resource: Resource): GrantedKind | null => {
  if (action === 'resource.place') return null
  switch (resource.kind) {
    case 'connector':
    case 'machine':
    case 'skill':
    case 'model':
      return resource.kind
    default:
      return null
  }
}

export type FixedRolesOptions = {
  /** The roles of each person, and whether they administer the instance. */
  readonly orgs: Pick<OrgStore, 'viewer'>
  /**
   * Whether the directory deactivated the person. A deactivated person may do nothing, and
   * neither may their agents, even those a timer, a webhook or a Connector wakes.
   */
  readonly deactivated: (
    personId: string,
  ) => Promise<Result<boolean, { readonly _tag: string; readonly cause: unknown }>>
  /** The clock that ends what an agent was given until a moment; the system's when absent. */
  readonly now?: () => Date
  /** Messages a guest may send a day now; `GUEST_DAILY_MESSAGES` when absent. */
  readonly guestDailyMessages?: () => number
}

const unavailable = (cause: unknown) =>
  fail<AuthorizationFailure>({ _tag: 'RightsUnavailable', cause })

export function fixedRolesAuthorization(options: FixedRolesOptions): Authorization {
  const now = options.now ?? (() => new Date())
  async function personMay(
    personId: string,
    action: Action,
    resource: Resource,
  ): Promise<Result<boolean, AuthorizationFailure>> {
    const found = await options.orgs.viewer(personId)
    if (!found.ok)
      return unavailable('cause' in found.failure ? found.failure.cause : found.failure)
    const viewer = found.value
    switch (resource.kind) {
      case 'instance':
        // The instance's administrators do everything at its level, such as creating what it owns.
        return ok(viewer.instanceAdmin)
      case 'organization': {
        if (viewer.instanceAdmin) return ok(true)
        const role = viewer.organizations.get(resource.id)
        return ok(role !== undefined && ROLE_ACTIONS[role].has(action))
      }
      case 'person':
        return ok(resource.id === personId && OWN.has(action))
      default:
        if (action === 'resource.place')
          return ok(resource.kind !== 'conversation' && mayPlace(viewer, resource.placement))
        return ok(
          whereViewing(viewer, resource.madeFor, actionsOn(viewer, resource.placement)).has(action),
        )
    }
  }

  return {
    async may(principal: Principal, action, resource) {
      // A principal holds no more than its own rights: a credential's, or an agent's.
      if (!rightsAllow(principal.rights, action)) return ok(false)
      // An agent uses only the resources its person gave it.
      if (principal.kind === 'agent') {
        const kind = grantOf(action, resource)
        if (
          kind !== null &&
          !grantsGive(principal.grants, kind, (resource as { id: string }).id, now())
        )
          return ok(false)
        // What is asked on the person is about their machines as a whole.
        const onMachines = action === 'machine.use' || action === 'machine.manage'
        if (
          onMachines &&
          resource.kind === 'person' &&
          !givesAny(principal.grants, 'machine', now())
        )
          return ok(false)
      }
      const { personId } = principal
      const gone = await options.deactivated(personId)
      if (!gone.ok) return unavailable(gone.failure.cause)
      if (gone.value) return ok(false)
      if (isGuest(personId)) return ok(guestMay(personId, action, resource))
      return personMay(personId, action, resource)
    },
    limits(principal) {
      return {
        dailyMessages: isGuest(principal.personId)
          ? (options.guestDailyMessages?.() ?? GUEST_DAILY_MESSAGES)
          : null,
      }
    },
  }
}
