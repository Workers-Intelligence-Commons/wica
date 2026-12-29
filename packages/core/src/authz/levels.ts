// How far a thing is shared with someone who reads an access to it: the one place that says what a
// guest and a viewer of an organization have of it (ADR 0082, 0087), for whatever decides what they
// may do and whatever tells them.

import type { Access, AccessLevel } from '../access-rows.ts'
import type { Role } from '../orgs/port.ts'

/** What someone of this role has of a thing shared with their organization: a viewer only sees. */
export const levelInRole = (role: Role, level: AccessLevel): AccessLevel =>
  role === 'viewer' ? 'see' : level

/**
 * The level an access that reaches the person gives them; `null` for none. Everyone on this Wica is
 * everyone who has an account, so a guest has only what is shared with them by name or by a link.
 */
export function levelFor(
  who: { readonly guest: boolean; readonly organizations: ReadonlyMap<string, Role> },
  { to, level }: Pick<Access, 'to' | 'level'>,
): AccessLevel | null {
  if (to.kind === 'person') return level
  if (who.guest) return null
  if (to.kind === 'everyone') return level
  const role = who.organizations.get(to.organizationId)
  return role === undefined ? null : levelInRole(role, level)
}
