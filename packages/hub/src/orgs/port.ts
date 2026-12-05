import { fail, ok, type Result } from '../result.ts'

/** Who a resource belongs to: a person, an organization or the instance itself. */
export type Owner =
  | { readonly kind: 'person'; readonly personId: string }
  | { readonly kind: 'organization'; readonly organizationId: string }
  | { readonly kind: 'instance' }

/** Who may use a resource besides its owner, on the same levels as owners. */
export type Visibility =
  | { readonly level: 'private' }
  | { readonly level: 'organization'; readonly organizationId: string }
  | { readonly level: 'instance' }

/** Where a resource sits: its owner and its visibility. */
export type Placement = { readonly owner: Owner; readonly visibility: Visibility }

/** An admin manages what the organization owns; a member only uses what it shares. */
export type Role = 'admin' | 'member'

/** A person as the rights see them: their organizations, and whether they run the instance. */
export type Viewer = {
  readonly personId: string
  readonly instanceAdmin: boolean
  /** Role of the person in each organization they belong to, by organization id. */
  readonly organizations: ReadonlyMap<string, Role>
}

export type Organization = { readonly id: string; readonly name: string; readonly createdAt: Date }

export type Member = { readonly personId: string; readonly role: Role }

export type OrgFailure =
  | { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
  | { readonly _tag: 'OrganizationExists'; readonly organizationId: string }
  | { readonly _tag: 'UnknownOrganization'; readonly organizationId: string }

/**
 * Storage of organizations, their members and the instance's admins. People are named by the id
 * the authentication module gives them. On failure nothing has changed.
 */
export interface OrgStore {
  /** Fails with `OrganizationExists` when the id is taken. */
  createOrganization(organization: Organization): Promise<Result<Organization, OrgFailure>>
  /** The organization, or `null` when there is none with this id. */
  organization(id: string): Promise<Result<Organization | null, OrgFailure>>
  /** Adds the person to the organization, or changes their role when they already belong to it. */
  setMember(organizationId: string, member: Member): Promise<Result<void, OrgFailure>>
  /** Removes the person from the organization; removing someone absent changes nothing. */
  removeMember(organizationId: string, personId: string): Promise<Result<void, OrgFailure>>
  /** The members of the organization, ordered by person id; fails for an unknown organization. */
  members(organizationId: string): Promise<Result<readonly Member[], OrgFailure>>
  setInstanceAdmin(personId: string, admin: boolean): Promise<Result<void, OrgFailure>>
  /** The person as the rights see them; a person the store does not know has no rights. */
  viewer(personId: string): Promise<Result<Viewer, OrgFailure>>
}

/** Whether `viewer` may use a resource placed at `placement`. */
export function canSee(viewer: Viewer, placement: Placement): boolean {
  if (placement.owner.kind === 'person' && placement.owner.personId === viewer.personId) return true
  switch (placement.visibility.level) {
    case 'private':
      return isInOwner(viewer, placement.owner)
    case 'organization':
      return viewer.organizations.has(placement.visibility.organizationId)
    case 'instance':
      return true
  }
}

/**
 * Whether `viewer` may change or remove what `owner` owns: a person their own resources, an
 * organization's admins its resources, the instance's admins the instance's resources.
 */
export function canManage(viewer: Viewer, owner: Owner): boolean {
  switch (owner.kind) {
    case 'person':
      return owner.personId === viewer.personId
    case 'organization':
      return viewer.organizations.get(owner.organizationId) === 'admin'
    case 'instance':
      return viewer.instanceAdmin
  }
}

export type PlacementFailure =
  /** The viewer may not manage what this owner owns. */
  | { readonly _tag: 'NotManager' }
  /** The visibility is narrower than the owner, such as an organization's resource kept private. */
  | { readonly _tag: 'VisibilityBelowOwner' }
  /** An organization's resource shared with another organization. */
  | { readonly _tag: 'ForeignOrganization'; readonly organizationId: string }
  /** A person shares a resource with an organization they do not belong to. */
  | { readonly _tag: 'NotAMember'; readonly organizationId: string }

/**
 * Checks that `viewer` may place a resource at `placement`, when creating it or changing its
 * owner or visibility. A person shares with themselves, an organization they belong to or the
 * instance; an organization with itself or the instance; the instance with the instance.
 */
export function checkPlacement(
  viewer: Viewer,
  placement: Placement,
): Result<Placement, PlacementFailure> {
  const { owner, visibility } = placement
  if (!canManage(viewer, owner)) return fail({ _tag: 'NotManager' })
  if (visibility.level === 'instance') return ok(placement)
  switch (owner.kind) {
    case 'instance':
      return fail({ _tag: 'VisibilityBelowOwner' })
    case 'organization':
      if (visibility.level === 'private') return fail({ _tag: 'VisibilityBelowOwner' })
      if (visibility.organizationId !== owner.organizationId)
        return fail({ _tag: 'ForeignOrganization', organizationId: visibility.organizationId })
      return ok(placement)
    case 'person':
      if (
        visibility.level === 'organization' &&
        !viewer.organizations.has(visibility.organizationId)
      )
        return fail({ _tag: 'NotAMember', organizationId: visibility.organizationId })
      return ok(placement)
  }
}

function isInOwner(viewer: Viewer, owner: Owner): boolean {
  switch (owner.kind) {
    case 'person':
      return owner.personId === viewer.personId
    case 'organization':
      return viewer.organizations.has(owner.organizationId)
    case 'instance':
      return true
  }
}
