import { fixedFirstSegments } from '@workers-intelligence-commons/wica-client/api'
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
 * An owner as one text, as storage keeps it: `person:<id>`, `organization:<id>` or `instance`.
 */
export const ownerKey = (owner: Owner): string =>
  owner.kind === 'person'
    ? `person:${owner.personId}`
    : owner.kind === 'organization'
      ? `organization:${owner.organizationId}`
      : 'instance'

/** The id of an owner within its kind: a person's or an organization's; `null` for the instance. */
export const ownerId = (owner: Owner): string | null =>
  owner.kind === 'person'
    ? owner.personId
    : owner.kind === 'organization'
      ? owner.organizationId
      : null

/** Whether both are the same owner. */
export const sameOwner = (a: Owner, b: Owner): boolean => ownerKey(a) === ownerKey(b)

/** An owner as the columns of a table name it, each referencing who it is (ADR 0082). */
export type OwnerColumns = {
  readonly ownerPersonId: string | null
  readonly ownerOrganizationId: string | null
}

export const ownerColumns = (owner: Owner): OwnerColumns => ({
  ownerPersonId: owner.kind === 'person' ? owner.personId : null,
  ownerOrganizationId: owner.kind === 'organization' ? owner.organizationId : null,
})

export const ownerOfColumns = ({ ownerPersonId, ownerOrganizationId }: OwnerColumns): Owner =>
  ownerPersonId !== null
    ? { kind: 'person', personId: ownerPersonId }
    : ownerOrganizationId !== null
      ? { kind: 'organization', organizationId: ownerOrganizationId }
      : { kind: 'instance' }

/** The owner of `kind` and `id`, as storage and the API name it. */
export function ownerOf(kind: Owner['kind'], id: string | null): Owner {
  if (kind === 'person' && id !== null) return { kind, personId: id }
  if (kind === 'organization' && id !== null) return { kind, organizationId: id }
  return { kind: 'instance' }
}

/** The owner a key of `ownerKey` names. */
export function ownerOfKey(key: string): Owner {
  if (key.startsWith('person:')) return { kind: 'person', personId: key.slice('person:'.length) }
  if (key.startsWith('organization:'))
    return { kind: 'organization', organizationId: key.slice('organization:'.length) }
  return { kind: 'instance' }
}

/** The visibility an owner gives what it creates when nothing else is asked: its own level. */
export const ownVisibility = (owner: Owner): Visibility =>
  owner.kind === 'organization'
    ? { level: 'organization', organizationId: owner.organizationId }
    : owner.kind === 'instance'
      ? { level: 'instance' }
      : { level: 'private' }

/** A person and their organizations: who may see what is shared with them. */
export type Audience = { readonly personId: string; readonly organizationIds: readonly string[] }

/** The owner keys and visibility keys an audience reaches. */
export function audienceKeys(audience: Audience): {
  readonly owners: string[]
  readonly visibilities: string[]
} {
  return {
    owners: [
      `person:${audience.personId}`,
      ...audience.organizationIds.map((id) => `organization:${id}`),
    ],
    visibilities: visibleKeys(audience.organizationIds),
  }
}

/**
 * The fixed roles of a person within an organization (ADR 0020), from the widest to the narrowest:
 * what each role may do is the authorization module's decision; this module only stores them.
 */
export const ROLES = ['owner', 'admin', 'member', 'viewer'] as const
export type Role = (typeof ROLES)[number]

const ID = /^[a-z0-9][a-z0-9-]{0,62}$/

/**
 * Whether `id` can name an organization: lowercase letters, digits and dashes, and none of the
 * first segments of the interface's fixed addresses, since a room's address starts with its
 * owner's id (ADR 0041).
 */
export const isOrganizationId = (id: string): boolean =>
  ID.test(id) && !(fixedFirstSegments as readonly string[]).includes(id)

/** A person as the rights see them: their organizations, and whether they run the instance. */
export type Viewer = {
  readonly personId: string
  readonly instanceAdmin: boolean
  /** Role of the person in each organization they belong to, by organization id. */
  readonly organizations: ReadonlyMap<string, Role>
}

export type Organization = { readonly id: string; readonly name: string; readonly createdAt: Date }

export type Member = {
  readonly personId: string
  readonly role: Role
  /** When this role ends by itself and the one it replaced applies again; absent, it lasts. */
  readonly until?: Date
}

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

/** A role that ends by itself at `until` (ADR 0056). */
export type TemporaryRole = {
  readonly personId: string
  readonly until: Date
} & (
  | { readonly organizationId: string; readonly role: Role | null }
  | { readonly organizationId: null; readonly administrator: boolean }
)

