// A person signed in to Wica's interface, as a browser is: the API takes what they ask as their own
// act. An API key would make them a program, which the rules on tool calls apply to (ADR 0056).

import { openSession } from '../../src/auth/authenticator.ts'
import type { AuthStores } from '../../src/auth/port.ts'

/** Opens a session of the person, who must have an account, and returns the headers that carry it. */
export async function signedIn(
  stores: AuthStores,
  personId: string,
  at: Date = new Date(),
): Promise<Record<string, string>> {
  const opened = await openSession(stores, new Request('http://localhost/'), personId, at)
  if (!opened.ok) throw new Error('the session did not open')
  return { cookie: opened.value.split(';')[0] as string }
}

/** Creates the person if they have no account yet, then signs them in, as `signedIn` does. */
export async function arrive(
  stores: AuthStores,
  personId: string,
): Promise<Record<string, string>> {
  const found = await stores.people.get(personId)
  if (found.ok && found.value === null)
    await stores.people.create({ id: personId, name: personId, at: new Date() })
  return signedIn(stores, personId)
}
