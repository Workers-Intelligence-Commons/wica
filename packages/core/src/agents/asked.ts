// Who asked for the turn of an agent (ADR 0082): the people other than its owner whose words the turn
// follows, read from the journal, where each item that starts a turn keeps where it comes from, and
// each result of a tool who wrote what it gave. What the turn does afterwards carries them, so the
// authorization keeps it within what they may reach.
// Pure.

import {
  type CallState,
  type Input,
  type Item,
  reachedTool,
  replay,
  type ToolMode,
} from '@workers-intelligence-commons/harness'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import { union, UNKNOWN_ASKER } from '../authz/port.ts'
import type { Conversation, WakeSource } from './port.ts'
import { isSent, wakeSourceOf } from './wakes.ts'
import { CARD_ASKED } from './wiconseil.ts'

const NOBODY: readonly string[] = []

/** The people other than `owner` whom what comes from `source` was asked by. */
export function askersOf(source: WakeSource | undefined, owner: string): readonly string[] {
  if (source === undefined) return NOBODY
  const someone = source.kind === 'person' ? source.someone : undefined
  return union(
    someone === undefined ? NOBODY : [someone.personId],
    source.askedBy ?? NOBODY,
  ).filter((id) => id !== owner)
}

/** Who something is asked by. */
export type Asking = {
  /** Those whose words began it, or joined it since. */
  readonly by: readonly string[]
  /**
   * Those whose words the agent only reads: a text of theirs that a tool gave it, or an earlier
   * request that got no answer, because the turn it began was interrupted or its model failed. The
   * agent may do what they ask in the next turn, whoever begins that one.
   */
  readonly left: readonly string[]
  /** It writes the card of a Wiconseil, for which no tool is called (ADR 0107). */
  readonly card?: boolean
  /** A timer that repeats began it, and nobody wrote since. */
  readonly repeats?: boolean
}

const NO_ONE: Asking = { by: NOBODY, left: NOBODY }

const joined = (...all: readonly Asking[]): Asking => ({
  by: union(...all.map(({ by }) => by)),
  left: union(...all.map(({ left }) => left)),
  card: all.some(({ card }) => card === true),
  repeats: all.some(({ repeats }) => repeats === true),
})

/** All of them, whom what is done has to be allowed to. */
export const allOf = ({ by, left }: Asking): readonly string[] => union(by, left)

/** The same as what leaves the turn carries it: who asked, and who only wrote what was read. */
export const carried = ({ by, left }: Asking) => ({
  askedBy: by,
  readFrom: left.filter((id) => !by.includes(id)),
})

/** What begins with `source`, and who asks for it. */
const asks = (source: WakeSource | undefined, owner: string): Asking => ({
  by: askersOf(source, owner),
  left: (source?.readFrom ?? NOBODY).filter((id) => id !== owner),
  card: source !== undefined && 'said' in source && source.said?.startsWith(CARD_ASKED) === true,
  repeats: source?.kind === 'timer' && source.once === undefined,
})

/** What goes on or begins once `from` joins `before`: the last to come says whether it repeats. */
const begins = (before: Asking, from: Asking): Asking => ({
  ...joined(before, from),
  repeats: from.repeats === true,
})

/** Set on the result of a call: the people other than the agent's owner who wrote what it gave. */
const READ_FROM_META = 'readFrom'

/** `items`, each result of a call with who wrote what it gave, by the identifier of the call. */
export const stampReadFrom = (
  items: readonly Item[],
  readFrom: ReadonlyMap<string, readonly string[]>,
): readonly Item[] =>
  readFrom.size === 0
    ? items
    : items.map((item) => {
        if (item.kind !== 'tool_result' && item.kind !== 'tool_outcome') return item
        const people = readFrom.get(item.callId)
        return people === undefined
          ? item
          : ({ ...item, meta: { ...item.meta, [READ_FROM_META]: people } } as Item)
      })

const readFromOf = (item: Item, owner: string): Asking => ({
  by: NOBODY,
  left: ((item.meta?.[READ_FROM_META] as readonly string[] | undefined) ?? NOBODY).filter(
    (id) => id !== owner,
  ),
})

