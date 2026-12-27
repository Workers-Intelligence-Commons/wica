import type { PeopleStore } from './port.ts'

/** Whether someone lost their access, whom an SSO or a directory cut; throws when it cannot tell. */
export const lostAccess =
  (people: Pick<PeopleStore, 'get'>) =>
  async (personId: string): Promise<boolean> => {
    const found = await people.get(personId)
    if (!found.ok) throw new Error('could not read whether a person has access')
    return found.value !== null && found.value.deactivatedAt !== null
  }
