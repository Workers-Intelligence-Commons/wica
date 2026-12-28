import { ok, type Result } from '../result.ts'
import type { AuthStores, PeopleStore, Principal, StorageFailure } from './port.ts'

/** Whether someone lost their access, whom an SSO or a directory cut; throws when it cannot tell. */
export const lostAccess =
  (people: Pick<PeopleStore, 'get'>) =>
  async (personId: string): Promise<boolean> => {
    const found = await people.get(personId)
    if (!found.ok) throw new Error('could not read whether a person has access')
    return found.value !== null && found.value.deactivatedAt !== null
  }

/**
 * Whether what `principal` acts with still holds: something it wrote in another storage a moment
 * ago, where no step covers both, is taken back when it does not. An agent has no access of its own.
 */
export const stillHolds =
  (stores: Pick<AuthStores, 'people' | 'sessions' | 'apiKeys' | 'oauth'>, now: () => Date) =>
  async (principal: Principal): Promise<Result<boolean, StorageFailure>> => {
    if (principal.kind !== 'person') return ok(true)
    const { personId, session, program } = principal
    const person = await stores.people.get(personId)
    if (!person.ok) return person
    if (person.value === null || person.value.deactivatedAt !== null) return ok(false)
    if (session !== undefined) {
      const found = await stores.sessions.find(session, now())
      return found.ok ? ok(found.value !== null) : found
    }
    if (program === undefined) return ok(true)
    const [way, id] = [
      program.slice(0, program.indexOf(':')),
      program.slice(program.indexOf(':') + 1),
    ]
    if (way === 'key') {
      const keys = await stores.apiKeys.list(personId)
      return keys.ok ? ok(keys.value.some((key) => key.id === id)) : keys
    }
    const programs = await stores.oauth.signedIn(personId, now())
    return programs.ok ? ok(programs.value.some((it) => it.clientId === id)) : programs
  }
