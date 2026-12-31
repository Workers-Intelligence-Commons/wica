// A note as the person reads and changes it a passage at a time (ADR 0111). Each change names the
// version that was read, so that nothing else is ever erased: when the note changed meanwhile, it
// is read again, and what was forgotten keeps its place only where that is still sure.

import type { ClientFailure, NoteView } from '@workers-intelligence-commons/wica-client'
import {
  changeFrom,
  followed,
  type Forgotten,
  type NoteState,
} from '@workers-intelligence-commons/wica-client/notes'
import { useResource, useWicaClient } from '@workers-intelligence-commons/wica-react'
import { useEffect, useRef, useState } from 'react'

export type HeldNote = NoteState & {
  readonly version: number
  /** What was forgotten and has no place to come back to any more. */
  readonly lost: readonly Forgotten[]
}

/** The notes the page holds, by path, so that one folded then opened again still undoes. */
export type HeldNotes = Map<string, HeldNote>

/** What came of a change: `changed` says that the note was another one, and nothing was erased. */
export type Outcome =
  | { readonly kind: 'done' }
  | { readonly kind: 'changed' }
  | { readonly kind: 'failed'; readonly failure: ClientFailure }

const DONE: Outcome = { kind: 'done' }

/** `held` with the note as it is now. */
function taken(
  held: HeldNote | undefined,
  note: NoteView,
  /** What a change whose answer was lost would have made of it. */
  unsure: NoteState | null,
): HeldNote {
  if (held === undefined) return { text: note.text, version: note.version, forgotten: [], lost: [] }
  if (note.version <= held.version) return held
  if (note.text === unsure?.text) return { ...held, ...unsure, version: note.version }
  const now = followed(held, note.text)
  const placed = new Set(now.forgotten.map(({ id }) => id))
  return {
    ...now,
    version: note.version,
    lost: [...held.lost, ...held.forgotten.filter(({ id }) => !placed.has(id))],
  }
}

export function useNote(path: string, kept: HeldNotes) {
  const client = useWicaClient()
  const read = useResource((c) => c.note(path), path)
  const [held, setHeld] = useState(() => kept.get(path))
  const busy = useRef(false)
  const unsure = useRef<NoteState | null>(null)
  const [working, setWorking] = useState(false)
  const hold = (next: HeldNote) => {
    kept.set(path, next)
    setHeld(next)
    return next
  }
  const note = read.state === 'ready' ? read.value : null
  useEffect(() => {
    if (note !== null) hold(taken(kept.get(path), note, unsure.current))
    // Only a note read again changes what is held.
  }, [note])

  /**
   * Makes the change once; one more time, for what still finds its place, with `again`. `back`: it
   * puts back what was forgotten.
   */
  async function attempt(
    make: (state: NoteState) => NoteState | null,
    again: boolean,
    back: boolean,
  ): Promise<Outcome> {
    const now = kept.get(path)
    const next = now === undefined ? null : make(now)
    if (now === undefined || next === null) return { kind: 'changed' }
    if (next.text === now.text) {
      hold({ ...now, ...next })
      return DONE
    }
    const written = await client.editNote(path, {
      ...changeFrom(now.text, next.text),
      version: now.version,
      ...(back ? { back } : {}),
    })
    if (written.ok) {
      unsure.current = null
      hold({ ...now, ...next, version: written.value.version })
      return DONE
    }
    if (written.failure._tag === 'NetworkFailed') unsure.current = next
    if (written.failure._tag !== 'NoteChanged') return { kind: 'failed', failure: written.failure }
    const found = await client.note(path)
    if (!found.ok) return { kind: 'failed', failure: found.failure }
    // The change was made, and only its answer was lost on the way.
    if (found.value.text === next.text) {
      hold({ ...now, ...next, version: found.value.version })
      return DONE
    }
    hold(taken(now, found.value, unsure.current))
    unsure.current = null
    return again ? attempt(make, false, back) : { kind: 'changed' }
  }

  return {
    read,
    held,
    working,
    /**
     * One change at a time; `make` answers `null` when the note no longer allows it. `back` puts back
     * what was forgotten, tried again on a note that changed.
     */
    change: async (
      make: (state: NoteState) => NoteState | null,
      back = false,
    ): Promise<Outcome | null> => {
      if (busy.current) return null
      busy.current = true
      setWorking(true)
      const outcome = await attempt(make, back, back)
      busy.current = false
      setWorking(false)
      return outcome
    },
  }
}
