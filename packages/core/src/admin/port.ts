// The administration of Wica (ADR 0020): organizations, their members and roles, the instance's
// admins, and the caps of the levels above agents (ADR 0005). This file names what its services need
// from the rest of Wica, which the composition gives them.

import type { PeopleStore, SessionStore, SignInMethod, SignUpStore } from '../auth/port.ts'
import type { Erasure } from '../account/port.ts'
import type { Authorization } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Quotas } from '../quotas/port.ts'

export type AdminOptions = {
  /** Decides every call before it acts. */
  readonly authorization: Authorization
  readonly orgs: OrgStore
  /** Sets and reads the caps; the quotas check that a path and a cap are valid. */
  readonly quotas: Pick<Quotas, 'setCap' | 'spending'>
  /** Wica's clock, which dates new organizations. */
  readonly now: () => Date
  /**
   * The accounts the admins list, the names of members, and the people an organization's admins
   * add by their email address.
   */
  readonly people: Pick<PeopleStore, 'list' | 'identities' | 'byEmail'>
  /** Ends the sessions of an account whose password an admin set. */
  readonly sessions: Pick<SessionStore, 'closeAll'>
  /** Who may create an account, which the admins set (ADR 0036). */
  readonly signUp: SignUpStore
  /**
   * The method of Wica's own accounts when it sends no email, so that an admin sets a forgotten
   * password; `undefined` while admins set none.
   */
  readonly passwords: () => Pick<SignInMethod, 'id' | 'setPassword'> | undefined
  /** Erases an account an administrator deletes; absent, the route answers `NotOffered`. */
  readonly erasure?: Erasure
}
