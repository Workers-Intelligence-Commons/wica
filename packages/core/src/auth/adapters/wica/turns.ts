// How often something may be done: a password tried, an email asked for. Each thing counted has a
// name, and a rate: so many at once, then one more each time a while has passed. Nothing a person
// does wipes a count, since someone else's safety may rest on it: it only empties with time, and
// Wica then forgets it. A turn that turned out to be harmless is given back.

import { fail, ok, type Result } from '../../../result.ts'
import type { Rate, SignInTryStore, StorageFailure } from '../../port.ts'
import type { Blind } from '../../blind.ts'
import { blockOf } from '../../place.ts'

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
    /** When a turn of `counted` may be taken; `null` for now. It takes none. */
    async next({ name, rate }: Counted): Promise<Result<Date | null, StorageFailure>> {
      const key = await blind(name)
      return key.ok ? store.next(key.value, rate, now()) : key
    },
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
        // From one line, whatever the places it has: too few as well, and more than one place alone.
        ...(blockOf(source) === null
          ? []
          : [
              {
                name: `password ${address} around ${blockOf(source)}`,
                rate: { atOnce: 30, everyMs: 10 * MINUTE },
              },
            ]),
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

const DAY = 24 * HOUR

/** The emails to people nobody knows, for the whole server, an hour: for anyone, then kept apart. */
const FOR_ANYONE = 120
const KEPT_APART = 80
/** Once used up, someone new may get no email. */
export const ANYONE: Counted = {
  name: 'emails to strangers',
  rate: { atOnce: FOR_ANYONE, everyMs: HOUR / FOR_ANYONE },
}
const APART: Counted = {
  name: 'emails to strangers from quiet places',
  rate: { atOnce: KEPT_APART, everyMs: HOUR / KEPT_APART },
}

/**
 * Every link asked for, whoever it is for. It empties as `ANYONE` does and nothing takes a turn there
 * without one here, so it is used up first: what is said from it says nothing of any address.
 */
export const LINKS_ASKED: Counted = { name: 'links asked for', rate: ANYONE.rate }
/** Marks for a day that someone new got no email because none was left. */
export const TURNED_AWAY: Counted = { name: 'turned away', rate: { atOnce: 1, everyMs: DAY } }
export const TURNED_AWAY_MS = DAY

/** The network around a place, which one person may have the whole of. */
const around = (place: string) => blockOf(place) ?? place.replace(/\.\d+$/u, '')

/** One way for an email that lets in to leave: what it counts against, and how long its link serves. */
export type LinkTurns = { readonly counted: readonly Counted[]; readonly long: boolean }

/**
 * The ways for an email that lets in to leave, the first that has turns left being taken. An address
 * gets a few a day, whoever asks. Past them, one whose link serves until the next day leaves when no
 * link serves any more, so its owner always has one, and others cannot fill their mailbox. A browser
 * the person came in with has turns of its own. For an address nobody knows, the whole server also
 * has a limit, a part of which is kept for places that asked little.
 */
export function linkTurns(
  address: string,
  source: Source,
  to: {
    readonly known: boolean
    /** Whether a link sent there still serves, or none is to be made. */
    readonly served: boolean
    /** Whether one still serves for longer than a new one usually would. */
    readonly lasting: boolean
    /** The browser that asks, when the person came in with it before. */
    readonly device: string | null
  },
): readonly LinkTurns[] {
  const apart = spaced(`email ${address}`)
  const few = { name: `emails ${address}`, rate: { atOnce: 6, everyMs: 4 * HOUR } }
  const own: readonly LinkTurns[] = [
    // The last email is the one people open, so its link serves as long as one before it.
    { counted: [apart, few], long: to.lasting },
    ...(to.served ? [] : [{ counted: [apart], long: true }]),
  ]
  if (to.known) {
    const device = { name: `emails by ${to.device}`, rate: { atOnce: 5, everyMs: 12 * MINUTE } }
    return to.device === null ? own : [...own, { counted: [device], long: to.lasting }]
  }
  const place =
    source === null
      ? []
      : [{ name: `emails from ${source}`, rate: { atOnce: 60, everyMs: MINUTE } }]
  const quiet = source && {
    name: `few emails from ${around(source)}`,
    rate: { atOnce: 4, everyMs: 15 * MINUTE },
  }
  return own.flatMap(({ counted, long }) => [
    { counted: [...counted, ...place, ANYONE], long },
    ...(quiet ? [{ counted: [...counted, ...place, quiet, APART], long }] : []),
  ])
}

/** What an email that confirms the address someone gives for their account counts against. */
export const confirmTurns = (personId: string, address: string): readonly Counted[] => [
  spaced(`confirm ${address} of ${personId}`),
  { name: `confirm of ${personId}`, rate: { atOnce: 10, everyMs: HOUR / 10 } },
]
