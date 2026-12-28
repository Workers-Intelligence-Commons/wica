// The one set of helpers the services of every module use to ask the authorization (ADR 0040,
// 0056): whether their caller may do an action, the resource it may manage, what it may see of a
// list, and whether it may place a resource where it asks. Each answers a refusal the service
// gives back as it is; none rebuilds these.

import type { Principal } from '../auth/port.ts'
import { checkPlacement, type OrgStore, type Placement } from '../orgs/port.ts'
import { Refusal } from '../refusal.ts'
import type { Result } from '../result.ts'
import type { Action, Authorization, PlacedKind, Resource } from './actions.ts'
import type { KindRights } from './http.ts'

/** Why a placement was refused, as the person reads it. */
const PLACE_REFUSED = {
  instance: 'Only an administrator of this Wica shares with everyone on it.',
  organization: 'Only an admin or an owner of the organization shares with it.',
  owner: 'You do not manage what this owner holds.',
} as const

/** Why whoever manages a thing for its owner does not remove it. */
const ONLY_ITS_OWNER_ERASES = 'You manage it for its owner, and only its owner removes it for good.'

export type Rights = {
  /** Whether `principal` may do `action` on `resource`; `null` when the rights are unreadable. */
  readonly may: (
    principal: Principal,
    action: Action,
    resource: Resource,
  ) => Promise<boolean | null>
  /** `null` when the principal may do `action` on `resource`, or the refusal. */
  readonly deny: (
    principal: Principal,
    action: Action,
    resource: Resource,
  ) => Promise<Refusal | null>
  /**
   * `null` when the principal may do `action` on what its person holds at all, or the refusal: a
   * caller without the right goes no further, whatever resource it names.
   */
  readonly denyOwn: (principal: Principal, action: Action) => Promise<Refusal | null>
  /**
   * The resource `find` gives once the principal may manage it, or the refusal: one it may not
   * even see looks unknown.
   */
  readonly managed: <T>(
    principal: Principal,
    rights: KindRights,
    find: () => Promise<Result<T | null, { readonly _tag: string }>>,
    resourceOf: (item: T) => Resource,
  ) => Promise<T | Refusal>
  /** The same, for what removes it for good: whoever manages it for its owner is refused. */
  readonly erasable: Rights['managed']
  /** The items the principal may see, each with whether it uses it, manages it and may erase it. */
  readonly seen: <T>(
    principal: Principal,
    rights: KindRights,
    items: readonly T[],
    resourceOf: (item: T) => Resource,
  ) => Promise<
    | readonly {
        readonly item: T
        readonly use: boolean
        readonly manage: boolean
        readonly erase: boolean
      }[]
    | Refusal
  >
  /**
   * `null` when the principal may give resource `id` of `kind` the placement, or the refusal: the
   * placement must hold together, and the one placement rule decides who may share at each level.
   */
  readonly placementRefusal: (
    principal: Principal,
    kind: PlacedKind,
    id: string,
    placement: Placement,
  ) => Promise<Refusal | null>
}

const unavailable = () => new Refusal('StorageUnavailable')

export function rightsOf(authorization: Authorization, orgs: Pick<OrgStore, 'viewer'>): Rights {
  const may: Rights['may'] = async (principal, action, resource) => {
    const decided = await authorization.may(principal, action, resource)
    return decided.ok ? decided.value : null
  }
  const deny: Rights['deny'] = async (principal, action, resource) => {
    const allowed = await may(principal, action, resource)
    if (allowed === null) return unavailable()
    return allowed ? null : new Refusal('Forbidden')
  }
  const denyOwn: Rights['denyOwn'] = (principal, action) =>
    deny(principal, action, { kind: 'person', id: principal.personId })
  /** What the principal may do with the thing, from seeing it; `null` when it is unreadable. */
  const levels = async (principal: Principal, rights: KindRights, resource: Resource) => {
    const [see, use, manage, erase] = await Promise.all([
      may(principal, rights.see, resource),
      may(principal, rights.use, resource),
      may(principal, rights.manage, resource),
      may(principal, 'resource.erase', resource),
    ])
    if (see === null || use === null || manage === null || erase === null) return null
    return { see: see || use || manage, use, manage, erase: manage && erase }
  }

  const settled = async <T>(
    how: 'manage' | 'erase',
    principal: Principal,
    rights: KindRights,
    find: () => Promise<Result<T | null, { readonly _tag: string }>>,
    resourceOf: (item: T) => Resource,
  ): Promise<T | Refusal> => {
    const refused = await denyOwn(principal, rights.manage)
    if (refused) return refused
    const found = await find()
    if (!found.ok) return unavailable()
    if (found.value === null) return new Refusal(rights.unknown)
    const does = await levels(principal, rights, resourceOf(found.value))
    if (does === null) return unavailable()
    if (!does.see) return new Refusal(rights.unknown)
    if (does[how]) return found.value
    return new Refusal('Forbidden', does.manage ? ONLY_ITS_OWNER_ERASES : undefined)
  }

  return {
    may,
    deny,
    denyOwn,
    managed: (...asked) => settled('manage', ...asked),
    erasable: (...asked) => settled('erase', ...asked),
    async seen(principal, rights, items, resourceOf) {
      const shown = []
      for (const item of items) {
        const does = await levels(principal, rights, resourceOf(item))
        if (does === null) return unavailable()
        const { see, ...rest } = does
        if (see) shown.push({ item, ...rest })
      }
      return shown
    },
    async placementRefusal(principal, kind, id, placement) {
      const viewer = await orgs.viewer(principal.personId)
      if (!viewer.ok) return unavailable()
      const checked = checkPlacement(viewer.value, placement)
      if (!checked.ok)
        return checked.failure._tag === 'NotAMember'
          ? new Refusal('NotAMember')
          : new Refusal('InvalidRequest', checked.failure._tag)
      const allowed = await may(principal, 'resource.place', { kind, id, placement })
      if (allowed === null) return unavailable()
      if (allowed) return null
      const { owner, visibility } = placement
      return new Refusal(
        'Forbidden',
        visibility.level === 'instance' || owner.kind === 'instance'
          ? PLACE_REFUSED.instance
          : visibility.level === 'organization' || owner.kind === 'organization'
            ? PLACE_REFUSED.organization
            : PLACE_REFUSED.owner,
      )
    },
  }
}
