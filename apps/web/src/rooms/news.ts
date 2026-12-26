// What a Wicamarade said that is news to the person: the answers its turns ended on, which they have
// not read. What it says on the way to an answer or to a question is work, not news. The reply to
// what the person answered in a story is not news either: they were just there, and the count on its
// row is enough, so that Home empties as they answer. Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { turnsOf } from '../conversation/turns.ts'
import type { ConversationView } from '../conversation/view.ts'

export type News = {
  readonly key: string
  readonly text: string
  /** How many replies of the room are read once this one is, for `markSeen`. */
  readonly upTo: number
}

/** The marks an item leaves of what the person answered: the call it is of, or their message. */
const marksOf = (item: Item): readonly string[] => {
  if (item.kind === 'tool_call') return [item.callId]
  const sent = (item.meta?.['wake'] as { actionId?: unknown } | undefined)?.actionId
  return typeof sent === 'string' ? [sent] : []
}

/**
 * The news of a room, the oldest first. `seen`: the replies already read, `null` in a room this
 * browser never counted, which starts read. `answered`: the calls and the messages the person
 * answered in a story.
 */
export function newsOf(
  items: readonly Item[],
  view: ConversationView,
  seen: number | null,
  answered: readonly string[],
): readonly News[] {
  if (seen === null) return []
  const places = new Map<string, number>()
  for (const entry of view.entries)
    if (entry.type === 'assistant' && !entry.streaming) places.set(entry.key, places.size + 1)
  const here = new Set(
    items.filter((item) => marksOf(item).some((mark) => answered.includes(mark))).map((i) => i.id),
  )
  return turnsOf(view).flatMap((turn): News[] => {
    const upTo = places.get(turn.answer.at(-1)?.key ?? '')
    if (turn.running || upTo === undefined || upTo <= seen) return []
    const keys = [turn.key, ...turn.steps.map((step) => step.key.replace(/:answered$/u, ''))]
    if (keys.some((key) => here.has(key))) return []
    return [{ key: turn.key, text: turn.answer.map((part) => part.text).join('\n\n'), upTo }]
  })
}
