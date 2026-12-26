// What a Wicamarade said to the person, and what of it is news: what it chose to say by itself. A
// reply to something the person did is a reply, which the count beside the room is enough for. What
// woke the Wicamarade tells them apart, as Wica recorded it on the item of each wake-up; how long
// it worked and what it wrote never do (the wica-interface skill, "What waits is a pile of
// stories"). Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { isSeen, type SeenMark } from '@workers-intelligence-commons/wica-client/api'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import type { ConversationView, Entry } from '../conversation/view.ts'

/** The tool a Wicamarade reaches the person with, wherever they are. */
const NOTIFY = 'notify'

export type News = {
  readonly key: string
  readonly text: string
  /** The places in the journal of what it says, the first item at 1. */
  readonly places: readonly number[]
}

type Wake = { readonly kind?: string; readonly said?: string }
const wakeOf = (item: Item): Wake | undefined => item.meta?.['wake'] as Wake | undefined

/** The place of each item in its journal, by the key of its entry. */
const placesOf = (items: readonly Item[]): ReadonlyMap<string, number> =>
  new Map(items.map((item, i) => [item.id, i + 1]))

/**
 * What the Wicamarade says after `item`: a reply to the person, or what it says by itself; `null`
 * when the item changes nothing. `resting`: nothing it was asked goes on.
 */
function speaksAfter(item: Item, resting: boolean): Stretch['by'] | null {
  const wake = wakeOf(item)
  switch (wake?.kind) {
    // The person wrote, answered, or let it go on.
    case 'person':
    // They acted in a page it showed them.
    case 'page':
    // Whoever made it told it what to know: its first words answer that.
    case 'birth':
      return 'reply'
    case 'agent':
    case 'wica':
      // In a channel, Wicamarades that answer each other speak to each other.
      if (wake.said !== undefined) return 'reply'
      // What Wica itself asks of it, such as the end of a compaction, goes on with what it did.
      if (wake.kind === 'wica') return null
      break
    case undefined:
      // Items from before Wica recorded what woke it: their kind tells the person's words.
      if (item.kind === 'message') return 'reply'
      if (item.kind !== 'agent_message') return null
      break
    default:
  }
  // What comes while it still works on something is part of that work; at rest, it wakes it.
  return resting ? 'itself' : null
}

/** One stretch of a conversation: what the Wicamarade did after one thing woke it. */
type Stretch = {
  readonly key: string
  readonly by: 'reply' | 'itself'
  readonly entries: Entry[]
}

function stretchesOf(items: readonly Item[], view: ConversationView): readonly Stretch[] {
  const places = placesOf(items)
  const entries = new Map<string, Entry[]>()
  let last = ''
  for (const entry of view.entries) {
    // An entry that is no item, such as a thought, stands after the item before it.
    if (places.has(entry.key)) last = entry.key
    entries.set(last, [...(entries.get(last) ?? []), entry])
  }
  const stretches: Stretch[] = [
    { key: 'start', by: 'reply', entries: [...(entries.get('') ?? [])] },
  ]
  /** Whether its last turn ended, or waits for the person. */
  let ended = true
  const asked = new Set<string>()
  for (const item of items) {
    const by = speaksAfter(item, ended || asked.size > 0)
    if (by !== null) {
      stretches.push({ key: item.id, by, entries: [] })
      ended = false
    }
    stretches.at(-1)!.entries.push(...(entries.get(item.id) ?? []))
    if (item.kind === 'tool_call') {
      ended = false
      if (item.tool === ASK_USER_TOOL) asked.add(item.callId)
    }
    if (item.kind === 'permission' && item.answer === 'pending') asked.add(item.callId)
    else if (item.kind === 'permission' || item.kind === 'tool_result') asked.delete(item.callId)
    if (item.kind === 'text' || item.kind === 'interrupted' || item.kind === 'model_failed')
      ended = true
  }
  return stretches
}

const textIn = (input: unknown, field: string): string => {
  const found = (input as Record<string, unknown> | null)?.[field]
  return typeof found === 'string' ? found.trim() : ''
}

/** What it told the person with a notification, unless the call was refused. */
const notified = (entry: Entry): string | null =>
  entry.type === 'tool' && entry.tool === NOTIFY && entry.refusedBy === null
    ? [textIn(entry.input, 'title'), textIn(entry.input, 'text')]
        .filter((part) => part !== '')
        .map((part, i, all) => (i === 0 && all.length > 1 ? `**${part}**` : part))
        .join('\n\n')
    : null

const isReply = (entry: Entry) => entry.type === 'assistant' && !entry.streaming

/** The places in the journal of what the Wicamarade said. */
export type Said = {
  /** Its replies, which the count beside its room is of. */
  readonly replies: readonly number[]
  /** Its replies and its notifications. */
  readonly all: readonly number[]
}

export function saidIn(items: readonly Item[], view: ConversationView): Said {
  const places = placesOf(items)
  const at = (wanted: (entry: Entry) => boolean) =>
    view.entries.flatMap((entry) => {
      const place = places.get(entry.key)
      return place !== undefined && wanted(entry) ? [place] : []
    })
  return {
    replies: at(isReply),
    all: at((entry) => isReply(entry) || notified(entry) !== null),
  }
}

/**
 * The news of a conversation, the oldest first: for each time something other than the person woke
 * the Wicamarade, what it ended on; and what it notified the person of, whatever woke it, once.
 * `seen`: what the person saw of its journal, `null` when nothing counted it yet, which starts as
 * seen.
 */
export function newsOf(
  items: readonly Item[],
  view: ConversationView,
  seen: SeenMark | null,
): readonly News[] {
  if (seen === null) return []
  const places = placesOf(items)
  const stretches = stretchesOf(items, view)
  return stretches.flatMap(({ key, by, entries }, i): News[] => {
    if (i === stretches.length - 1 && view.working) return []
    const told: { readonly key: string; readonly text: string }[] = entries.flatMap((entry) => {
      const text = notified(entry)
      return text === null || text === '' ? [] : [{ key: entry.key, text }]
    })
    // What it says on the way to an answer or to a question is work, not news.
    if (by === 'itself') {
      const ends = entries.findLastIndex(
        (entry) => !isReply(entry) && entry.type !== 'failure' && entry.type !== 'interrupted',
      )
      for (const entry of entries.slice(ends + 1))
        if (entry.type === 'assistant') told.push({ key: entry.key, text: entry.text })
    }
    const at = told.flatMap((one) => places.get(one.key) ?? [])
    if (at.every((place) => isSeen(seen, place))) return []
    return [{ key, text: told.map(({ text }) => text).join('\n\n'), places: at }]
  })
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
 * opening since then shows nothing the person had read there as new. When they had read every
 * reply, what the Wicamarade notified them of after the last one was read too.
 */
export const placeOfCount = (said: Said, count: number): number =>
  count >= said.replies.length ? (said.all.at(-1) ?? 0) : (said.replies[count - 1] ?? 0)
