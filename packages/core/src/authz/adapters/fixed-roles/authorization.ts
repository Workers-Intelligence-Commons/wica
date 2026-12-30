// Authorization with the fixed roles of ADR 0020: owner, admin, member and viewer, each a set of
// actions, given to a person within an organization. A resource's owner and visibility (ADR 0004)
// say whose roles count on it, and the one placement rule of ADR 0040 says who may share at each
// level. An agent acts with its person's rights and the resources its person gave it (ADR 0056), and a
// guest with a guest's. Custom roles or a relationship-based engine would be another adapter of the same
// port.

import { AGENTS_RIGHT } from '@workers-intelligence-commons/wica-client/api'
import { ALL_RIGHTS, type Right } from '../../../auth/port.ts'
import { ACCESS_LEVELS, type AccessLevel, type SharedKind } from '../../../access-rows.ts'
import type { OrgStore, Placement, Role, Viewer } from '../../../orgs/port.ts'
import { fail, ok, type Result } from '../../../result.ts'
import {
  ACTIONS,
  type AccessStore,
  asPerson,
  askersIn,
  UNKNOWN_ASKER,
  type Action,
  type Authorization,
  type AuthorizationFailure,
  type GrantedKind,
  givesAny,
  grantsGive,
  levelFor,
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
  'machine.see',
  'machine.use',
  'connector.see',
  'connector.use',
  'skill.see',
  'skill.use',
  'secret.use',
  'model.see',
  'model.use',
]
const ADMIN: readonly Action[] = [
  ...MEMBER,
  'access.manage',
  'conversation.approve',
  'conversation.erase',
  'conversation.manage',
  'agent.manage',
  'machine.manage',
  'connector.manage',
  'skill.manage',
  'secret.manage',
  'model.manage',
  'resource.erase',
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

/**
 * What each level of access gives on a thing shared with someone (ADR 0082), beside what the level
 * before it gives. An action on another kind of thing than the one shared is never asked of it.
 */
const LEVEL_ACTIONS: Readonly<Record<AccessLevel, readonly Action[]>> = {
  see: [
    'conversation.see',
    'note.read',
    'machine.see',
    'connector.see',
    'skill.see',
    'model.see',
    'folder.see',
    'bank.see',
  ],
  use: [
    'folder.write',
    'conversation.talk',
    'machine.use',
    'connector.use',
    'skill.use',
    'model.use',
    'secret.use',
    // Whoever has a bank spends from it. Everything else about it stays with whose key pays.
    'bank.use',
  ],
  manage: [
    'access.manage',
    'conversation.approve',
    'conversation.manage',
    'agent.manage',
    'note.write',
    'machine.manage',
    'connector.manage',
    'skill.manage',
    'model.manage',
  ],
}

/** The actions of `level` and of those before it. */
const upTo = (level: AccessLevel): readonly Action[] =>
  ACCESS_LEVELS.slice(0, ACCESS_LEVELS.indexOf(level) + 1).flatMap((it) => LEVEL_ACTIONS[it])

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
  // Who may use a thing sees it, and who may talk answers what an agent asks.
  return rights.includes(action) || (IMPLIED_BY[action] ?? []).some((it) => rights.includes(it))
}

