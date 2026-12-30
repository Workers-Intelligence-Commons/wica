// What of what a Wicamarade said is news: what it chose to say by itself. A reply to something the
// person did is a reply, which the count beside the room is enough for. Which is which is shared
// with Wica, which notifies the person of the same things (the wica-interface skill, "What waits is
// a pile of stories"). Pure.

import type { Item } from '@workers-intelligence-commons/wica-client'
import {
  isSeen,
  SEEN_ALONE_MAX,
  type SeenMark,
} from '@workers-intelligence-commons/wica-client/api'
import { chosenIn, stretchesOf, type Told } from '@workers-intelligence-commons/wica-client/told'
import { type ConversationView, writerOf } from '../conversation/view.ts'
import { say } from '../language/i18n.ts'

export type News = {
  readonly key: string
  readonly text: string
  /** The places in the journal of what it says, the first item at 1. */
  readonly places: readonly number[]
}

const wordsOf = ({ text, limit }: Told) =>
  limit === undefined ? text : say('conversation:wokenTooMuch', { count: limit })

const placesOf = (said: readonly Told[]) => said.map(({ place }) => place)

/** The places in the journal of what the Wicamarade said. */
export type Said = {
  /** Its replies, which the count beside its room is of. */
  readonly replies: readonly number[]
  /** What it chose to tell the person, which makes a story. */
  readonly chosen: readonly number[]
  /** All of it. */
  readonly all: readonly number[]
}

export function saidIn(items: readonly Item[]): Said {
  const stretches = stretchesOf(items)
  return {
    replies: placesOf(
      stretches.flatMap(({ said, unsaid }) => (unsaid ? [] : said.filter((it) => !it.notified))),
    ),
    chosen: placesOf(stretches.flatMap(chosenIn)),
    all: placesOf(stretches.flatMap(({ said }) => said)),
  }
}

/** The places in a channel's journal of what others than the person and their Wicamarades wrote. */
export const saidByOthers = (
  items: readonly Item[],
  from: {
    readonly own: ReadonlySet<string>
    readonly me: string | null
    /** Whether the channel is the person's, whose own words need no name in it. */
    readonly mine: boolean
  },
): readonly number[] =>
  items.flatMap((item, i) => {
    const theirs =
      item.kind === 'message'
        ? !from.mine
        : item.kind === 'agent_message' &&
          (writerOf(item) === undefined ? !from.own.has(item.agent) : writerOf(item) !== from.me)
    return theirs ? [i + 1] : []
  })

/**
 * What a conversation that nothing counted yet starts with as seen: its replies, so that a first
 * visit does not present a whole history as unread, and never what the Wicamarade chose to tell
 * the person, which stays until they saw it (ADR 0075).
 */
export function seenAtFirst({ chosen, all }: Said): Pick<SeenMark, 'upTo' | 'alone'> {
  const first = chosen[0] ?? Number.POSITIVE_INFINITY
  const told = new Set(chosen)
  return {
    upTo: all.findLast((place) => place < first) ?? 0,
    alone: all.filter((place) => place > first && !told.has(place)).slice(-SEEN_ALONE_MAX),
  }
}

/**
 * The news of a conversation, the oldest first: for each time something other than the person woke
 * the Wicamarade, everything it said; and what it notified the person of, whatever woke it, once.
 * `seen`: what the person saw of its journal, `null` when nothing counted it yet.
 */
export function newsOf(
  items: readonly Item[],
  { working }: Pick<ConversationView, 'working'>,
  seen: SeenMark | null,
): readonly News[] {
  const stretches = stretchesOf(items)
  return stretches.flatMap((stretch, i): News[] => {
    if (i === stretches.length - 1 && working) return []
    const told = chosenIn(stretch)
    const places = placesOf(told)
    if (places.every((place) => isSeen(seen, place))) return []
    return [{ key: stretch.key, text: told.map(wordsOf).join('\n\n'), places }]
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

/** The places in the journal of what waits for the person: each request by its key, and the stop. */
export const placesOfWaits = (
  items: readonly Item[],
  { requests }: { readonly requests: readonly { readonly key: string }[] },
): Readonly<Record<string, number>> => ({
  failure: items.length,
  ...Object.fromEntries(
    requests.map(({ key }) => [key, items.findIndex(({ id }) => id === key) + 1]),
  ),
})
