// What a Wicamarade's crab wears and what its room holds (ADR 0108), as the other modules hold it:
// it is kept with the Wicamarade, with what was there before each change.

import {
  type CrabWears,
  FIRST_LOOK,
  type LookAuthor,
  type LookView,
  type RoomDecor,
} from '@workers-intelligence-commons/wica-client/api'
import { writtenBy } from '../services/port.ts'

/** One state of the look, and who brought it; `null` for the start, which nobody chose. */
export type LookState = {
  readonly wears: CrabWears
  readonly room: RoomDecor
  readonly changed: { readonly by: LookAuthor; readonly at: string } | null
}

/** The look as it is kept. `revision` grows at each change, and a write names the one it read. */
export type Look = {
  readonly revision: number
  readonly now: LookState
  /** What was there before each change that still holds, the oldest first. */
  readonly before: readonly LookState[]
  /** The files nothing here names any more, until each is seen to be gone. */
  readonly leaving: readonly string[]
}

const { undoes: _undoes, ...START } = FIRST_LOOK

export const FIRST: Look = { revision: 0, now: START, before: [], leaving: [] }

/** What everyone who sees the room sees of it; `null` when nobody ever chose anything. */
export const lookView = (look: Look | null): LookView | null =>
  look === null || (look.now.changed === null && look.before.length === 0)
    ? null
    : { ...look.now, undoes: look.before.length > 0 }

/**
 * The same for what an agent may read: the words of its image are those of whoever hung it, when it
 * is a person. An image a Wicamarade hung does not say who asked it to.
 */
export function lookSeen(look: Look | null): LookView | null {
  const view = lookView(look)
  const picture = look?.now.room.picture
  if (look === null || view === null || !picture) return view
  const states = [...look.before, look.now]
  const other = states.findLastIndex(
    ({ room }) => room.picture?.file !== picture.file || room.picture.words !== picture.words,
  )
  const by = states[other + 1]?.changed?.by
  return writtenBy(view, by?.kind === 'person' ? [by.id] : [], ['words'])
}

/** The images the look names, now or in what one may go back to. */
export const picturesOf = (look: Look | null): ReadonlySet<string> =>
  new Set(
    look === null ? [] : [look.now, ...look.before].flatMap(({ room }) => room.picture?.file ?? []),
  )
