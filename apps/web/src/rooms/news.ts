// What a Wicamarade said that is news to the person: the answers its turns ended on, which they have
// not read. What it says on the way to an answer or to a question is work, not news. The reply to
// what the person answered in a story is not news either: they were just there, and the count on its
// row is enough, so that Home empties as they answer. Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { isSeen, type SeenMark } from '@workers-intelligence-commons/wica-client/api'
import { turnsOf } from '../conversation/turns.ts'
import type { ConversationView } from '../conversation/view.ts'

export type News = {
  readonly key: string
  readonly text: string
  /** The places in the journal of what it says, the first item at 1. */
  readonly places: readonly number[]
}

/** The places of the items in their journal, by the key of their entry. */
const placesOf = (items: readonly Item[]): ReadonlyMap<string, number> =>
  new Map(items.map((item, i) => [item.id, i + 1]))

/** The marks an item leaves of what the person answered: the call it is of, or their message. */
const marksOf = (item: Item): readonly string[] => {
  if (item.kind === 'tool_call') return [item.callId]
  const sent = (item.meta?.['wake'] as { actionId?: unknown } | undefined)?.actionId
  return typeof sent === 'string' ? [sent] : []
}

/**
 * The news of a room, the oldest first. `seen`: what the person saw of its journal, `null` when
 * nothing counted it yet, which starts as seen. `answered`: the calls and the messages the person
 * answered in a story.
 */
export function newsOf(
  items: readonly Item[],
  view: ConversationView,
  seen: SeenMark | null,
  answered: readonly string[],
): readonly News[] {
  if (seen === null) return []
  const places = placesOf(items)
  const here = new Set(
    items.filter((item) => marksOf(item).some((mark) => answered.includes(mark))).map((i) => i.id),
  )
  return turnsOf(view).flatMap((turn): News[] => {
    const at = turn.answer.flatMap((part) => places.get(part.key) ?? [])
    if (turn.running || at.every((place) => isSeen(seen, place))) return []
    const keys = [turn.key, ...turn.steps.map((step) => step.key.replace(/:answered$/u, ''))]
    if (keys.some((key) => here.has(key))) return []
    return [{ key: turn.key, text: turn.answer.map((part) => part.text).join('\n\n'), places: at }]
  })
}

/** The places in the journal of the replies of the Wicamarade. */
export function repliesIn(items: readonly Item[], view: ConversationView): readonly number[] {
  const places = placesOf(items)
  return view.entries.flatMap((entry) =>
    entry.type === 'assistant' && !entry.streaming ? (places.get(entry.key) ?? []) : [],
  )
}

/**
 * How far everything the Wicamarade said was seen without a gap, `null` when that is not further
 * than the mark says already.
 */
export function seenWithoutGap(said: readonly number[], seen: SeenMark): number | null {
  const gap = said.findIndex((place) => !isSeen(seen, place))
  const upTo = (gap === -1 ? said.at(-1) : said[gap - 1]) ?? 0
  return upTo > seen.upTo ? upTo : null
}

/**
 * The place that the count of replies an earlier Wica kept in this browser stands for: the first
 * opening since then shows nothing the person had read there as new.
 */
export const placeOfCount = (replies: readonly number[], count: number): number =>
  replies[Math.min(count, replies.length) - 1] ?? 0
