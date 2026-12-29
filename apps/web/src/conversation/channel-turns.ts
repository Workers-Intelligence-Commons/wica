// What a channel shows of its Wicamarades' work (ADR 0057, 0060): the channel itself holds only what
// everyone reads, the person's messages and each Wicamarade's reply, while the work of a Wicamarade
// (its thoughts, its tools, its questions, the live line, a stop) is in its own seat of the channel.
// The channel draws each turn of a seat as a room draws a turn, in the place where it happened, and
// the reply the channel holds is then the turn's answer, not a message beside it. Pure, like the
// views it reads: the screen reads the seats and draws what this says.

import type { Item } from '@workers-intelligence-commons/wica-client'
import { STAY_SILENT } from '@workers-intelligence-commons/wica-client/api'
import { mergeTimes, timesOf, type Times, type Turn, turnsOf } from './turns.ts'
import { type ConversationView, conversationView, type Entry } from './view.ts'

/** What the browser reads of one seat: the journal of a Wicamarade in the channel, and its live text. */
export type SeatFeed = {
  /** The seat's conversation. */
  readonly seat: string
  /** The Wicamarade that sits there, and its name. */
  readonly agent: string
  readonly name: string
  readonly items: readonly Item[]
  readonly live: ReadonlyMap<string, string>
}

/** One turn of the channel, drawn under the crab of whoever worked it, or of none. */
export type Block = {
  readonly turn: Turn
  /** The seat the turn is of, with its view; `null` for a message the channel holds. */
  readonly of: { readonly feed: SeatFeed; readonly view: ConversationView } | null
}

export type Seated = {
  readonly blocks: readonly Block[]
  readonly times: Times
  /** Whether a Wicamarade works in some seat, and whether one waits for the person. */
  readonly working: boolean
  readonly waiting: boolean
  /** The keys of every entry the blocks draw, for what arrives while the page is open. */
  readonly keys: ReadonlySet<string>
}

/** The key of an entry of a seat, which another seat's entry may share: item identifiers repeat. */
const keyIn = (seat: string, key: string) => `${seat}~${key}`

/** The key under which a channel draws the message `item` of its own journal. */
export function seatedKey(item: string): string {
  const [, seat, key] = /^said:(.*):([^:]*)$/u.exec(item) ?? []
  return seat === undefined || key === undefined ? item : keyIn(seat, key)
}

/** The message of the channel that woke the Wicamarade, as the journal's item records it. */
const saidOf = (item: Item | undefined): string | undefined =>
  (item?.meta?.['wake'] as { readonly said?: string } | undefined)?.said

/** Whether a turn holds anything of the Wicamarade's. */
const worked = (turn: Turn) =>
  turn.running ||
  turn.steps.length + turn.requests.length + turn.answer.length + turn.ends.length > 0

/**
 * The turn as the channel shows it when the Wicamarade chose not to answer another one: its choice
 * stays among its steps, and what it wrote in that turn, posted nowhere, is not drawn (ADR 0057).
 */
function withSilence(turn: Turn): Turn {
  const silent =
    turn.start?.type === 'agent' &&
    turn.steps.some((step) => step.type === 'tool' && step.tool === STAY_SILENT)
  if (!silent) return turn
  return { ...turn, steps: turn.steps.filter((step) => step.type !== 'assistant'), answer: [] }
}

/** The same entries under keys of the seat's own. */
const rekeyed = (view: ConversationView, seat: string): ConversationView => ({
  ...view,
  entries: view.entries.map((entry): Entry => ({ ...entry, key: keyIn(seat, entry.key) })),
})

/**
 * The turns of one seat that the channel draws. A turn is left out when it answers a message the
 * channel no longer holds (the person changed it), and when it only read what others said.
 * `posted`: the keys of the channel's messages that these turns' replies are.
 */
