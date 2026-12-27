// Checking a password takes a processor on purpose, so only a few are checked at once, and the
// others wait their turn: each place they come from in turn, so that a crowd of tries from one makes
// nobody else wait behind it, and no more than a small number, past which a try is refused at once.

import type { PasswordHasher } from '../../port.ts'

/** Too many passwords wait already. */
export class TooBusy extends Error {}

export type Bounds = {
  readonly atOnce: number
  /** How many may wait in all, and from one place; one Wica knows counts in no total. */
  readonly waiting: number
  readonly fromOne: number
}

const BOUNDS: Bounds = { atOnce: 2, waiting: 40, fromOne: 8 }

/** Where a check comes from when Wica cannot tell: many people may be there. */
export const NOWHERE = ''
/** Where a check comes from when it is someone Wica knows already: a crowd takes no place of theirs. */
export const knownPlace = (name: string) => `known ${name}`
const isKnown = (from: string) => from.startsWith('known ')

/** `hasher`, whose work is asked for from a place, and throws `TooBusy` when it cannot wait. */
export function boundedChecks(hasher: PasswordHasher, bounds: Bounds = BOUNDS) {
  /** What waits, by place, the place whose turn is next first. */
  const waiting = new Map<string, (() => void)[]>()
  let running = 0
  const count = () =>
    [...waiting].reduce((sum, [from, those]) => sum + (isKnown(from) ? 0 : those.length), 0)

  const next = () => {
    const [first] = waiting
    if (first === undefined || running >= bounds.atOnce) return
    const [from, those] = first
    const start = those.shift()
    // The place goes behind the others.
    waiting.delete(from)
    if (those.length > 0) waiting.set(from, those)
    running++
    start?.()
  }

  const inTurn = async <A>(from: string, work: () => Promise<A>): Promise<A> => {
    const those = waiting.get(from) ?? []
    if (running >= bounds.atOnce) {
      const full = !isKnown(from) && count() >= bounds.waiting
      if (full || (from !== NOWHERE && those.length >= bounds.fromOne)) throw new TooBusy()
      await new Promise<void>((start) => {
        those.push(start)
        waiting.set(from, those)
      })
    } else running++
    try {
      return await work()
    } finally {
      running--
      next()
    }
  }

  return {
    hash: (from: string, password: string, beside?: readonly string[]) =>
      inTurn(from, () => hasher.hash(password, beside)),
    verify: (from: string, password: string, hashes: readonly string[]) =>
      inTurn(from, () => hasher.verify(password, hashes)),
    outdated: hasher.outdated,
  }
}
