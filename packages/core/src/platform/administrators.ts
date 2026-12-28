// How a server names this Wica's first administrator, and how whoever runs it recovers access
// (ADR 0040): the storage is the only source of who administers. Whoever runs it also lets anyone in
// (ADR 0081), and removes a setting that keeps everyone out of the screen (ADR 0080).

import { EMAILED_LINK_MS } from '../auth/links.ts'
import type { PasswordStore, PeopleStore, Person, SignIn } from '../auth/port.ts'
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

/** What a command answers: the lines to print, and whether it did what was asked. */
export type Said = { readonly ok: boolean; readonly line: string }

type Accounts = {
  readonly people: Pick<PeopleStore, 'byEmail' | 'get' | 'setDeactivated'>
  readonly passwords: Pick<PasswordStore, 'ofAddress'>
  readonly orgs: Pick<OrgStore, 'setInstanceAdmin' | 'instanceAdmins'>
}

const unread: Said = { ok: false, line: 'Wica could not read its accounts.' }

/** Each account on its line, for whoever runs the command to choose from. */
async function lines(people: Accounts['people'], ids: Iterable<string>): Promise<string[]> {
  return Promise.all(
    [...ids].map(async (id) => {
      const found = await people.get(id)
      if (!found.ok || found.value === null) return `- ${id}`
      const { name, createdAt } = found.value
      return `- ${id}, ${name}, made on ${createdAt.toISOString().slice(0, 10)}`
    }),
  )
}

/**
 * The account `who` names, by its id or its email address. An address nobody confirmed, as on a Wica
 * that sends no email, names an account while only one signs in with it; otherwise the answer lists
 * them. When nobody has it, the answer lists the administrators, whose address may be unknown.
 */
async function accountOf(stores: Accounts, who: string): Promise<Person | Said> {
  const byAddress = who.includes('@')
  const confirmed = byAddress ? await stores.people.byEmail(who) : { ok: true as const, value: who }
  if (!confirmed.ok) return unread
  let ids = confirmed.value === null ? [] : [confirmed.value]
  if (ids.length === 0) {
    const typed = await stores.passwords.ofAddress(who)
    if (!typed.ok) return unread
    ids = typed.value.map(({ personId }) => personId)
  }
  if (ids.length > 1)
    return {
      ok: false,
      line: [
        `Several accounts sign in with ${who}, which none of them confirmed. Give the id of the right one:`,
        ...(await lines(stores.people, ids)),
      ].join('\n'),
    }
  const found = await stores.people.get(ids[0] ?? '')
  if (!found.ok) return unread
  if (found.value !== null) return found.value
  const admins = await stores.orgs.instanceAdmins()
  const known = admins.ok ? await lines(stores.people, admins.value) : []
  return {
    ok: false,
    line: [
      `No account has the ${byAddress ? 'address' : 'id'} ${who}.`,
      ...(known.length === 0
        ? []
        : ['The administrators of this Wica, whose id also works here:', ...known]),
    ].join('\n'),
  }
}

/**
 * Makes the account `who` names an administrator of this Wica, from a command run on the server:
 * the way back in when nobody can administer it.
 */
export async function grantAdministrator(stores: Accounts, who: string): Promise<Said> {
  const person = await accountOf(stores, who.trim())
  if ('line' in person) return person
  const set = await stores.orgs.setInstanceAdmin(person.id, true)
  if (!set.ok) return { ok: false, line: 'Wica could not write the administrator.' }
  return { ok: true, line: `The account of ${person.name} now administers this Wica.` }
}

/**
 * Gives a link that lets the account `who` names in, once and soon, from a command run on the server
 * and without any email (ADR 0081): whoever runs Wica can always let someone in. Someone who had no
 * access any more has it again. With an SSO, the link ties an account from before to whom the SSO
 * says they are; for someone it knows already, the answer says where they come in.
 */
export async function giveSignInLink(
  stores: Accounts,
  who: string,
  signIn: Pick<SignIn, 'linkFor' | 'ties' | 'awaited'>,
): Promise<Said> {
  if (signIn.linkFor === undefined) return { ok: false, line: 'This Wica gives no link.' }
  const person = await accountOf(stores, who.trim())
  if ('line' in person) return person
  if (signIn.ties) {
    const awaited = await signIn.awaited?.()
    if (!awaited?.ok) return unread
    if (![...awaited.value.people, ...awaited.value.cut].some((it) => it.id === person.id))
      return {
        ok: false,
        line: `${person.name} comes in to this Wica through its SSO, which knows this account, so there is no link to give: let that person in there. If the SSO is gone for good, set WICA_SIGN_IN to wica, remove the three WICA_SSO_ variables, start Wica again, then run this command again.`,
      }
  }
  const link = await signIn.linkFor(person.id, { lastsMs: EMAILED_LINK_MS })
  if (!link.ok || link.value === null) return { ok: false, line: 'Wica could not keep the link.' }
  let back = ''
  if (person.deactivatedAt !== null && !signIn.ties) {
    const again = await stores.people.setDeactivated(person.id, null)
    if (!again.ok) return { ok: false, line: 'Wica could not give that person their access back.' }
    back = ' They had no access any more, and have it again.'
  }
  const minutes = EMAILED_LINK_MS / 60_000
  if (signIn.ties)
    return {
      ok: true,
      line: `Whoever opens this link and comes in through the SSO has the account of ${person.name} from then on. It works once, within ${minutes} minutes, so give it to nobody else.\n${link.value.url}`,
    }
  return {
    ok: true,
    line: `This link lets ${person.name} in, once, within ${minutes} minutes.${back} Whoever opens it is in as them, so give it to nobody else.\n${link.value.url}`,
  }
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
