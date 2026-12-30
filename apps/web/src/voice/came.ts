// What came of a message said out loud (ADR 0106), read from the conversation. Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import type { Turn } from '../conversation/turns.ts'
import type { ConversationView } from '../conversation/view.ts'

/** A message that left, and the last item of the conversation before it. */
export type Said = { readonly text: string; readonly after: string | null }

/** The answers to read, by their item; `failed` when none can come. */
export type Came = { readonly answers: readonly string[] } | 'failed'

/** What came of `said`; `null` while its answer may still come. */
export function cameOf(
  said: Said,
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
