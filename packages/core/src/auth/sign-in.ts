import type { OrgStore } from '../orgs/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { type Clock, openSession, SESSION_TTL_MS, sessionOf } from './authenticator.ts'
import { placeOf } from './place.ts'
import type { AuthStores, ScimSetting, SignInContext, StorageFailure } from './port.ts'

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
    readonly scim?: () => ScimSetting | null
  } = {},
): SignInContext {
  const { orgs, clientAddress, scim } = options
  return {
    pages,
    source: (request) => placeOf(clientAddress?.(request)),
    directory: () => scim?.() ?? null,
    async enter(request, personId, { lastsMs = SESSION_TTL_MS } = {}) {
      const person = await stores.people.get(personId)
      if (!person.ok) return person
      if (person.value === null || person.value.deactivatedAt !== null)
        return fail({ _tag: 'PersonDeactivated' })
      const at = now()
      // The browser's earlier session, if any, ends: it now signs in someone else, or anew.
      const previous = await sessionOf(stores, request, at)
      if (previous.ok && previous.value !== null)
        await stores.sessions.close(previous.value.tokenHash)
      return openSession(stores, request, personId, at, lastsMs)
    },
    async session(request) {
      const found = await sessionOf(stores, request, now())
      if (!found.ok || found.value === null) return found as Result<null, StorageFailure>
      const { personId, signedInAt } = found.value
      const person = await stores.people.get(personId)
      if (!person.ok) return person
      return ok(person.value?.deactivatedAt === null ? { personId, signedInAt } : null)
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
