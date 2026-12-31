// The people a turn of an agent was asked by (ADR 0082), as its principal and what it starts carry
// them. Pure.

import type { Principal } from '../auth/port.ts'

/**
 * Stands for whoever asked when nothing says who it was. They reach nothing beyond the agent itself,
 * so what is missing from a record never gives a right (ADR 0082).
 */
export const UNKNOWN_ASKER = '?'

/** The people in any of the lists, each once. */
export const union = (...lists: readonly (readonly string[])[]): readonly string[] => [
  ...new Set(lists.flat()),
]

/** The people other than the agent's owner who asked for what the principal does; none for a person. */
export const askersIn = (principal: Principal): readonly string[] =>
  principal.kind === 'agent' ? (principal.askedBy ?? []) : []

/**
 * Those of them whose words the agent only read before its turn began (ADR 0082): they limit the turn,
 * and count no more once the agent has answered.
 */
export const readIn = (principal: Principal): readonly string[] =>
  principal.kind === 'agent' ? (principal.read ?? []) : []

/** Whether what is refused in the turn is refused again each time the timer that began it fires. */
export const isRepeated = (principal: Principal): boolean =>
  principal.kind === 'agent' && principal.repeats === true

/** Whether nobody but the owner asked for the turn, which words the agent read limit all the same. */
export const isLimitedByReading = (principal: Principal): boolean => {
  const askers = askersIn(principal)
  return askers.length > 0 && askers.every((id) => readIn(principal).includes(id))
}

/** Those whose words had `principal` do what it does, without those whose words it only read. */
export const begunIn = (principal: Principal): readonly string[] =>
  askersIn(principal).filter((id) => !readIn(principal).includes(id))

/**
 * Whom what `principal` starts in a room of `owner` is asked by: whoever asked it, and itself, but
 * for the owner, who asks nothing of themself.
 */
export const askersFor = (principal: Principal, owner: string): readonly string[] =>
  union(askersIn(principal), [principal.personId]).filter((id) => id !== owner)
