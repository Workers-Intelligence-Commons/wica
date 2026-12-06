// The administration of the hub (ADR 0020): organizations, their members and roles, the instance's
// admins, and the caps of the levels above agents (ADR 0005). This file names what its routes need
// from the rest of the hub, which the composition gives them.

import type { Authenticator } from '../auth/port.ts'
import type { Authorization } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Quotas } from '../quotas/port.ts'

export type AdminOptions = {
  readonly authenticator: Authenticator
  /** Decides every route before it acts. */
  readonly authorization: Authorization
  readonly orgs: OrgStore
  /** Sets the caps; the quotas check that a path and a cap are valid. */
  readonly quotas: Pick<Quotas, 'setCap'>
  /** The hub's clock, which dates new organizations. */
  readonly now: () => Date
}