export type OrgFailure =
  | { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }
  | { readonly _tag: 'OrganizationExists'; readonly organizationId: string }
  | { readonly _tag: 'UnknownOrganization'; readonly organizationId: string }
  /** Nobody of this Wica has this id; nothing changed. */
  | { readonly _tag: 'UnknownPerson'; readonly personId: string }
  /** The change would leave the organization without an owner; nothing changed. */
  | { readonly _tag: 'LastOwner'; readonly organizationId: string }
  /** The change would leave the instance without an administrator; nothing changed. */
  | { readonly _tag: 'LastAdministrator' }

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
   * Fails with `LastOwner` when no other owner would remain who still has access, even when several
   * such changes run at once.
   */
  setMember(organizationId: string, member: Member): Promise<Result<void, OrgFailure>>
  /**
   * Removes the person from the organization; removing someone absent changes nothing. Fails with
   * `LastOwner` when no other owner would remain who still has access, even when several such changes
   * run at once.
   */
  removeMember(organizationId: string, personId: string): Promise<Result<void, OrgFailure>>
  /** The members of the organization, ordered by person id; fails for an unknown organization. */
  members(organizationId: string): Promise<Result<readonly Member[], OrgFailure>>
  /**
   * Makes the person an administrator of the instance, or no longer one. Taking it away fails with
   * `LastAdministrator` when no other administrator would remain who still has access, even when
   * several such changes run at once (ADR 0040, ADR 0081).
   */
  setInstanceAdmin(personId: string, admin: boolean): Promise<Result<void, OrgFailure>>
  /**
   * Forgets the person as an administrator, even the last one, as when their account is erased: the
   * next start of the instance then issues a setup token again.
   */
  forgetInstanceAdmin(personId: string): Promise<Result<void, OrgFailure>>
  /** The instance's administrators, ordered: the storage is their only source (ADR 0040). */
  instanceAdmins(): Promise<Result<readonly string[], OrgFailure>>
  /**
   * Keeps the hash of a new setup token, in place of any unused one, while the instance has no
   * administrator; `false`, keeping nothing, once it has one (ADR 0040).
   */
  issueSetupToken(tokenHash: string, at: Date): Promise<Result<boolean, OrgFailure>>
  /**
   * Uses the setup token of `tokenHash` once: the first call makes the person an administrator of
   * the instance and returns `true`; any other call, even at the same time, returns `false`.
   */
  useSetupToken(tokenHash: string, personId: string, at: Date): Promise<Result<boolean, OrgFailure>>
  /** The person as the rights see them; a person the store does not know has no rights. */
  viewer(personId: string): Promise<Result<Viewer, OrgFailure>>
  /**
   * Gives the person a role until a moment, over their lasting one, which applies again after:
   * `null` takes their role away meanwhile. Without organization, whether they administer the
   * instance. Those that overlap lie one over the other, the last one set on top, and each applies
   * until its end. Any lasting change of the same role ends them all.
   *
   * Like every change of a role, it fails with `LastOwner` or `LastAdministrator`, changing
   * nothing, when it would leave nobody to own the organization, or to administer the instance, at
   * any moment to come, even when several such changes run at once.
   */
  setTemporaryRole(temporary: TemporaryRole): Promise<Result<void, OrgFailure>>
  /**
   * The person's role in the organization without any temporary one over it, or `null`: what a
   * change of the lasting role really changes.
   */
  lastingRole(organizationId: string, personId: string): Promise<Result<Role | null, OrgFailure>>
  /** Who a temporary change makes no member of the organization now, by person, and until when. */
  setAside(
    organizationId: string,
  ): Promise<Result<readonly { readonly personId: string; readonly until: Date }[], OrgFailure>>
  /**
   * The temporary administration that applies now, ordered by person: given, or taken away, and
   * until when.
   */
  instanceAdminEnds(): Promise<
    Result<
      readonly {
        readonly personId: string
        readonly administrator: boolean
        readonly until: Date
      }[],
      OrgFailure
    >
  >
  /**
   * What would lack an owner, or an administrator, at some moment to come if the person left for
   * good: the organizations, ordered, and whether the instance does.
   */
  neededIn(
    personId: string,
  ): Promise<
    Result<{ readonly organizations: readonly string[]; readonly instance: boolean }, OrgFailure>
  >
  /**
   * Ends every temporary role of the person, so their lasting ones apply: the first step of
   * erasing someone `neededIn` nothing.
   */
  endTemporaryRoles(personId: string): Promise<Result<void, OrgFailure>>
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

/** The hash the store keeps of a setup token: SHA-256, in hexadecimal. */
export async function setupTokenHash(token: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token))
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

/**
 * Issues a new setup token while the instance has no administrator, and returns it for the
 * server to print in its log; `null` once the instance has one (ADR 0040). Only its hash is kept.
 */
export async function issueSetupToken(
  orgs: Pick<OrgStore, 'issueSetupToken'>,
  at: Date,
): Promise<Result<string | null, OrgFailure>> {
  const bytes = crypto.getRandomValues(new Uint8Array(24))
  const token = `wica-setup-${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')}`
  const issued = await orgs.issueSetupToken(await setupTokenHash(token), at)
  if (!issued.ok) return issued
  return ok(issued.value ? token : null)
}

/** How a server prints a setup token in its log, so that whoever runs it finds it. */
export const setupTokenMessage = (token: string): string =>
  `This Wica has no administrator yet. Sign in, and give this code when Wica asks for it: ${token}`
