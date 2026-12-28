// What was opened with an access and stays open, such as a stream, closes as soon as that access
// ends (ADR 0081): each store that ends one says whose it was, once it is ended.

import type { AuthStores } from './port.ts'

/** Hears that an access of the person ended. It may fail: what is open also checks from time to time. */
export type AccessEnded = (personId: string) => Promise<unknown>

/** `stores`, whose every end of an access is told to `ended`. */
export function tellingEnds(stores: AuthStores, ended: AccessEnded): AuthStores {
  const tell = async (personId: string | null) => {
    if (personId === null) return
    try {
      await ended(personId)
    } catch (cause) {
      console.error('could not close at once what an ended access had opened', cause)
    }
  }
  /** `run`, then the person of its first argument is told of, unless the storage failed. */
  const telling =
    <A extends readonly [string, ...unknown[]], R extends { readonly ok: boolean }>(
      run: (...args: A) => Promise<R>,
    ) =>
    async (...args: A): Promise<R> => {
      const done = await run(...args)
      if (done.ok) await tell(args[0])
      return done
    }
  const { access, people, sessions, apiKeys, oauth, passwords } = stores
  return {
    ...stores,
    access: { ...access, endAll: telling(access.endAll) },
    people: {
      ...people,
      setDeactivated: telling(people.setDeactivated),
      erase: telling(people.erase),
    },
    sessions: {
      ...sessions,
      closeAll: telling(sessions.closeAll),
      async close(tokenHash) {
        const closed = await sessions.close(tokenHash)
        if (closed.ok) await tell(closed.value)
        return closed
      },
    },
    apiKeys: { ...apiKeys, revoke: telling(apiKeys.revoke) },
    oauth: {
      ...oauth,
      signOut: telling(oauth.signOut),
      async revoke(hash) {
        const revoked = await oauth.revoke(hash)
        if (revoked.ok) await tell(revoked.value)
        return revoked
      },
    },
    passwords: {
      ...passwords,
      async set(password, at, how) {
        const set = await passwords.set(password, at, how)
        if (set.ok && how?.alone) await tell(password.personId)
        return set
      },
    },
  }
}
