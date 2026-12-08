import type { OrgStore } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { type Clock, openSession, sessionOf } from './authenticator.ts'
import { clearCookie, LINK_COOKIE, readCookie } from './cookies.ts'
import type {
  AuthStores,
  ClaimedMembership,
  Identity,
  ProvedIdentity,
  SignInContext,
  StorageFailure,
} from './port.ts'

/**
 * Where the memberships a sign-in claims go (ADR 0030). Absent, Wica takes none, as when SCIM
 * manages the directory of the method's people, since SCIM then decides their memberships.
 */
export type ClaimedMemberships = { readonly orgs: OrgStore }

/**
 * The context a sign-in method `methodId` finishes its proofs with. A browser that asked to link
 * (`LINK_COOKIE` naming this method) and holds a session adds the identity to its person; any
 * other browser signs in the person of the identity, created on first use. Two identities are
 * never joined for sharing an email address: only a signed-in person links. Each proof also
 * records the email address the provider vouched for, and the memberships it claims.
 */
export function signInContext(
  stores: AuthStores,
  now: Clock,
  methodId: string,
  pages: { returnTo: string; failedTo: string },
  memberships?: ClaimedMemberships,
): SignInContext {
  /** Keeps what the proof says besides who the person is. */
  const record = async (
    identity: Identity,
    personId: string,
    proved: ProvedIdentity,
  ): Promise<Result<void, StorageFailure>> => {
    const emailed = await stores.people.setEmail(identity, proved.email ?? null)
    if (!emailed.ok) return emailed
    if (memberships === undefined || proved.organizations === undefined) return ok(undefined)
    return joinClaimed(memberships.orgs, personId, proved.organizations, now())
  }

  return {
    ...pages,
    async complete(request, proved) {
      const at = now()
      const identity: Identity = { provider: methodId, subject: proved.subject }
      const clearLink = clearCookie(request, LINK_COOKIE, '/')
      const owner = await stores.people.owner(identity)
      if (!owner.ok) return owner

      if (readCookie(request, LINK_COOKIE) === methodId) {
        const session = await sessionOf(stores, request, at)
        if (!session.ok) return session
        if (session.value === null) return fail({ _tag: 'LinkWithoutSession' })
        const { personId } = session.value
        if (owner.value !== null && owner.value !== personId) {
          return fail({ _tag: 'IdentityTaken', personId: owner.value })
        }
        if (owner.value === null) {
          const linked = await stores.people.link(personId, identity, at)
          if (!linked.ok) return linked
        }
        const recorded = await record(identity, personId, proved)
        if (!recorded.ok) return recorded
        return ok({ personId, setCookies: [clearLink] })
      }

      let personId = owner.value
      if (personId === null) {
        const created = await stores.people.createWithIdentity(
          { id: crypto.randomUUID(), name: proved.name, at },
          identity,
        )
        if (!created.ok) return created
        personId = created.value.id
      } else {
        const person = await stores.people.get(personId)
        if (!person.ok) return person
        if (person.value?.deactivatedAt) return fail({ _tag: 'PersonDeactivated' })
      }
      const recorded = await record(identity, personId, proved)
      if (!recorded.ok) return recorded
      // The browser's earlier session, if any, ends: it now signs in someone else, or anew.
      const previous = await sessionOf(stores, request, at)
      if (previous.ok && previous.value !== null)
        await stores.sessions.close(previous.value.tokenHash)
      const cookie = await openSession(stores, request, personId, at)
      if (!cookie.ok) return cookie
      return ok({ personId, setCookies: [cookie.value, clearLink] })
    },
    async endSessions(subject) {
      const owner = await stores.people.owner({ provider: methodId, subject })
      if (!owner.ok) return owner
      if (owner.value === null) return ok(undefined)
      return stores.sessions.closeAll(owner.value)
    },
  }
}

/**
 * The id of the organization a provider names, such as `acme-labs` for `Acme Labs`; `null` for a
 * name with no letter or digit.
 */
export function organizationIdOf(name: string): string | null {
  const id = name
    .normalize('NFKD')
    .replaceAll(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '')
    .slice(0, 63)
    .replace(/-+$/, '')
  return id === '' ? null : id
}

/**
 * Gives the person the role each claimed membership names, and creates an organization Wica does
 * not know yet. A claim adds and changes memberships and removes none, so the memberships an
 * admin gave stay; an organization's only owner stays its owner.
 */
async function joinClaimed(
  orgs: OrgStore,
  personId: string,
  claimed: readonly ClaimedMembership[],
  at: Date,
): Promise<Result<void, StorageFailure>> {
  for (const { name, role } of claimed) {
    const id = organizationIdOf(name)
    if (id === null) continue
    const created = await orgs.createOrganization({
      id,
      name: name.trim().slice(0, 100),
      createdAt: at,
    })
    if (!created.ok && created.failure._tag !== 'OrganizationExists')
      return fail({ _tag: 'StorageUnavailable', cause: created.failure })
    const set = await orgs.setMember(id, { personId, role })
    if (!set.ok && set.failure._tag !== 'LastOwner')
      return fail({ _tag: 'StorageUnavailable', cause: set.failure })
  }
  return ok(undefined)
}
