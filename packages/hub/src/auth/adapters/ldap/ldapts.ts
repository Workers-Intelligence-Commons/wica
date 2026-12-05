import { AndFilter, Client, EqualityFilter, type Filter } from 'ldapts'
import type { Directory } from './method.ts'

// The `Directory` of an LDAP server, through ldapts. It needs TCP sockets, so it runs on Compose
// and locally. The hub binds with its service account, finds the person's entry by their
// username, then binds as that entry with the password they gave.

export type LdapOptions = {
  /** `ldaps://host:636`, or `ldap://` for a server inside a trusted network. */
  readonly url: string
  /** The service account that searches the directory. */
  readonly bindDn: string
  readonly bindPassword: string
  /** Where people's entries are. */
  readonly baseDn: string
  /** The attribute holding the username: `uid`, or `sAMAccountName` on Active Directory. */
  readonly userAttribute?: string
  /** The attribute holding the display name. */
  readonly nameAttribute?: string
  /** The object class of people's entries, to restrict the search. */
  readonly objectClass?: string
  readonly timeoutMs?: number
}

const first = (value: unknown): string | null => {
  const one = Array.isArray(value) ? value[0] : value
  return typeof one === 'string' && one !== '' ? one : null
}

export function ldaptsDirectory(options: LdapOptions): Directory {
  const userAttribute = options.userAttribute ?? 'uid'
  const nameAttribute = options.nameAttribute ?? 'cn'
  const client = () =>
    new Client({
      url: options.url,
      timeout: options.timeoutMs ?? 10_000,
      connectTimeout: options.timeoutMs ?? 10_000,
    })

  return {
    async verify(username, password) {
      const service = client()
      let entry: { dn: string; subject: string; name: string } | null = null
      try {
        await service.bind(options.bindDn, options.bindPassword)
        // The filter classes escape the username, so it cannot change the search.
        const byName: Filter = new EqualityFilter({ attribute: userAttribute, value: username })
        const filter = options.objectClass
          ? new AndFilter({
              filters: [
                new EqualityFilter({ attribute: 'objectClass', value: options.objectClass }),
                byName,
              ],
            })
          : byName
        const { searchEntries } = await service.search(options.baseDn, {
          scope: 'sub',
          filter,
          attributes: [userAttribute, nameAttribute],
          sizeLimit: 2,
        })
        const [found] = searchEntries
        if (searchEntries.length === 1 && found) {
          const subject = first(found[userAttribute]) ?? username
          entry = { dn: found.dn, subject, name: first(found[nameAttribute]) ?? subject }
        }
      } finally {
        await service.unbind().catch(() => undefined)
      }
      if (entry === null) return null

      const person = client()
      try {
        await person.bind(entry.dn, password)
        return { subject: entry.subject, name: entry.name }
      } catch (error) {
        // A wrong password is code 49, invalid credentials; anything else is the directory's.
        if ((error as { code?: unknown }).code === 49) return null
        throw error
      } finally {
        await person.unbind().catch(() => undefined)
      }
    },
  }
}
