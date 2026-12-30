// What came of a message said out loud (ADR 0106), read from the conversation and from what
// did not leave this device.

import type { ClientFailure, Item } from '@workers-intelligence-commons/wica-client'
import { sentOf } from '../conversation/kept.ts'
import type { Turn } from '../conversation/turns.ts'
import { unsentBy } from '../conversation/unsent.ts'
import type { ConversationView } from '../conversation/view.ts'

/**
 * A message, and the last item of the conversation before it. `waited`: it was kept on this device
 * behind others, or for the network, before it left (ADR 0105).
 */
export type Said = {
  readonly id: string
  readonly text: string
  readonly after: string | null
  readonly waited: boolean
}

/**
 * The answers to read, by their item. None can come once the Wicamarade `failed`, the message was
 * `dropped` before it left, or Wica `refused` it.
 */
export type Came =
  | { readonly answers: readonly string[] }
  | { readonly refused: ClientFailure }
  | 'failed'
  | 'dropped'

/** What came of `said`; `null` while its answer may still come. */
export function cameOf(
  said: Said,
  room: string,
  items: readonly Item[],
  turns: readonly Turn[],
  view: ConversationView,
): Came | null {
  const from = said.after === null ? -1 : items.findIndex((item) => item.id === said.after)
  // The conversation was rewritten from before the message, which it no longer holds.
  if (said.after !== null && from === -1) return { answers: [] }
  const later = new Set(items.slice(from + 1).map((item) => item.id))
  const at = turns.findIndex(
    ({ start }) =>
      start?.type === 'person' && later.has(start.key) && start.text === said.text.trim(),
  )
  if (at === -1 && said.waited) {
    const kept = unsentBy(said.id)
    if (kept?.refused !== undefined) return { refused: kept.refused }
    // One that Wica took is among those sent until the conversation holds it.
    if (kept === undefined && !sentOf(room).some(({ id }) => id === said.id)) return 'dropped'
  }
  if (at === -1 || view.working) return null
  const since = turns.slice(at)
  if (since.at(-1)?.ends.some((end) => end.type === 'failure')) return 'failed'
  const answers = since
    .flatMap((turn) => turn.answer)
    .filter((entry) => entry.stopped === undefined && entry.text.trim() !== '')
    .map((entry) => entry.key)
  // It waits for another Wicamarade, and answers after.
  return answers.length === 0 && view.awaited.length > 0 ? null : { answers }
}
