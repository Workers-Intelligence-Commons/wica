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

/**
 * A visibility as one text, as storage keeps it, so that one comparison finds what an audience
 * may see: `private`, `instance` or `organization:<id>`.
 */
export const visibilityKey = (visibility: Visibility): string =>
  visibility.level === 'organization'
    ? `organization:${visibility.organizationId}`
    : visibility.level

/** The visibility a key of `visibilityKey` names. */
export function visibilityOfKey(key: string): Visibility {
  if (key.startsWith('organization:'))
    return { level: 'organization', organizationId: key.slice('organization:'.length) }
  return key === 'instance' ? { level: 'instance' } : { level: 'private' }
}

/** The visibility keys of what a person sees through their organizations and the instance. */
export const visibleKeys = (organizationIds: readonly string[]): string[] => [
  'instance',
  ...organizationIds.map((id) => `organization:${id}`),
]

/** Where a resource sits: its owner and its visibility. */
export type Placement = { readonly owner: Owner; readonly visibility: Visibility }

/**
 * The fixed roles of a person within an organization (ADR 0020), from the widest to the narrowest:
 * what each role may do is the authorization module's decision; this module only stores them.
 */
export const ROLES = ['owner', 'admin', 'member', 'viewer'] as const
export type Role = (typeof ROLES)[number]

/** A person as the rights see them: their organizations, and whether they run the instance. */
export type Viewer = {
  readonly personId: string
  readonly instanceAdmin: boolean
  /** Role of the person in each organization they belong to, by organization id. */
  readonly organizations: ReadonlyMap<string, Role>
}

export type Organization = { readonly id: string; readonly name: string; readonly createdAt: Date }

export type Member = { readonly personId: string; readonly role: Role }

/**
 * A group of a company's directory, as SCIM provisions it, with its members. The roles a group
 * gives are a setting of the instance, not stored here.
 */
export type DirectoryGroup = {
  readonly id: string
  readonly name: string
  /** Person ids, ordered. */
  readonly members: readonly string[]
}

export type OrgFailure =
  | { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
  | { readonly _tag: 'OrganizationExists'; readonly organizationId: string }
  | { readonly _tag: 'UnknownOrganization'; readonly organizationId: string }
  /** The change would leave the organization without an owner; nothing changed. */
  | { readonly _tag: 'LastOwner'; readonly organizationId: string }

/**
 * Storage of organizations, their members, the instance's admins and the directory's groups.
 * People are named by the id the authentication module gives them. On failure nothing has
 * changed, except for `putGroup` and `changeGroupMembers`, which change members one by one: a
 * failure may leave some changed, and sending the same request again finishes it.
 */
export interface OrgStore {
  /** Fails with `OrganizationExists` when the id is taken. */
  createOrganization(organization: Organization): Promise<Result<Organization, OrgFailure>>
  /** The organization, or `null` when there is none with this id. */
  organization(id: string): Promise<Result<Organization | null, OrgFailure>>
  /**
   * Adds the person to the organization, or changes their role when they already belong to it.
   * Fails with `LastOwner` when they are its only owner and the role is another, even when
   * several such changes run at once.
   */
  setMember(organizationId: string, member: Member): Promise<Result<void, OrgFailure>>
  /**
   * Removes the person from the organization; removing someone absent changes nothing. Fails with
   * `LastOwner` when they are its only owner, even when several such changes run at once.
   */
  removeMember(organizationId: string, personId: string): Promise<Result<void, OrgFailure>>
  /** The members of the organization, ordered by person id; fails for an unknown organization. */
  members(organizationId: string): Promise<Result<readonly Member[], OrgFailure>>
  setInstanceAdmin(personId: string, admin: boolean): Promise<Result<void, OrgFailure>>
  /** The instance's admins stored by the API, ordered; the setting's first admins are not here. */
  instanceAdmins(): Promise<Result<readonly string[], OrgFailure>>
  /** The person as the rights see them; a person the store does not know has no rights. */
  viewer(personId: string): Promise<Result<Viewer, OrgFailure>>
  /** Every organization, ordered by id. */
  organizations(): Promise<Result<readonly Organization[], OrgFailure>>

  /** Creates the group, or replaces its name and its members when the id exists. */
  putGroup(group: DirectoryGroup): Promise<Result<DirectoryGroup, OrgFailure>>
  /** The group, or `null` when there is none with this id. */
  group(id: string): Promise<Result<DirectoryGroup | null, OrgFailure>>
  /** Every group, ordered by id. */
  groups(): Promise<Result<readonly DirectoryGroup[], OrgFailure>>
  /**
   * Adds and removes members of the group; `null` when the group does not exist, and then nothing
   * changed. Adding a member twice or removing an absent one changes nothing.
   */
  changeGroupMembers(
    id: string,
    add: readonly string[],
    remove: readonly string[],
  ): Promise<Result<DirectoryGroup | null, OrgFailure>>
  /** Removes the group; removing an absent group changes nothing. */
  removeGroup(id: string): Promise<Result<void, OrgFailure>>
  /** The groups the person belongs to, ordered by id. */
  groupsOf(personId: string): Promise<Result<readonly DirectoryGroup[], OrgFailure>>
}

export type PlacementFailure =
  /** The visibility is narrower than the owner, such as an organization's resource kept private. */
  | { readonly _tag: 'VisibilityBelowOwner' }
  /** An organization's resource shared with another organization. */
  | { readonly _tag: 'ForeignOrganization'; readonly organizationId: string }
  /** A person shares a resource with an organization they do not belong to. */
  | { readonly _tag: 'NotAMember'; readonly organizationId: string }

/**
 * Checks that a placement holds together, when `viewer` creates a resource or changes its owner or
 * visibility: a person shares with themselves, an organization they belong to or the instance; an
 * organization with itself or the instance; the instance with the instance. Whether `viewer` may
 * manage what the owner owns is the authorization module's decision.
 */
export function checkPlacement(
  viewer: Viewer,
  placement: Placement,
): Result<Placement, PlacementFailure> {
  const { owner, visibility } = placement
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
