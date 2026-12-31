// Wica's authorization as every platform chooses it: the fixed roles of ADR 0020 over the
// organizations and instance administrators its storage keeps, the only source of who administers
// (ADR 0040).

import type { PeopleStore } from '../auth/port.ts'
import { fixedRolesAuthorization } from '../authz/adapters/fixed-roles/authorization.ts'
import type { AccessStore, Authorization } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import { ok } from '../result.ts'

export type AuthorizationSettings = {
  /** Messages a guest may send a day now; Wica's default when absent. */
  readonly guestDailyMessages?: () => number
}

export function wicaAuthorization(
  orgs: OrgStore,
  people: Pick<PeopleStore, 'get' | 'isGuest'>,
  access: AccessStore,
  settings: AuthorizationSettings = {},
): Authorization {
  return fixedRolesAuthorization({
    orgs,
    access,
    guest: (personId) => people.isGuest(personId),
    deactivated: async (personId) => {
      const found = await people.get(personId)
      if (!found.ok) return found
      return ok(found.value?.deactivatedAt != null)
    },
    async hasBank(personId) {
      const found = await access.sharedWith({ personId, organizationIds: [] }, ['bank'])
      return found.ok ? ok(found.value.some(({ to }) => to.kind === 'person')) : found
    },
    ...(settings.guestDailyMessages === undefined
      ? {}
      : { guestDailyMessages: settings.guestDailyMessages }),
  })
}
