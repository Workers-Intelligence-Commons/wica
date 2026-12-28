// How often something may be done: a password tried, an email asked for. Each thing counted has a
// name, and a rate: so many at once, then one more each time a while has passed. Nothing a person
// does wipes a count, since someone else's safety may rest on it: it only empties with time, and
// Wica then forgets it. A turn that turned out to be harmless is given back.

import { fail, ok, type Result } from '../../../result.ts'
import type { Rate, SignInTryStore, StorageFailure } from '../../port.ts'
import type { Blind } from '../../blind.ts'

const MINUTE = 60_000

export type Counted = { readonly name: string; readonly rate: Rate }

export type Turn = {
  /** Gives the turn back. */
  readonly back: () => Promise<Result<void, StorageFailure>>
}

export function turns(store: SignInTryStore, blind: Blind, now: () => Date) {
  /** Takes one of `counted`; the moment to come back at when there is none left. */
  async function one({ name, rate }: Counted): Promise<Result<Turn | Date, StorageFailure>> {
    const key = await blind(name)
    if (!key.ok) return key
    const taken = await store.take(key.value, rate, now())
    if (!taken.ok) return taken
    return ok(taken.value ?? { back: () => store.giveBack(key.value, rate) })
  }

  return {
    /** Takes a turn of each of `counted`, or none of them and the moment to come back at. */
    async take(...counted: readonly Counted[]): Promise<Result<Turn | Date, StorageFailure>> {
      const forgotten = await store.forgetBefore(now())
      if (!forgotten.ok) return forgotten
      const held: Turn[] = []
      const back = async () => {
        for (const turn of held) {
          const given = await turn.back()
          if (!given.ok) return fail(given.failure)
        }
        return ok(undefined)
      }
      for (const it of counted) {
        const taken = await one(it)
        if (taken.ok && !(taken.value instanceof Date)) held.push(taken.value)
        else {
          const given = await back()
          return given.ok ? taken : given
        }
      }
      return ok({ back })
    },
  }
}

/** Where a request comes from, as far as Wica knows; `null` when it does not. */
export type Source = string | null

const HOUR = 60 * MINUTE

/**
 * What a password tried at `address` counts against. `long` says that it is as long as one chosen
 * now, which nobody finds at such a pace, while many places together would soon keep its person out
 * if it had the limit of a short one. A short one only opens an account from before the rule. The
 * count follows what is typed and not what the account has, so it says nothing of the account.
 */
export const passwordTurns = (
  address: string,
  source: Source,
  long: boolean,
): readonly Counted[] => [
  ...(source === null
    ? []
    : [
        // From one place, too few for that place alone to use up what everyone may try.
        { name: `password ${address} from ${source}`, rate: { atOnce: 10, everyMs: 15 * MINUTE } },
        // Whatever the address: a school has many people behind one.
        { name: `passwords from ${source}`, rate: { atOnce: 200, everyMs: 20_000 } },
      ]),
  long
    ? { name: `long password ${address}`, rate: { atOnce: 2000, everyMs: 5000 } }
    : { name: `password ${address}`, rate: { atOnce: 60, everyMs: 5 * MINUTE } },
]

/** What a password counts against on a device the person came in with before. */
export const deviceTurns = (device: string): readonly Counted[] => [
  { name: `device ${device}`, rate: { atOnce: 10, everyMs: 5 * MINUTE } },
]

/** What someone who gives their own password again, once in, counts against. */
export const ownTurns = (personId: string): readonly Counted[] => [
  { name: `own password ${personId}`, rate: { atOnce: 10, everyMs: 15 * MINUTE } },
]

const spaced = (name: string): Counted => ({ name, rate: { atOnce: 1, everyMs: MINUTE } })

/**
 * What an email that lets in counts against. One whose owner Wica knows, and who has no link that
 * still serves, always leaves, whatever others asked for. The others share what is left.
 */
export function linkTurns(
  address: string,
  source: Source,
  to: { readonly known: boolean; readonly served: boolean },
): readonly Counted[] {
  const apart = spaced(`email ${address}`)
  if (to.known && !to.served) return [apart]
  const own = { name: `emails ${address}`, rate: { atOnce: 5, everyMs: HOUR / 5 } }
  if (to.known) return [apart, own]
  return [
    apart,
    own,
    ...(source === null
      ? []
      : [{ name: `emails from ${source}`, rate: { atOnce: 60, everyMs: MINUTE } }]),
    { name: 'emails to strangers', rate: { atOnce: 200, everyMs: HOUR / 200 } },
  ]
}

/** What an email that confirms the address someone gives for their account counts against. */
export const confirmTurns = (personId: string, address: string): readonly Counted[] => [
  spaced(`confirm ${address} of ${personId}`),
  { name: `confirm of ${personId}`, rate: { atOnce: 10, everyMs: HOUR / 10 } },
]
