// The administration of Wica (ADR 0020): organizations, their members and roles, the instance's
// admins, and the caps of the levels above agents (ADR 0005). This file names what its routes need
// from the rest of Wica, which the composition gives them.

import type {
  Authenticator,
  PeopleStore,
  SessionStore,
  SignInMethod,
  SignUpStore,
} from '../auth/port.ts'
import type { PermissionRule } from '@workers-intelligence-commons/harness/permissions'
import type { Erasure } from '../account/port.ts'
import type { Authorization, RuleStore } from '../authz/port.ts'
import type { OrgStore } from '../orgs/port.ts'
import type { Quotas } from '../quotas/port.ts'

export type AdminOptions = {
  readonly authenticator: Authenticator
  /** Decides every route before it acts. */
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
   * password; absent, admins set none.
   */
  readonly passwords?: Pick<SignInMethod, 'id' | 'setPassword'>
  /** The rules on tool calls of the instance and the organizations (ADR 0040). */
  readonly rules: RuleStore
  /** Reads a body `{ rules }`, as the person's own rules are read; `null` when malformed. */
  readonly readRules: (body: unknown) => readonly PermissionRule[] | null
  /** Erases an account an administrator deletes; absent, the route answers `NotOffered`. */
  readonly erasure?: Erasure
}