function seatTurns(
  feed: SeatFeed,
  inChannel: ReadonlySet<string>,
): {
  readonly view: ConversationView
  readonly times: Times
  readonly turns: readonly {
    readonly turn: Turn
    readonly at: number
    readonly posted: string | null
  }[]
} {
  const plain = conversationView(feed.items, feed.live)
  const view = rekeyed(plain, feed.seat)
  const first = turnsOf(plain)
  const turns = turnsOf(view)
  const own = timesOf(feed.items, first)
  const times: Times = {
    turns: new Map(
      first.flatMap((t, i) =>
        own.turns.has(t.key) ? [[turns[i]!.key, own.turns.get(t.key)!] as const] : [],
      ),
    ),
    steps: new Map([...own.steps].map(([key, ms]) => [keyIn(feed.seat, key), ms] as const)),
  }
  const at = (index: number) => Date.parse(feed.items[index]?.at ?? '') || 0
  const starts = first.map((t) =>
    t.start === null ? 0 : feed.items.findIndex((i) => i.id === t.start!.key),
  )
  const kept = turns.flatMap((turn, i) => {
    const before = first[i]!
    const start = turn.start
    const trigger = feed.items[starts[i]!]
    // What it read without a model call, such as what others said, is no work of its own.
    if (start?.type === 'wake' && saidOf(trigger) !== undefined) return []
    const said = saidOf(trigger)
    if (said !== undefined && !inChannel.has(said)) return []
    if (!worked(turn)) return []
    const end = (starts[i + 1] ?? feed.items.length) - 1
    const quiet = withSilence(before)
    const reply = [...quiet.steps, ...quiet.answer].findLast(
      (entry) => entry.type === 'assistant' && !entry.streaming,
    )
    return [
      {
        turn: { ...withSilence(turn), start: null },
        at: turn.running ? Number.POSITIVE_INFINITY : at(end),
        posted: reply === undefined ? null : `said:${feed.seat}:${reply.key}`,
      },
    ]
  })
  return { view, times, turns: kept }
}

/**
 * The turns of a channel: its own, with the work of each seat drawn where it happened. The channel
 * holds `view` (its items are `items`); `feeds` are what its seats hold. A reply the channel holds
 * that a drawn turn ends with is left out, since the turn says it.
 */
export function seatedTurns(
  view: ConversationView,
  items: readonly Item[],
  feeds: readonly SeatFeed[],
): Seated {
  const inChannel = new Set(items.map((item) => item.id))
  const drawn = feeds.map((feed) => ({ feed, ...seatTurns(feed, inChannel) }))
  const posted = new Set(
    drawn.flatMap(({ turns }) => turns.flatMap((t) => (t.posted === null ? [] : [t.posted]))),
  )
  // A reply the channel holds before its seat has it is the answer of a turn still being written.
  for (const { feed, turns } of drawn)
    if (turns.some((t) => t.turn.running)) {
      const held = new Set(feed.items.map((i) => `said:${feed.seat}:${i.id}`))
      for (const entry of view.entries)
        if (entry.key.startsWith(`said:${feed.seat}:`) && !held.has(entry.key))
          posted.add(entry.key)
    }
  const atOf = new Map(items.map((item) => [item.id, Date.parse(item.at) || 0] as const))
  const calm: ConversationView = {
    ...view,
    entries: view.entries.filter((entry) => !posted.has(entry.key)),
    working: false,
    doing: null,
    waiting: false,
  }
  const own = turnsOf(calm).map((turn) => ({
    block: { turn, of: null } satisfies Block,
    at: atOf.get(turn.start?.key ?? '') ?? 0,
    order: -1,
  }))
  const seats = drawn.flatMap(({ feed, view: seatView, turns }, order) =>
    turns.map(({ turn, at }) => ({
      block: { turn, of: { feed, view: seatView } } satisfies Block,
      at,
      order,
    })),
  )
  const blocks = [...own, ...seats]
    .map((entry, index) => ({ ...entry, index }))
    .toSorted((a, b) => a.at - b.at || a.order - b.order || a.index - b.index)
    .map(({ block }) => block)
  return {
    blocks,
    times: drawn.reduce((all, { times }) => mergeTimes(all, times), timesOf(items, turnsOf(calm))),
    working: drawn.some(({ view: v, turns }) => turns.some((t) => t.turn.running) && v.working),
    waiting: drawn.some(({ turns }) => turns.some((t) => t.turn.requests.length > 0)),
    keys: new Set([
      ...calm.entries.map((e) => e.key),
      ...drawn.flatMap(({ view: v }) => v.entries.map((e) => e.key)),
    ]),
  }
}
