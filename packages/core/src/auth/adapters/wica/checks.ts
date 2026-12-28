// Checking a password takes a processor on purpose, so only a few are checked at once, and the
// others wait their turn: each place they come from in turn, so that a crowd of tries from one makes
// nobody else wait behind it, and no more than a small number. Past it, one of those who wait goes
// out at random for each that comes: were the last always refused, whoever holds the line would keep
// everyone else out of it.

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

  /** Refuses one of `lines` at random. */
  const refuseOneOf = (lines: readonly Waiting[][]) => {
    const all = lines.flatMap((line) => line.map((it) => ({ line, it })))
    const out = all[Math.floor(Math.random() * all.length)]
    if (out === undefined) return
    out.line.splice(out.line.indexOf(out.it), 1)
    out.it.refuse()
  }

  /**
   * Makes room for one more from `from`: at the cost of its own place when that one has all it may,
   * and of the places with the most when the line is full.
   */
  const makeRoom = (from: string, those: Waiting[]) => {
    if (from !== NOWHERE && those.length >= bounds.fromOne) return refuseOneOf([those])
    const same = [...waiting].filter(([place]) => isKnown(place) === isKnown(from))
    const lines = same.map(([, line]) => line)
    if (lines.reduce((sum, line) => sum + line.length, 0) < bounds.waiting) return
    const most = Math.max(...lines.map((line) => line.length))
    refuseOneOf(lines.filter((line) => line.length === most))
    for (const [place, line] of same) if (line.length === 0) waiting.delete(place)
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
    if (running >= bounds.atOnce) {
      const those = waiting.get(from) ?? []
      makeRoom(from, those)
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
