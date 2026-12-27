// How often a password is tried and an email is asked for. The count goes with the address, whether
// an account has it or not, so a wait tells nothing about accounts, and trying from several places
// at once gains nothing.

import { ok, type Result } from '../../../result.ts'
import type { SignInTryStore, StorageFailure } from '../../port.ts'
import { hashToken } from '../../tokens.ts'

const MINUTE = 60_000
/** Wrong passwords in a row that make nobody wait. */
const FREE = 5
/** Wrong passwords in a row after which only another way in opens the account. */
const MOST = 100
const LONGEST_WAIT = 60 * MINUTE
/** Emails to one address within an hour, and the least time between two. */
const EMAILS = 5
const BETWEEN_EMAILS = MINUTE
/** When what was tried is forgotten. */
const KEPT = 90 * 24 * 60 * MINUTE

/** How long after the last of `count` wrong passwords another one may be tried. */
export const waitAfter = (count: number): number =>
  count < FREE ? 0 : Math.min(2 ** Math.min(count - FREE, 10) * MINUTE, LONGEST_WAIT)

export type PasswordTurn =
  /** The password may be tried; `right` says that it was right. */
  | { readonly right: (alone: boolean) => Promise<Result<unknown, StorageFailure>> }
  /** It may not, until then, or `null` until the person came in another way. */
  | { readonly until: Date | null }

const passwordKey = (address: string) => hashToken(`password ${address.toLowerCase()}`)

export function signInTries(store: SignInTryStore, now: () => Date) {
  return {
    /** Takes a turn to try a password of `address`, counted as wrong until it is said right. */
    async password(address: string): Promise<Result<PasswordTurn, StorageFailure>> {
      const at = now()
      const forgotten = await store.forgetBefore(new Date(at.getTime() - KEPT))
      if (!forgotten.ok) return forgotten
      const key = await passwordKey(address)
      const found = await store.read(key)
      if (!found.ok) return found
      const { count, at: last } = found.value ?? { count: 0, at: at }
      if (count >= MOST) return ok({ until: null })
      const until = new Date(last.getTime() + waitAfter(count))
      if (until > at) return ok({ until })
      const taken = await store.count(key, count, count + 1, at)
      if (!taken.ok) return taken
      // Another password of this address is being tried at this very moment.
      if (!taken.value) return ok({ until: new Date(at.getTime() + 1000) })
      return ok({
        // Someone else may have typed the same address for an account of their own, and coming in
        // to it must not give them more tries at the others: only this one is taken back.
        right: (alone) =>
          alone || count === 0 ? store.forget(key) : store.count(key, count + 1, count, last),
      })
    },
    /** The person came in another way, so their password can be tried again. */
    passwordAgain: async (address: string) => store.forget(await passwordKey(address)),
    /** Whether an email may leave to `address` now, counted if so. */
    async email(address: string): Promise<Result<boolean, StorageFailure>> {
      const at = now()
      const key = await hashToken(`email ${address.toLowerCase()}`)
      const found = await store.read(key)
      if (!found.ok) return found
      const since = found.value === null ? Infinity : at.getTime() - found.value.at.getTime()
      if (since < BETWEEN_EMAILS) return ok(false)
      const count = found.value?.count ?? 0
      if (since >= 60 * MINUTE) return store.count(key, count, 1, at)
      return count >= EMAILS ? ok(false) : store.count(key, count, count + 1, at)
    },
  }
}
