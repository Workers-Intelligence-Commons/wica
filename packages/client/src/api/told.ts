// What an agent chose to tell its person, and what is a reply to something the person did. What
// woke the agent tells them apart, as Wica recorded it on the item of each wake-up; how long it
// worked and what it wrote never do. Shared by Wica, which notifies the person of it (ADR 0077),
// and by its interface, whose stories it makes. Pure.

import type { Item } from '@workers-intelligence-commons/harness'
import { ASK_USER_TOOL } from '@workers-intelligence-commons/question-tools'
import { isCall } from './calls.ts'
import { calledTool, STAY_SILENT } from './protocol.ts'

/** The tool an agent reaches the person with, wherever they are. */
export const NOTIFY_TOOL = 'notify'

type Wake = { readonly kind?: string; readonly said?: string; readonly limit?: number }
const wakeOf = (item: Item): Wake | undefined => item.meta?.['wake'] as Wake | undefined

/**
 * What the agent says after `item`: a reply to the person, or what it says by itself; `null` when
 * the item changes nothing. `resting`: nothing it was asked goes on.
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
      // In a channel, agents that answer each other speak to each other.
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

/**
 * What the person reads once the agent reached its daily limit of wake-ups, which counts in UTC.
 * Wica says it, since the agent is not awake to.
 */
export const limitWords = (limit: number): string =>
  `Its limit of ${limit} wake-up${limit === 1 ? '' : 's'} a day is reached. A timer that comes due now waits until midnight UTC, when the count starts again. Anything else that would wake it before then is lost. It still answers when you write.`

/** Something the agent said, at its place in the journal, the first item at 1. */
export type Told = {
  readonly key: string
  readonly place: number
  readonly text: string
  /** Whether it said it with a notification. */
  readonly notified: boolean
}

/** One stretch of a conversation: what the agent did after one thing woke it. */
export type Stretch = {
  readonly key: string
  readonly by: 'reply' | 'itself'
  /** Everything it said, in the order it did: its texts, and what it notified the person of. */
  readonly said: readonly Told[]
  /**
   * Whether another agent's message in the channel began it and it chose to stay silent: nobody
   * reads what it wrote.
   */
  readonly unsaid: boolean
}

const textIn = (input: unknown, field: string): string => {
  const found = (input as Record<string, unknown> | null)?.[field]
  return typeof found === 'string' ? found.trim() : ''
}

/** The words of a notification, its title in bold. */
const notifiedText = (input: unknown): string =>
  [textIn(input, 'title'), textIn(input, 'text')]
    .filter((part) => part !== '')
    .map((part, i, all) => (i === 0 && all.length > 1 ? `**${part}**` : part))
    .join('\n\n')

/** The stretches of the journal `items`, the oldest first. */
export function stretchesOf(items: readonly Item[]): readonly Stretch[] {
  /** The calls whose leave was refused, or still waits. */
  const refused = new Set<string>()
  for (const item of items)
    if (item.kind === 'permission')
      if (item.answer === 'allow') refused.delete(item.callId)
      else refused.add(item.callId)
  type Open = Pick<Stretch, 'key' | 'by'> & { said: Told[]; amongThem: boolean; silent: boolean }
  const stretches: Open[] = [
    { key: 'start', by: 'reply', said: [], amongThem: false, silent: false },
  ]
  /** Whether its last turn ended, or waits for the person. */
  let ended = true
  const asked = new Set<string>()
  /** The stretch that goes on. */
  let now = stretches[0]!
  for (const [i, item] of items.entries()) {
    const reached = wakeOf(item)
    if (reached?.kind === 'limit') {
      // Wica says it beside what goes on, which it changes nothing of.
      const text = limitWords(reached.limit ?? 0)
      const said = [{ key: item.id, place: i + 1, text, notified: false }]
      stretches.push({ key: item.id, by: 'itself', said, amongThem: false, silent: false })
      continue
    }
    // Started again after a failure or a stop, it goes on with what had woken it.
    const by = item.kind === 'resumed' ? now.by : speaksAfter(item, ended || asked.size > 0)
    if (by !== null) {
      const wake = wakeOf(item)
      const amongThem = wake?.kind === 'agent' && wake.said !== undefined
      now = { key: item.id, by, said: [], amongThem, silent: false }
      stretches.push(now)
      ended = false
    }
    const place = i + 1
    if (item.kind === 'text' && item.text.trim() !== '')
      now.said.push({ key: item.id, place, text: item.text, notified: false })
    if (isCall(item)) {
      ended = false
      if (item.tool === ASK_USER_TOOL) asked.add(item.callId)
      const { tool, input } = calledTool(item.tool, item.input)
      if (tool === STAY_SILENT) now.silent = true
      const text = tool === NOTIFY_TOOL && !refused.has(item.callId) ? notifiedText(input) : ''
      if (text !== '') now.said.push({ key: item.id, place, text, notified: true })
    }
    if (item.kind === 'permission' && item.answer === 'pending') asked.add(item.callId)
    else if (item.kind === 'permission' || item.kind === 'tool_result') asked.delete(item.callId)
    if (item.kind === 'text' || item.kind === 'interrupted' || item.kind === 'model_failed')
      ended = true
  }
  return stretches.map(({ amongThem, silent, ...stretch }) => ({
    ...stretch,
    unsaid: amongThem && silent,
  }))
}

/** What of a stretch the agent chose to tell the person: all it said by itself, and what it notified. */
export const chosenIn = ({ by, said }: Stretch): readonly Told[] =>
  by === 'itself' ? said : said.filter(({ notified }) => notified)

/** Whether a call of the journal still waits for the person: their leave, or their answer. */
export function waitsForPerson(items: readonly Item[], callId: string): boolean {
  let asks = false
  let waits = false
  for (const item of items) {
    if (!('callId' in item) || item.callId !== callId) continue
    if (isCall(item)) waits = asks = item.tool === ASK_USER_TOOL
    else if (item.kind === 'permission')
      waits = item.answer === 'pending' || (item.answer === 'allow' && asks)
    // A question the tool asked while it ran, such as a server's.
    else if (item.kind === 'tool_question') waits = true
    else if (item.kind === 'tool_answer') waits = false
    else if (item.kind === 'tool_result' || item.kind === 'tool_outcome') waits = false
  }
  return waits
}
