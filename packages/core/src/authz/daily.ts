// The daily count the rules give someone, such as a guest's (ADR 0040, 0087): the one place that
// counts whatever makes a model answer for them, whether they act or something they asked for wakes
// it, since the owner of the conversation pays for each answer.

import type { AuthStores, Principal } from '../auth/port.ts'
import { ok, type Result } from '../result.ts'
import type { Authorization } from './actions.ts'

/**
 * Counts one answer the principal has a model make; `false` when none is left today. `woken`: something
 * woke an agent for them, and they did nothing themselves.
 */
export type CountAnswer = (
  principal: Principal,
  woken?: boolean,
) => Promise<Result<boolean, { readonly _tag: string }>>

/** Gives back one answer counted for the principal, for an action refused before any model was called. */
export type GiveBackAnswer = (principal: Principal) => Promise<unknown>

const keyOf = ({ personId }: Principal) => `person:${personId}`
const dayOf = (at: Date) => at.toISOString().slice(0, 10)

export const giveBackAnswers =
  (guests: Pick<AuthStores['guests'], 'giveBack'>, now: () => Date): GiveBackAnswer =>
  (principal) =>
    guests.giveBack(keyOf(principal), dayOf(now()))

export function countAnswers({
  authorization,
  guests,
  now,
}: {
  readonly authorization: Pick<Authorization, 'limits' | 'isGuest'>
  readonly guests: Pick<AuthStores['guests'], 'count' | 'forgetCountsBefore' | 'markActive'>
  readonly now: () => Date
}): CountAnswer {
  return async (principal, woken = false) => {
    const limits = await authorization.limits(principal)
    if (!limits.ok) return limits
    const { dailyMessages } = limits.value
    if (dailyMessages === null) return ok(true)
    const { personId } = principal
    const day = dayOf(now())
    // The counts of earlier days are of no use any more. Forgetting them can fail and be done the
    // next time: the count of today does not depend on it.
    await guests.forgetCountsBefore(day)
    const counted = await guests.count([keyOf(principal)], day, dailyMessages)
    // A timer must not keep for ever a guest who never comes back, and what pays for them.
    if (!counted.ok || !counted.value || woken) return counted
    const guest = await authorization.isGuest(personId)
    if (!guest.ok) return guest
    if (!guest.value) return counted
    // The guest is active today, so Wica keeps it for 30 more days (ADR 0029, 0040).
    const marked = await guests.markActive(personId, now())
    return marked.ok ? counted : marked
  }
}