/** Who asked, at the end of a journal. */
type Asked = {
  /** Who the last turn is asked by. */
  readonly turn: Asking
  /** Whether the turn goes on: what comes next joins it rather than starting another. */
  readonly goesOn: boolean
  /**
   * What the next turn takes up, once this one ended: whose request the agent has not answered, and
   * whose words it was given to read since.
   */
  readonly left: Asking
  /** Who asked for the turn each call was made in. */
  readonly ofCalls: ReadonlyMap<string, Asking>
  /** The same as it was when each call was made, before anything it gave. */
  readonly madeFor: ReadonlyMap<string, Asking>
  /** The calls that have not ended. */
  readonly open: ReadonlySet<string>
  /** Whose words each item holds, besides those of the owner. */
  readonly words: ReadonlyMap<string, readonly string[]>
}

/** Whether what the item says in answer to the agent is someone's words, which the turn follows. */
const answersIt = (item: Item) =>
  item.kind === 'tool_answer' || (item.kind === 'permission' && item.answer === 'deny')

/**
 * Whether the item ends a turn before its answer. A reply stopped while it came keeps what had come,
 * and its last item says so, with nothing after it.
 */
export const cutsTurn = (item: Item): boolean =>
  item.kind === 'interrupted' ||
  item.kind === 'model_failed' ||
  ('stopped' in item && item.stopped === true)

/** Follows the turns of a journal of an agent of `owner` to its end. */
function follow(items: readonly Item[], owner: string): Asked {
  let turn = NO_ONE
  let goesOn = false
  let left = NO_ONE
  /** Whose words count for every turn from then on: the answers a card is written from (ADR 0107). */
  let lasting = NOBODY
  const ofCalls = new Map<string, Asking>()
  const madeFor = new Map<string, Asking>()
  const open = new Set<string>()
  const scripts = new Map<string, string>()
  const words = new Map<string, readonly string[]>()
  const from = (item: Item): Asking => asks(wakeSourceOf(item), owner)
  /** What the next words join: the turn under way, or what was left without an answer. */
  const before = () => (goesOn ? turn : left)
  const joins = (callId: string, more: Asking) => {
    const all = joined(ofCalls.get(callId) ?? NO_ONE, more)
    if (allOf(more).length > 0) ofCalls.set(callId, all)
    return all
  }
  /** Whose words the item holds, once it was followed. */
  const wordsOf = (item: Item): readonly string[] => {
    switch (item.kind) {
      case 'message':
      case 'agent_message':
      case 'context':
        return allOf(from(item))
      // What came before is in it, whoever said it.
      case 'compacted':
        return union(...words.values())
      default:
        return allOf(('callId' in item ? ofCalls.get(item.callId) : undefined) ?? turn)
    }
  }
  for (const item of items) {
    followed(item)
    words.set(item.id, wordsOf(item))
  }
  return { turn, goesOn, left, ofCalls, madeFor, open, words }

  function followed(item: Item): void {
    if (cutsTurn(item)) {
      left = joined(left, { ...turn, by: NOBODY, left: allOf(turn) })
      goesOn = false
      return
    }
    switch (item.kind) {
      case 'message':
      case 'agent_message':
      case 'context': {
        if (item.kind === 'context' && item.defer) {
          // It starts nothing, and the agent reads it in the turn under way or in the next one.
          const source = wakeSourceOf(item)
          const read = { by: NOBODY, left: allOf(asks(source, owner)) }
          if (source?.kind === 'wica' && source.lasting) lasting = union(lasting, read.left)
          left = joined(left, read)
          if (goesOn) turn = joined(turn, read)
          break
        }
        turn = begins(before(), from(item))
        goesOn = true
        break
      }
      case 'resumed':
        turn = joined(turn, left)
        goesOn = true
        break
      case 'tool_call':
        ofCalls.set(item.callId, turn)
        madeFor.set(item.callId, turn)
        open.add(item.callId)
        goesOn = false
        break
      case 'function_call':
        // It is asked by whoever asked for its script, and the turn goes on with the script alone.
        ofCalls.set(item.callId, ofCalls.get(item.within) ?? turn)
        madeFor.set(item.callId, ofCalls.get(item.within) ?? turn)
        open.add(item.callId)
        scripts.set(item.callId, item.within)
        break
      case 'text':
        left = { by: NOBODY, left: lasting }
        goesOn = false
        break
      case 'reasoning':
        goesOn = false
        break
      case 'permission':
      case 'tool_answer':
        if (answersIt(item)) joins(item.callId, from(item))
        break
      case 'tool_result':
      case 'tool_outcome': {
        const read = readFromOf(item, owner)
        const all = joins(
          item.callId,
          item.kind === 'tool_outcome' ? joined(from(item), read) : read,
        )
        const script = scripts.get(item.callId)
        if (script !== undefined) {
          // The script goes on with it, so what the script gives back is asked by them too.
          joins(script, all)
          open.delete(item.callId)
          break
        }
        turn = joined(before(), all)
        goesOn = true
        if (item.kind === 'tool_outcome' || item.receipt !== true) open.delete(item.callId)
        break
      }
      default:
        break
    }
  }
}

