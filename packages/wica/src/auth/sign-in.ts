import { fail, ok } from '../result.ts'
import { type Clock, openSession, sessionOf } from './authenticator.ts'
import { clearCookie, LINK_COOKIE, readCookie } from './cookies.ts'
import type { AuthStores, Identity, SignInContext } from './port.ts'

/**
 * The context a sign-in method `methodId` finishes its proofs with. A browser that asked to link
 * (`LINK_COOKIE` naming this method) and holds a session adds the identity to its person; any
 * other browser signs in the person of the identity, created on first use. Two identities are
 * never joined for sharing an email address: only a signed-in person links.
 */
export function signInContext(
  stores: AuthStores,
  now: Clock,
  methodId: string,
  pages: { returnTo: string; failedTo: string },
): SignInContext {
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