/** The rights that give an action no credential names by itself, so that those made before it keep it. */
const IMPLIED_BY: Partial<Record<Action, readonly Action[]>> = {
  'conversation.approve': ['conversation.talk'],
  'conversation.erase': ['conversation.manage'],
  'resource.erase': ['machine.manage', 'connector.manage', 'skill.manage'],
  'machine.see': ['machine.use', 'machine.manage'],
  'connector.see': ['connector.use', 'connector.manage'],
  'skill.see': ['skill.use', 'skill.manage'],
  'model.see': ['model.use', 'model.manage'],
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
 * What a guest may do beside what is shared with them, as the rules of a person without an account:
 * see what is around them, and see and talk to the conversations a guest once had of their own, on
 * the instance's model. They start none (ADR 0085).
 */
function guestMay(personId: string, action: Action, resource: Resource): boolean {
  switch (resource.kind) {
    case 'person':
      return resource.id === personId && action === 'conversation.see'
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

/** Whether the resource is the person as a whole, or a conversation of theirs that they pay. */
const isTheirs = (personId: string, resource: Resource): boolean =>
  resource.kind === 'person'
    ? resource.id === personId
    : resource.kind === 'conversation' &&
      resource.madeFor === undefined &&
      resource.placement.owner.kind === 'person' &&
      resource.placement.owner.personId === personId

const SHARED_ACTIONS: ReadonlySet<Action> = new Set(upTo('manage'))

/** What a thing is shared as, or `null`: a quick question is shared with nobody. */
const sharedAs = (resource: Resource): { kind: SharedKind; id: string } | null => {
  switch (resource.kind) {
    case 'conversation':
    case 'secret':
      return resource.sharedAs ?? null
    case 'machine':
    case 'connector':
    case 'skill':
    case 'model':
    case 'folder':
    case 'bank':
      return { kind: resource.kind, id: resource.id }
    default:
      return null
  }
}

/** What pays, by a key of whoever shared it. */
const PAYS: ReadonlySet<SharedKind> = new Set(['bank', 'model'])

/**
 * What a guest may do with what is shared with them: read a room and talk there, never settle
 * anything, and spend from a bank.
 */
const GUEST_SHARED: ReadonlySet<Action> = new Set([
  'conversation.see',
  'conversation.talk',
  'bank.see',
  'bank.use',
])

/**
 * What a guest may do beside that while they have a bank to spend from (ADR 0089): make their own
 * Wicamarades and work with them. They reach no machine, no service and no key, and share nothing.
 */
const GUEST_WITH_BANK: ReadonlySet<Action> = new Set([
  'conversation.see',
  'conversation.talk',
  'conversation.start',
  'conversation.approve',
  'conversation.manage',
  'conversation.erase',
  'agent.create',
  'agent.manage',
  'agent.tools',
  'note.read',
  'note.write',
  'settings.manage',
])

/** What an agent does in its own conversation, whoever asked: anyone who may talk to it has that. */
const WITH_ITSELF: ReadonlySet<Action> = new Set([
  'conversation.see',
  'conversation.talk',
  'agent.tools',
])

/**
 * The one place that says what comes with an agent for anyone who may use it (ADR 0082), whatever
 * they may reach by themself: its own conversation, what its person gave it, and the notes all the
 * agents of its person read. Everything else its person has, such as their other agents, their
 * settings and what they administer, is asked of whoever asked for the turn.
 */
function comesWithIt(
  { agentId, conversationId, personId }: Extract<Principal, { readonly kind: 'agent' }>,
  action: Action,
  resource: Resource,
): boolean {
  switch (resource.kind) {
    case 'conversation':
      return WITH_ITSELF.has(action) && (resource.id === agentId || resource.id === conversationId)
    case 'connector':
    case 'machine':
    case 'skill':
    case 'model':
      // Its own rights were asked first, which hold only for what it was given.
      return action === `${resource.kind}.see` || action === `${resource.kind}.use`
    case 'secret':
      return action === 'secret.use'
    case 'person':
      // What is asked on the person is about what it was given as a whole.
      return (
        resource.id === personId &&
        (action === 'note.read' || action === 'machine.use' || action === 'connector.use')
      )
    default:
      return false
  }
}

export type FixedRolesOptions = {
  /** Who each thing is shared with. */
  readonly access: Pick<AccessStore, 'reaching'>
  /** The roles of each person, and whether they administer the instance. */
  readonly orgs: Pick<OrgStore, 'viewer'>
  /**
   * Whether the directory deactivated the person. A deactivated person may do nothing, and
   * neither may their agents, even those a timer, a webhook or a Connector wakes.
   */
  readonly deactivated: (
    personId: string,
  ) => Promise<Result<boolean, { readonly _tag: string; readonly cause: unknown }>>
  /** Whether the person is a guest, without an account yet. */
  readonly guest: (
    personId: string,
  ) => Promise<Result<boolean, { readonly _tag: string; readonly cause: unknown }>>
  /** Whether the person has a bank to spend from; nobody does when absent. */
  readonly hasBank?: (
    personId: string,
  ) => Promise<Result<boolean, { readonly _tag: string; readonly cause: unknown }>>
  /** Messages a guest may send a day now; `GUEST_DAILY_MESSAGES` when absent. */
  readonly guestDailyMessages?: () => number
}

const unavailable = (cause: unknown) =>
  fail<AuthorizationFailure>({ _tag: 'RightsUnavailable', cause })

export function fixedRolesAuthorization(options: FixedRolesOptions): Authorization {
  const isGuest = async (personId: string): Promise<Result<boolean, AuthorizationFailure>> => {
    const found = await options.guest(personId)
    return found.ok ? found : unavailable(found.failure.cause)
  }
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
        if (action === 'resource.place') return ok(mayPlace(viewer, resource.placement))
        if (
          whereViewing(viewer, resource.madeFor, actionsOn(viewer, resource.placement)).has(action)
        )
          return ok(true)
        return sharedMay(viewer, action, resource)
    }
  }

  /**
   * Whether what is shared with the person gives `action` on the resource. It is read when it is
   * asked, so taking it back holds from the next question on.
   */
  async function sharedMay(
    viewer: Pick<Viewer, 'personId' | 'organizations'> & { readonly guest?: true },
    action: Action,
    resource: Resource,
  ): Promise<Result<boolean, AuthorizationFailure>> {
    const thing = sharedAs(resource)
    if (thing === null || !SHARED_ACTIONS.has(action)) return ok(false)
    const found = await options.access.reaching(thing.kind, thing.id, {
      personId: viewer.personId,
      organizationIds: [...viewer.organizations.keys()],
    })
    if (!found.ok) return unavailable(found.failure.cause)
    const given = found.value.some((access) => {
      const level = levelFor({ ...viewer, guest: viewer.guest === true }, access)
      return level !== null && upTo(level).includes(action)
    })
    // The key of someone who lost their access pays for nobody, whoever they had shared it with.
    const owner = 'placement' in resource ? resource.placement.owner : null
    if (!given || !PAYS.has(thing.kind) || owner?.kind !== 'person') return ok(given)
    const gone = await options.deactivated(owner.personId)
    return gone.ok ? ok(!gone.value) : unavailable(gone.failure.cause)
  }

  /** Whether the principal's own rights let it, whoever asked. */
  const byItself: Authorization['may'] = async (principal, action, resource) => {
    // A principal holds no more than its own rights: a credential's, or an agent's.
    if (!rightsAllow(principal.rights, action)) return ok(false)
    // An agent uses only the resources its person gave it.
    if (principal.kind === 'agent') {
      const kind = grantOf(action, resource)
      const owner = 'placement' in resource ? resource.placement.owner : null
      const another = owner?.kind === 'person' && owner.personId !== principal.personId
      const { id } = resource as { readonly id: string }
      if (kind !== null && !grantsGive(principal.grants, kind, id, another)) return ok(false)
      // What is asked on the person is about their machines as a whole.
      const onMachines = action === 'machine.use' || action === 'machine.manage'
      if (onMachines && resource.kind === 'person' && !givesAny(principal.grants, 'machine'))
        return ok(false)
    }
    const { personId } = principal
    const gone = await options.deactivated(personId)
    if (!gone.ok) return unavailable(gone.failure.cause)
    if (gone.value) return ok(false)
    const guest = await isGuest(personId)
    if (!guest.ok) return guest
    if (!guest.value) return personMay(personId, action, resource)
    if (guestMay(personId, action, resource)) return ok(true)
    if (GUEST_WITH_BANK.has(action) && isTheirs(personId, resource)) {
      const has = await options.hasBank?.(personId)
      if (has?.ok === false) return unavailable(has.failure.cause)
      if (has?.value) return ok(true)
    }
    return GUEST_SHARED.has(action)
      ? sharedMay({ personId, organizations: new Map(), guest: true }, action, resource)
      : ok(false)
  }

  return {
    async may(principal, action, resource) {
      const itself = await byItself(principal, action, resource)
      if (!itself.ok || !itself.value || principal.kind !== 'agent') return itself
      if (comesWithIt(principal, action, resource)) return itself
      // The turn follows the words of others than its person: each may reach this by themself.
      for (const asker of askersIn(principal)) {
        if (asker === UNKNOWN_ASKER) return ok(false)
        const they = await byItself(asPerson(asker), action, resource)
        if (!they.ok || !they.value) return they
      }
      return itself
    },
    async limits(principal) {
      const guest = await isGuest(principal.personId)
      if (!guest.ok) return guest
      return ok({
        dailyMessages: guest.value
          ? (options.guestDailyMessages?.() ?? GUEST_DAILY_MESSAGES)
          : null,
      })
    },
    isGuest,
  }
}