/** Who asked for the turn that ends the journal. */
export const askedAtEnd = (items: readonly Item[], owner: string): Asking =>
  follow(items, owner).turn

/** Who asked for the turn that made the call; `null` when the journal does not hold it. */
export function askedForCall(
  items: readonly Item[],
  owner: string,
  callId: string,
): readonly string[] | null {
  const asking = follow(items, owner).ofCalls.get(callId)
  return asking === undefined ? null : allOf(asking)
}

/**
 * Those whose words began the turn that made the call, without those whose words were only read: what
 * the call waits for, or leaves running, ends with the access of these alone.
 */
export const begunForCall = (
  items: readonly Item[],
  owner: string,
  callId: string,
): readonly string[] => follow(items, owner).ofCalls.get(callId)?.by ?? NOBODY

/**
 * Whose words a note of these calls holds once it goes without the texts of others that they gave
 * (`results`), and without anything of the calls that failed after the agent read some (`calls`),
 * which did nothing and may repeat them.
 */
export function notedFor(
  items: readonly Item[],
  owner: string,
  calls: readonly string[],
): { readonly askedBy: readonly string[]; readonly without: Without } {
  const { ofCalls, madeFor } = follow(items, owner)
  const failed = new Set(
    items.flatMap((item) =>
      (item.kind === 'tool_result' || item.kind === 'tool_outcome') && item.isError === true
        ? [item.callId]
        : [],
    ),
  )
  const without = { results: new Set<string>(), calls: new Set<string>() }
  const askedBy = calls.flatMap((id) => {
    const [made, ended] = [madeFor.get(id) ?? NO_ONE, ofCalls.get(id) ?? NO_ONE]
    if (failed.has(id) && made.left.length > 0) {
      without.calls.add(id)
      return ended.by
    }
    if (ended.left.some((person) => !made.left.includes(person))) without.results.add(id)
    return union(ended.by, made.left)
  })
  return { askedBy: union(askedBy), without }
}

/** The calls whose texts a note leaves out: what each gave, or all of it. */
export type Without = {
  readonly results: ReadonlySet<string>
  readonly calls: ReadonlySet<string>
}

/**
 * The people whose words each item of a conversation of `owner` holds, by the identifier of the item.
 * Its owner is one of them but where someone else alone wrote.
 */
export function writersIn(
  items: readonly Item[],
  owner: string,
): ReadonlyMap<string, readonly string[]> {
  const { words } = follow(items, owner)
  return new Map(
    items.map((item) => {
      const source = isSent(item) ? wakeSourceOf(item) : undefined
      const alone = source?.kind === 'person' && source.someone !== undefined
      return [item.id, union(words.get(item.id) ?? NOBODY, alone ? NOBODY : [owner])]
    }),
  )
}

/**
 * Whether the call was made to write the card of a Wiconseil (ADR 0107). One the journal does not
 * hold is the turn's under way.
 */
export function isForCard(items: readonly Item[], owner: string, callId: string): boolean {
  const { ofCalls, turn } = follow(items, owner)
  return (ofCalls.get(callId) ?? turn).card === true
}

/**
 * The agent as it makes the call, for those who asked for that call and nobody else: what others
 * wrote while it waited is not theirs to answer for. A call the journal does not hold is the turn's
 * under way; without one, nothing says who asked for it.
 */
export function asAsked(agent: Conversation, items: readonly Item[], callId: string): Conversation {
  const asking = follow(items, agent.owner).ofCalls.get(callId)
  if (asking !== undefined)
    return {
      ...agent,
      askedBy: allOf(asking),
      begunBy: asking.by,
      repeats: asking.repeats === true,
    }
  const { askedBy = [UNKNOWN_ASKER], begunBy = askedBy } = agent
  return { ...agent, askedBy, begunBy }
}

/**
 * Whose words the page the call showed holds: those of whoever had it shown, or gave it other data
 * since; `null` when the journal does not hold the call.
 */
