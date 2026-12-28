// The usernames of people: everyone with an account has one, which Wica proposes from their name
// until they take another (ADR 0085).

import type { PeopleStore } from '../auth/port.ts'
import { fail, ok, type Result } from '../result.ts'
import { type ContactsFailure, type ContactStore, proposals } from './port.ts'

export type Usernames = {
  /** The username of each of them who has an account, given now to whoever had none. */
  of(personIds: readonly string[]): Promise<Result<ReadonlyMap<string, string>, ContactsFailure>>
  /** Whose the username is, or was, once everyone who came before usernames has one. */
  whose(username: string): Promise<Result<string | null, ContactsFailure>>
}

/** How many people get their first username in one read. */
const BATCH = 200

export function usernames(options: {
  readonly store: Pick<ContactStore, 'take' | 'usernames' | 'whose' | 'nameless'>
  readonly people: Pick<PeopleStore, 'get' | 'isGuest'>
  readonly now: () => Date
}): Usernames {
  const { store, people, now } = options

  async function first(id: string, name: string): Promise<Result<string, ContactsFailure>> {
    for (const username of proposals(name)) {
      const taken = await store.take(id, username, now())
      if (!taken.ok) return taken
      if (taken.value) return ok(username)
    }
    return fail({ _tag: 'StorageUnavailable', cause: new Error('no username is left') })
  }
  /** Gives one to everyone who came before usernames, once: it goes on where it stopped. */
  async function everyone(): Promise<Result<void, ContactsFailure>> {
    for (;;) {
      const some = await store.nameless(BATCH)
      if (!some.ok) return some
      for (const { id, name } of some.value) {
        const named = await first(id, name)
        if (!named.ok) return named
      }
      if (some.value.length < BATCH) return ok(undefined)
    }
  }
  let all: ReturnType<typeof everyone> | null = null

  return {
    async of(personIds) {
      const found = await store.usernames(personIds)
      if (!found.ok) return found
      const named = new Map(found.value)
      for (const id of new Set(personIds)) {
        if (named.has(id)) continue
        const [person, guest] = await Promise.all([people.get(id), people.isGuest(id)])
        if (!person.ok) return person
        if (!guest.ok) return guest
        if (person.value === null || guest.value) continue
        const given = await first(id, person.value.name)
        if (!given.ok) return given
        named.set(id, given.value)
      }
      return ok(named)
    },
    async whose(username) {
      const mine = (all ??= everyone())
      const done = await mine
      if (!done.ok) {
        if (all === mine) all = null
        return done
      }
      return store.whose(username)
    },
  }
}
