// What keeps the answers of the permissions (ADR 0084).

import type { Result } from '../result.ts'
import type {
  Answer,
  Asker,
  Permission,
  PermissionFailure,
  PermissionLevel,
  PermissionTarget,
} from './answers.ts'

export interface PermissionStore {
  /** The answers set at one level, by what they hold for. */
  at(level: PermissionLevel): Promise<Result<readonly Permission[], PermissionFailure>>
  /** Every answer that may hold for a call of `asker`, at any level. */
  reaching(asker: Asker): Promise<Result<readonly Permission[], PermissionFailure>>
  /** Every answer the person set: their own, their agents' and their programs'. */
  ofPerson(personId: string): Promise<Result<readonly Permission[], PermissionFailure>>
  /**
   * Sets the answer of a level on a target, or with `null` leaves it to the levels above. It fails
   * when the level or the target names something that does not exist.
   */
  set(
    level: PermissionLevel,
    on: PermissionTarget,
    answer: Answer | null,
  ): Promise<Result<void, PermissionFailure | { readonly _tag: 'NotFound' }>>
  /** Forgets every answer of a level, such as those of a program the person disconnected. */
  forget(level: PermissionLevel): Promise<Result<void, PermissionFailure>>
  /** Whether the person was told what YOLO means. */
  warned(personId: string): Promise<Result<boolean, PermissionFailure>>
  /** Keeps that they were. */
  warn(personId: string, at: Date): Promise<Result<void, PermissionFailure>>
}
