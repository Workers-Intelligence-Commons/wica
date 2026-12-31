import type { OrgStore } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { type Clock, guestOf, openSession, sessionOf } from './authenticator.ts'
import { placeOf } from './place.ts'
import type { AuthStores, SignInContext, StorageFailure } from './port.ts'

/**
 * What the way in finishes its proofs with. While the instance has no administrator, nobody can
 * invite, so anyone creates an account, and the setup token then makes one of them its
 * administrator (ADR 0040); without `orgs`, it is taken to have some.
 */
export function signInContext(
  stores: AuthStores,
  now: Clock,
  pages: SignInContext['pages'],
  options: {
    readonly orgs?: Pick<OrgStore, 'instanceAdmins'>
    readonly clientAddress?: (request: Request) => string | undefined
    readonly guestCame?: (
      guest: string,
      personId: string,
    ) => Promise<Result<void, { readonly _tag: string; readonly cause: unknown }>>
  } = {},
): SignInContext {
  const { orgs, clientAddress, guestCame } = options
  return {
    pages,
    source: (request) => placeOf(clientAddress?.(request)),
    async enter(request, personId, how = {}) {
      const person = await stores.people.get(personId)
      if (!person.ok) return person
      if (person.value === null || person.value.deactivatedAt !== null)
        return fail({ _tag: 'PersonDeactivated' })
      const at = now()
      const opened = await openSession(stores, request, personId, at, how)
      if (!opened.ok) return opened
      // The browser's earlier session, if any, ends: it now signs in someone else, or anew.
      const previous = await sessionOf(stores, request, at)
      if (previous.ok && previous.value !== null)
        await stores.sessions.close(previous.value.tokenHash)
      // Someone who came by a link and has an account keeps what the link opened.
      const guest = await guestOf(stores, request)
      if (!guest.ok) return guest
      if (guest.value !== null && guest.value !== personId && guestCame) {
        const came = await guestCame(guest.value, personId)
        if (!came.ok) return fail({ _tag: 'StorageUnavailable', cause: came.failure })
      }
      // The key of someone who became this account opens nothing more.
      const forgotten = await stores.guests.delete(personId)
      if (!forgotten.ok) return forgotten
      // Nobody waits any more for the account they have now.
      for (const id of new Set([personId, guest.value ?? personId])) {
        const waited = await stores.signUp.forgetRequest(id)
        if (!waited.ok) return waited
      }
      return opened
    },
    async join(request, account, identity) {
      const guest = await guestOf(stores, request)
      if (!guest.ok) return guest
      const personId = guest.value ?? crypto.randomUUID()
      const person = { ...account, id: personId, at: now() }
      const made =
        guest.value === null
          ? await stores.people.createWithIdentity(person, identity(personId))
          : await stores.people.adopt(person, identity(personId))
      if (!made.ok) return made
      const undo = () =>
        guest.value === null ? stores.people.erase(personId) : stores.people.release(personId)
      return ok({ personId, undo })
    },
    async session(request) {
      const found = await sessionOf(stores, request, now())
      if (!found.ok || found.value === null) return found as Result<null, StorageFailure>
      const person = await stores.people.get(found.value.personId)
      if (!person.ok) return person
      return ok(person.value?.deactivatedAt === null ? found.value : null)
    },
    async admits(address) {
      if (orgs) {
        const admins = await orgs.instanceAdmins()
        if (!admins.ok) return fail({ _tag: 'StorageUnavailable', cause: admins.failure })
        if (admins.value.length === 0) return ok(true)
      }
      const mode = await stores.signUp.mode()
      if (!mode.ok) return mode
      return mode.value === 'open' ? ok(true) : stores.signUp.invited(address)
    },
    // An invitation serves once: the account it let in exists now.
    arrived: (address) => stores.signUp.withdraw(address),
  }
}
