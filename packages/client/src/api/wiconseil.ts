// A Wiconseil (ADR 0107): a channel whose agents answer one question, each without the answers of the
// others, and where one of them then writes the card. The channel holds the question, the answers and
// the card, and what is here reads them from it, for Wica as for its interface.

import type { Item } from '@workers-intelligence-commons/harness'

/** The card in the journal of its channel, which holds one at most. */
export const cardId = (channelId: string) => `card:${channelId}`

type Said = Extract<Item, { kind: 'message' | 'agent_message' }>
type Answer = Extract<Item, { kind: 'agent_message' }>

export type WiconseilWords = {
  /** `null` until it is asked. */
  readonly question: Said | null
  /** What each agent answered, in the order they first did, by agent. */
  readonly answers: ReadonlyMap<string, readonly Answer[]>
  readonly card: Answer | null
  /** The agents the question could not be handed to, which will not answer it. */
  readonly unreached: ReadonlySet<string>
}

export function wiconseilWords(channelId: string, items: readonly Item[]): WiconseilWords {
  const [question = null, ...rest] = items.filter(
    (item): item is Said => item.kind === 'message' || item.kind === 'agent_message',
  )
  const answers = new Map<string, Answer[]>()
  let card: Answer | null = null
  for (const item of rest) {
    if (item.kind !== 'agent_message') continue
    if (item.id === cardId(channelId)) card = item
    else answers.set(item.agent, [...(answers.get(item.agent) ?? []), item])
  }
  // The channel says so of each one, by the message and the agent.
  const said = question === null ? [] : [`unanswered:${question.id}:`, `unreached:${question.id}:`]
  const unreached = new Set(
    items.flatMap(({ id }) =>
      said.filter((start) => id.startsWith(start)).map((start) => id.slice(start.length)),
    ),
  )
  return { question, answers, card, unreached }
}

/**
 * Who writes the card: the first chosen of those who answered or, once `last` was asked and wrote
 * none, the one after it. `null` while nobody answered.
 */
export function cardWriter(
  members: readonly string[],
  answered: ReadonlySet<string>,
  last: string | null = null,
): string | null {
  const able = members.filter((id) => answered.has(id))
  const after = last === null ? -1 : able.indexOf(last)
  return able[(after + 1) % able.length] ?? null
}
