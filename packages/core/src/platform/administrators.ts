// How a server names this Wica's first administrator, and how whoever runs it recovers access
// (ADR 0040): the storage is the only source of who administers. Whoever runs it also removes a
// setting that keeps everyone out of the screen (ADR 0080).

import type { PeopleStore } from '../auth/port.ts'
import { DEFAULT_SETTINGS } from '../settings/settings.ts'
import type { InstanceSettings, SettingName } from '../settings/port.ts'
import { issueSetupToken, type OrgStore, setupTokenMessage } from '../orgs/port.ts'

export { setupTokenMessage }

/**
 * Prints a new setup token with `log` while this Wica has no administrator, as a server does when
 * it starts. A token printed earlier stops working; once someone used one, nothing is printed.
 */
export async function announceSetupToken(
  orgs: Pick<OrgStore, 'issueSetupToken'>,
  now: Date,
  log: (line: string) => void,
): Promise<void> {
  const issued = await issueSetupToken(orgs, now)
  if (!issued.ok) log(`Wica could not issue a setup token: ${issued.failure._tag}`)
  else if (issued.value !== null) log(setupTokenMessage(issued.value))
}

/**
 * Makes the account `who` names an administrator of this Wica, from a command run on the server:
 * the way back in when nobody can administer it. `who` is the email address the account signs in
 * with, which Wica knows once a provider or a confirmation vouched for it, or the account's id,
 * which `GET /api/me` shows. Answers the line to print.
 */
export async function grantAdministrator(
  stores: {
    readonly people: Pick<PeopleStore, 'byEmail' | 'get'>
    readonly orgs: Pick<OrgStore, 'setInstanceAdmin'>
  },
  who: string,
): Promise<{ readonly ok: boolean; readonly line: string }> {
  const named = who.trim()
  let personId: string
  if (named.includes('@')) {
    const found = await stores.people.byEmail(named)
    if (!found.ok) return { ok: false, line: 'Wica could not read its accounts.' }
    if (found.value.length > 1)
      return { ok: false, line: `Several accounts sign in with ${named}, so Wica named none.` }
    const [only] = found.value
    if (only === undefined)
      return {
        ok: false,
        line: `No account has the confirmed address ${named}. Give the account's id instead.`,
      }
    personId = only
  } else {
    const found = await stores.people.get(named)
    if (!found.ok) return { ok: false, line: 'Wica could not read its accounts.' }
    if (found.value === null) return { ok: false, line: `No account has the id ${named}.` }
    personId = named
  }
  const set = await stores.orgs.setInstanceAdmin(personId, true)
  if (!set.ok) return { ok: false, line: 'Wica could not write the administrator.' }
  return { ok: true, line: `The account ${named} now administers this Wica.` }
}

/** The settings a command on the server removes, under the names it takes. */
export const REMOVABLE_SETTINGS = (Object.keys(DEFAULT_SETTINGS) as SettingName[]).filter(
  (name) => name !== 'files',
)

/**
 * Puts the setting `name` back to what it was before an administrator set it, from a command run on
 * the server, for when nobody can reach the screen. Its saved secrets go, whether Wica can still
 * read them or not. Answers the line to print.
 */
export async function removeSetting(
  settings: Pick<InstanceSettings, 'change'>,
  name: string,
): Promise<{ readonly ok: boolean; readonly line: string }> {
  if (name === 'files')
    return {
      ok: false,
      line: 'Wica would no longer find its files without this setting, so it stays. An administrator changes it on the screen.',
    }
  const known = REMOVABLE_SETTINGS.find((it) => it === name)
  if (known === undefined)
    return {
      ok: false,
      line: `Wica has no setting named ${name}. It has ${REMOVABLE_SETTINGS.join(', ')}.`,
    }
  const removed = await settings.change(known, () => DEFAULT_SETTINGS[known])
  if (!removed.ok) return { ok: false, line: `Wica could not remove it: ${removed.failure._tag}.` }
  return {
    ok: true,
    line: `The setting ${name} is removed. A Wica that runs follows within a few seconds.`,
  }
}