export function askedForPage(items: readonly Item[], owner: string, callId: string): Asking | null {
  const { ofCalls } = follow(items, owner)
  const shown = ofCalls.get(callId)
  if (shown === undefined) return null
  const updates = items.flatMap((item) => {
    if (item.kind !== 'tool_result' && item.kind !== 'tool_outcome') return []
    const display = item.display as { readonly type?: unknown; readonly page?: unknown } | undefined
    return display?.type === 'wica_page_data' && display.page === callId
      ? [ofCalls.get(item.callId) ?? { by: [UNKNOWN_ASKER], left: NOBODY }]
      : []
  })
  return joined(shown, ...updates)
}

/** Whether a turn is under way at the end of the journal. */
export const isUnderWay = (items: readonly Item[], owner: string): boolean =>
  follow(items, owner).goesOn

/**
 * Whether the journal ends on calls nothing came of yet, such as one that waits for a permission:
 * what the agent wrote before them is not its whole reply. A call in the background gave its receipt.
 */
export function waitsForCall(items: readonly Item[]): boolean {
  const waiting = new Set<string>()
  for (const item of items) {
    if (cutsTurn(item)) waiting.clear()
    else if (item.kind === 'tool_call') waiting.add(item.callId)
    else if (item.kind === 'tool_result' || item.kind === 'tool_outcome')
      waiting.delete(item.callId)
  }
  return waiting.size > 0
}

/** Who asks for what the agent does once `input`, which comes from `source`, joins its journal. */
export function askedNext(
  items: readonly Item[],
  owner: string,
  input: Input,
  source: WakeSource | undefined,
): Asking {
  const { turn, goesOn, left, ofCalls, open } = follow(items, owner)
  const now = goesOn ? turn : left
  const from = asks(source, owner)
  const ofCall = (callId: string) => ofCalls.get(callId) ?? { by: [UNKNOWN_ASKER], left: NOBODY }
  switch (input.type) {
    case 'message':
    case 'agent_message':
      return begins(now, from)
    case 'context':
      return input.defer ? turn : begins(now, from)
    case 'permission':
      return joined(now, ofCall(input.callId), input.decision.answer === 'deny' ? from : NO_ONE)
    case 'tool_answer':
    case 'tool_outcome':
      return joined(now, ofCall(input.callId), from)
    case 'timeout':
      // It ends the calls that waited too long, whoever asked for each.
      return joined(turn, now, ...[...open].map(ofCall))
    default:
      return joined(turn, now)
  }
}

export const NO_LONGER = 'Whoever asked for this may no longer talk to you, so it was not done.'

/**
 * What ends the call `input` is about, when whoever asked for it may no longer talk to the agent;
 * `null` when it is about no call, so that nothing is left to do.
 */
export function refusedCall(input: Input): Input | null {
  switch (input.type) {
    case 'timeout':
      return input
    case 'permission':
      return input.decision.answer === 'deny'
        ? input
        : { ...input, decision: { answer: 'deny', reason: NO_LONGER } }
    case 'tool_answer':
    case 'tool_outcome':
      return {
        type: 'tool_outcome',
        callId: input.callId,
        output: [{ type: 'text', text: NO_LONGER }],
        isError: true,
        at: input.at,
      }
    default:
      return null
  }
}

/** Whether the call asks a question in the conversation: `ask_user`, or a tool that asks as it runs. */
export const isQuestion = (call: CallState, toolMode: ToolMode): boolean =>
  call.permission === 'allow' &&
  (reachedTool(call, toolMode).tool === ASK_USER_TOOL || call.asking !== undefined)

/** A call that waits for an answer, with those who asked for it and what ends it without them. */
export type WaitingCall = {
  readonly callId: string
  readonly askedBy: readonly string[]
  readonly refused: Input
}

/** The calls that wait for someone's answer and that someone else than the owner asked for. */
export function waitingForOthers(items: readonly Item[], owner: string, at: Date): WaitingCall[] {
  const { calls, opened } = replay(items)
  const [mode, now] = [opened?.toolMode ?? 'fixed', at.toISOString()]
  return calls.flatMap((call) => {
    const { callId } = call
    if (call.result === 'final' || call.outcome || call.running) return []
    const askedBy = begunForCall(items, owner, callId)
    if (askedBy.length === 0) return []
    const answer: Input | null =
      call.permission === 'pending'
        ? { type: 'permission', callId, decision: { answer: 'allow' }, decidedBy: 'wica', at: now }
        : isQuestion(call, mode)
          ? { type: 'tool_outcome', callId, output: [], at: now }
          : null
    const refused = answer && refusedCall(answer)
    return refused ? [{ callId, askedBy, refused }] : []
  })
}
