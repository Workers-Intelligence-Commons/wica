// Who asked for the turn of an agent (ADR 0082): the people other than its owner whose words the turn
// follows, read from the journal, where each item that starts a turn keeps where it comes from. What
// the turn does afterwards carries them, so the authorization keeps it within what they may reach.
// Pure.

import type { Input, Item } from '@workers-intelligence-commons/harness'
import { union } from '../authz/port.ts'
import type { WakeSource } from './port.ts'
import { wakeSourceOf } from './wakes.ts'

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

/** Who asked, at the end of a journal. */
type Asked = {
  /** Who the last turn is asked by. */
  readonly by: readonly string[]
  /** Whether the turn goes on: what comes next joins it rather than starting another. */
  readonly goesOn: boolean
  /** Who asked for the turn each call was made in. */
  readonly ofCalls: ReadonlyMap<string, readonly string[]>
  /** The calls that have not ended. */
  readonly open: ReadonlySet<string>
}

/** Whether what the item says in answer to the agent is someone's words, which the turn follows. */
const answersIt = (item: Item) =>
  item.kind === 'tool_answer' || (item.kind === 'permission' && item.answer === 'deny')

/** Follows the turns of a journal of an agent of `owner` to its end. */
function follow(items: readonly Item[], owner: string): Asked {
  let by = NOBODY
  let goesOn = false
  const ofCalls = new Map<string, readonly string[]>()
  const open = new Set<string>()
  const joins = (callId: string, words: readonly string[]) => {
    const all = union(ofCalls.get(callId) ?? NOBODY, words)
    if (words.length > 0) ofCalls.set(callId, all)
    return all
  }
  for (const item of items) {
    switch (item.kind) {
      case 'message':
      case 'agent_message':
      case 'context': {
        if (item.kind === 'context' && item.defer) break
        const from = askersOf(wakeSourceOf(item), owner)
        by = goesOn ? union(by, from) : from
        goesOn = true
        break
      }
      case 'resumed':
        goesOn = true
        break
      case 'tool_call':
        ofCalls.set(item.callId, by)
        open.add(item.callId)
        goesOn = false
        break
      case 'text':
      case 'reasoning':
      case 'interrupted':
      case 'model_failed':
        goesOn = false
        break
      case 'permission':
      case 'tool_answer':
        if (answersIt(item)) joins(item.callId, askersOf(wakeSourceOf(item), owner))
        break
      case 'tool_result':
      case 'tool_outcome': {
        const words = item.kind === 'tool_outcome' ? askersOf(wakeSourceOf(item), owner) : NOBODY
        const all = joins(item.callId, words)
        by = goesOn ? union(by, all) : all
        goesOn = true
        if (item.kind === 'tool_outcome' || item.receipt !== true) open.delete(item.callId)
        break
      }
      default:
        break
    }
  }
  return { by, goesOn, ofCalls, open }
}

/** Who asked for the turn that ends the journal. */
export const askedAtEnd = (items: readonly Item[], owner: string): readonly string[] =>
  follow(items, owner).by

/** Who asked for the turn that made the call; the last turn's when the journal does not hold it. */
export function askedForCall(
  items: readonly Item[],
  owner: string,
  callId: string,
): readonly string[] {
  const { by, ofCalls } = follow(items, owner)
  return ofCalls.get(callId) ?? by
}

/** Whether a turn is under way at the end of the journal. */
export const isUnderWay = (items: readonly Item[], owner: string): boolean =>
  follow(items, owner).goesOn

/** Who asks for what the agent does once `input`, which comes from `source`, joins its journal. */
export function askedNext(
  items: readonly Item[],
  owner: string,
  input: Input,
  source: WakeSource | undefined,
): readonly string[] {
  const { by, goesOn, ofCalls, open } = follow(items, owner)
  const now = goesOn ? by : NOBODY
  const from = askersOf(source, owner)
  switch (input.type) {
    case 'message':
    case 'agent_message':
      return union(now, from)
    case 'context':
      return input.defer ? by : union(now, from)
    case 'permission':
      return union(
        now,
        ofCalls.get(input.callId) ?? NOBODY,
        input.decision.answer === 'deny' ? from : NOBODY,
      )
    case 'tool_answer':
    case 'tool_outcome':
      return union(now, ofCalls.get(input.callId) ?? NOBODY, from)
    case 'timeout':
      // It ends the calls that waited too long, whoever asked for each.
      return union(by, ...[...open].map((id) => ofCalls.get(id) ?? NOBODY))
    default:
      return by
  }
}

const NO_LONGER = 'Whoever asked for this may no longer talk to you, so it was not done.'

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
