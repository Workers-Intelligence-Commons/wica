// The daily count the rules give someone, such as a guest's (ADR 0040, 0087): the one place that
// counts whatever makes a model answer for them, whether they act or something they asked for wakes
// it, since the owner of the conversation pays for each answer.

import type { AuthStores, Principal } from '../auth/port.ts'
import { ok, type Result } from '../result.ts'
import type { Authorization } from './actions.ts'

/** Counts one answer the principal has a model make; `false` when none is left today. */
export type CountAnswer = (
  principal: Principal,
) => Promise<Result<boolean, { readonly _tag: string }>>

export function countAnswers({
  authorization,
  guests,
  now,
}: {
  readonly authorization: Pick<Authorization, 'limits' | 'isGuest'>
  readonly guests: Pick<AuthStores['guests'], 'count' | 'forgetCountsBefore' | 'markActive'>
  readonly now: () => Date
}): CountAnswer {
  return async (principal) => {
    const limits = await authorization.limits(principal)
    if (!limits.ok) return limits
    const { dailyMessages } = limits.value
    if (dailyMessages === null) return ok(true)
    const { personId } = principal
    const day = now().toISOString().slice(0, 10)
    // The counts of earlier days are of no use any more. Forgetting them can fail and be done the
    // next time: the count of today does not depend on it.
    await guests.forgetCountsBefore(day)
    const counted = await guests.count([`person:${personId}`], day, dailyMessages)
    if (!counted.ok || !counted.value) return counted
    const guest = await authorization.isGuest(personId)
    if (!guest.ok) return guest
    if (!guest.value) return counted
    // The guest is active today, so Wica keeps it for 30 more days (ADR 0029, 0040).
    const marked = await guests.markActive(personId, now())
    return marked.ok ? counted : marked
  }
}
