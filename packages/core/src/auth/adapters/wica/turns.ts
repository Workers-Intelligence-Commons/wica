// How often something may be done: a password tried, an email asked for. Each thing counted has a
// name, and a rate: so many at once, then one more each time a while has passed. Nothing a person
// does wipes a count, since someone else's safety may rest on it: it only empties with time, and
// Wica then forgets it. A turn that turned out to be harmless is given back.

import { fail, ok, type Result } from '../../../result.ts'
import type { SignInTryStore, StorageFailure } from '../../port.ts'
import type { Blind } from '../../blind.ts'

const MINUTE = 60_000

export type Rate = { readonly atOnce: number; readonly everyMs: number }
export type Counted = { readonly name: string; readonly rate: Rate }

export type Turn = {
  /** Gives the turn back. */
  readonly back: () => Promise<Result<void, StorageFailure>>
}

/** How many times a count is read again when others write it at the same moment. */
const AGAIN = 12

export function turns(store: SignInTryStore, blind: Blind, now: () => Date) {
  /** Takes one of `counted`; the moment to come back at when there is none left. */
  async function one({ name, rate }: Counted): Promise<Result<Turn | Date, StorageFailure>> {
    const key = await blind(name)
    if (!key.ok) return key
    const at = now().getTime()
    const move = async (
      by: number,
      full: number | null,
    ): Promise<Result<Date | null, StorageFailure>> => {
      for (let i = 0; i < AGAIN; i++) {
        const found = await store.read(key.value)
        if (!found.ok) return found
        // What is counted is kept as the moment when nothing of it is left.
        const empty = Math.max(at, found.value?.at.getTime() ?? at) + by
        if (full !== null && empty - at > full) return ok(new Date(empty - full))
        if (full === null && found.value === null) return ok(null)
        const counted = found.value?.count ?? 0
        const written = await store.count(key.value, counted, counted + 1, new Date(empty))
        if (!written.ok) return written
        if (written.value) return ok(null)
      }
      return ok(full === null ? null : new Date(at + 1000))
    }
    const taken = await move(rate.everyMs, rate.atOnce * rate.everyMs)
    if (!taken.ok) return taken
    if (taken.value !== null) return ok(taken.value)
    return ok({
      back: async () => {
        const given = await move(-rate.everyMs, null)
        return given.ok ? ok(undefined) : given
      },
    })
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

/** What a password tried at `address` counts against. */
export const passwordTurns = (address: string, source: Source): readonly Counted[] => [
  ...(source === null
    ? []
    : [
        // From one place, too few for that place alone to use up what everyone may try.
        { name: `password ${address} from ${source}`, rate: { atOnce: 10, everyMs: 15 * MINUTE } },
        // Whatever the address: a school has many people behind one.
        { name: `passwords from ${source}`, rate: { atOnce: 200, everyMs: 20_000 } },
      ]),
  { name: `password ${address}`, rate: { atOnce: 60, everyMs: 5 * MINUTE } },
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
