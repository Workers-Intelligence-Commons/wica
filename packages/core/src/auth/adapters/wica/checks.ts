// Checking a password takes a processor on purpose, so only a few are checked at once, and the
// others wait their turn: each place they come from in turn, so that a crowd of tries from one makes
// nobody else wait behind it, and no more than a small number, past which a try is refused at once.

import type { PasswordHasher } from '../../port.ts'

/** Too many passwords wait already. */
export class TooBusy extends Error {}

export type Bounds = {
  readonly atOnce: number
  /** How many may wait among those Wica knows, and as many among the others. */
  readonly waiting: number
  /** How many may wait from one place, or for one person Wica knows. */
  readonly fromOne: number
}

const BOUNDS: Bounds = { atOnce: 2, waiting: 40, fromOne: 8 }

/** Where a check comes from when Wica cannot tell: many people may be there. */
export const NOWHERE = ''
/**
 * Where a check comes from when Wica knows the person already: a crowd of strangers takes no place of
 * theirs. It is the person and not their browser, since one person may have as many as they want.
 */
export const knownPlace = (personId: string) => `known ${personId}`
const isKnown = (from: string) => from.startsWith('known ')

/** `hasher`, whose work is asked for from a place, and throws `TooBusy` when it cannot wait. */
export function boundedChecks(hasher: PasswordHasher, bounds: Bounds = BOUNDS) {
  type Waiting = { readonly start: () => void; readonly refuse: () => void }
  /** What waits, by place, the place whose turn is next first. */
  const waiting = new Map<string, Waiting[]>()
  let running = 0
  /** Whether the last that started was of someone Wica knows. */
  let known = false

  /**
   * Whether one more from `from` may wait. When no more may, the place with the most gives one up for
   * a place that has fewer, so whoever fills the line keeps nobody else out of it.
   */
  const room = (from: string, those: readonly Waiting[]): boolean => {
    if (from !== NOWHERE && those.length >= bounds.fromOne) return false
    const same = [...waiting].filter(([place]) => isKnown(place) === isKnown(from))
    if (same.reduce((sum, [, all]) => sum + all.length, 0) < bounds.waiting) return true
    const [, most] = same.reduce((a, b) => (b[1].length > a[1].length ? b : a))
    if (most.length <= those.length + 1) return false
    most.pop()?.refuse()
    return true
  }

  const next = () => {
    if (running >= bounds.atOnce) return
    // Those Wica knows and the others start in turn, however many the others are.
    const line = [...waiting]
    const first = line.find(([place]) => isKnown(place) !== known) ?? line[0]
    if (first === undefined) return
    const [from, those] = first
    known = isKnown(from)
    const turn = those.shift()
    // The place goes behind the others.
    waiting.delete(from)
    if (those.length > 0) waiting.set(from, those)
    running++
    turn?.start()
  }

  const inTurn = async <A>(from: string, work: () => Promise<A>): Promise<A> => {
    const those = waiting.get(from) ?? []
    if (running >= bounds.atOnce) {
      if (!room(from, those)) throw new TooBusy()
      await new Promise<void>((start, refuse) => {
        those.push({ start, refuse: () => refuse(new TooBusy()) })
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
