// How the look of a Wicamarade changes (ADR 0108). Pure.

import {
  type CrabWears,
  FIRST_LOOK,
  type LookAuthor,
  type RoomDecor,
} from '@workers-intelligence-commons/wica-client/api'
import { type Look, type LookState, picturesOf } from './port.ts'

/** How many changes one may undo: the state before each one is kept with the Wicamarade. */
export const UNDO_MAX = 30

/** The next version of `look`, whose images that nothing names any more are to leave. */
const next = (look: Look, now: LookState, before: readonly LookState[]): Look => {
  const made = { revision: look.revision + 1, now, before, leaving: [] }
  const named = picturesOf(made)
  const leaving = [...new Set([...look.leaving, ...picturesOf(look)])].filter(
    (file) => !named.has(file),
  )
  return { ...made, leaving }
}

/** What a look is made of, without who chose it. */
type Chosen = { readonly wears: CrabWears; readonly room: RoomDecor }

const same = (a: Chosen, b: Chosen) =>
  JSON.stringify([a.wears, a.room]) === JSON.stringify([b.wears, b.room])

/** The look once `by` chose `to`; the same one when nothing is different. */
export function changed(look: Look, to: Partial<Chosen>, by: LookAuthor, at: Date): Look {
  const chosen = { wears: to.wears ?? look.now.wears, room: to.room ?? look.now.room }
  if (same(chosen, look.now)) return look
  return next(
    look,
    { ...chosen, changed: { by, at: at.toISOString() } },
    [...look.before, look.now].slice(-UNDO_MAX),
  )
}

/** The look as it was before its last change; `null` when there is none to undo. */
export function undone(look: Look): Look | null {
  const last = look.before.at(-1)
  return last === undefined ? null : next(look, last, look.before.slice(0, -1))
}

/** The look as at the start, which one may undo as any other change. */
export const reset = (look: Look, by: LookAuthor, at: Date): Look =>
  changed(look, { wears: FIRST_LOOK.wears, room: FIRST_LOOK.room }, by, at)
