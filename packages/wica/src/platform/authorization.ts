// Wica's authorization as every platform chooses it: the fixed roles of ADR 0020 over the
// organizations its storage keeps, with the first admins the instance's setting names.

import type { Identity, PeopleStore } from '../auth/port.ts'
import { fixedRolesAuthorization } from '../authz/adapters/fixed-roles/authorization.ts'
import type { Authorization } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { ok } from '../result.ts'

export type AuthorizationSettings = {
  /**
   * The identities whose people are the instance's admins from the start, whatever the API
   * stores: the way an operator names the first admins before anyone can name others.
   */
  readonly firstAdmins?: readonly Identity[]
}

export function wicaAuthorization(
  orgs: OrgStore,
  people: Pick<PeopleStore, 'identities' | 'get'>,
  settings: AuthorizationSettings = {},
): Authorization {
  const firstAdmins = settings.firstAdmins ?? []
  return fixedRolesAuthorization({
    orgs,
    deactivated: async (personId) => {
      const found = await people.get(personId)
      if (!found.ok) return found
      return ok(found.value?.deactivatedAt != null)
    },
    firstAdmin: async (personId) => {
      if (firstAdmins.length === 0) return ok(false)
      const held = await people.identities(personId)
      if (!held.ok) return held
      return ok(
        held.value.some((identity) =>
          firstAdmins.some(
            (admin) => admin.provider === identity.provider && admin.subject === identity.subject,
          ),
        ),
      )
    },
  })
}
