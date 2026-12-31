// What both dialects share: how a mark is kept in a row, what a write changes, and the entries of
// the person's index it leads to.

import {
  INDEX_SEEN_PREFIX,
  mergeSeen,
  roomGivenIn,
  type SeenMark,
} from '@workers-intelligence-commons/wica-client/api'
import { journalOf } from '@workers-intelligence-commons/wica-client/protocol'
import type { ChangeInput } from '../../sync/port.ts'

export type SeenRow = { readonly journal: string; readonly upTo: number; readonly alone: string }

export const toMark = ({ journal, upTo, alone }: SeenRow): SeenMark => ({
  journal,
  upTo,
  alone: JSON.parse(alone) as number[],
})

/** The room a mark is about, whichever database holds it. */
export const roomOf = (journal: string): string =>
  roomGivenIn(journal) ?? journalOf(journal).conversationId

export const encodeAlone = (mark: SeenMark): string => JSON.stringify(mark.alone)

/** `marks` with one for each journal, in the order of the journals, so that two writes that wait
 * for each other's rows never wait in a circle. */
export function onePerJournal(marks: readonly SeenMark[]): readonly SeenMark[] {
  const found = new Map<string, SeenMark>()
  for (const mark of marks)
    found.set(mark.journal, mergeSeen(found.get(mark.journal) ?? null, mark))
  return [...found.values()].toSorted((a, b) => (a.journal < b.journal ? -1 : 1))
}

/** What `row` becomes with `mark`, or `null` when it already holds it all. */
export function grown(row: SeenRow | undefined, mark: SeenMark): SeenMark | null {
  const before = row === undefined ? null : toMark(row)
  const after = mergeSeen(before, mark)
  return before !== null && before.upTo === after.upTo && before.alone.length === after.alone.length
    ? null
    : after
}

export const entryOf = (mark: SeenMark): ChangeInput => ({
  key: `${INDEX_SEEN_PREFIX}${mark.journal}`,
  value: { journal: mark.journal, upTo: mark.upTo, alone: [...mark.alone] },
})
export const goneEntry = (journal: string): ChangeInput => ({
  key: `${INDEX_SEEN_PREFIX}${journal}`,
  value: null,
})
