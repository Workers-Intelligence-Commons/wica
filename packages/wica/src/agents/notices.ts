// What notifies the person (ADR 0077): the same things that make a story of the hall, which are
// what an agent waits for, that it stopped, and what it chose to say by itself. It says what each
// notification is about, and whether it still waits for them.

import type { Item } from '@workers-intelligence-commons/harness'
import { isSeen } from '@workers-intelligence-commons/wica-client/api'
import {
  chosenIn,
  stretchesOf,
  waitsForPerson,
} from '@workers-intelligence-commons/wica-client/told'
import type { SeenStore } from '../seen/port.ts'
import {
  type AgentStore,
  type Conversation,
  currentJournal,
  isAside,
  type Notification,
  selfOf,
} from './port.ts'

/** A notification with what makes it one: the same key never notifies twice. */
export type Notice = Notification & { readonly key: string }

type Words = Pick<Notification, 'title' | 'text'> & Partial<Pick<Notification, 'urgency'>>
/** How the title goes on after the name of the agent. */
type Said = { readonly does: string; readonly text: string }

/** Whether anything of the conversation notifies: an agent's own room, or its seat in a channel. */
const notifies = (agent: Conversation) =>
  (agent.agent === 'agent' || agent.agent === 'seat') && !isAside(agent)

const roomPath = (agent: Conversation, item: string | undefined) => {
  const segment = encodeURIComponent
  const owner = segment(agent.organizationId ?? agent.owner)
  const room =
    agent.place?.kind === 'seat' ? `c/${segment(agent.place.channel)}` : segment(agent.id)
  return `/${owner}/${room}${item === undefined ? '' : `?at=${segment(item)}`}`
}

const about = (agent: Conversation, items: readonly Item[], places: readonly number[]) => ({
  personId: agent.owner,
  agentId: agent.id,
  urgency: 'normal' as const,
  who: { id: selfOf(agent), name: agent.title },
  path: roomPath(agent, items[(places[0] ?? 0) - 1]?.id),
})

/** What the agent notifies the person of with its tool, in the call `callId`. */
export function toldNotice(
  agent: Conversation,
  items: readonly Item[],
  callId: string,
  words: Words,
): Notice {
  const places = placesOfCall(items, callId)
  const journal = currentJournal(agent)
  return {
    ...about(agent, items, places),
    ...words,
    key: `${journal}:${callId}`,
    about: { kind: 'news', journal, places },
  }
}

const placesOfCall = (items: readonly Item[], callId: string) => {
  const at = items.findIndex((item) => item.kind === 'tool_call' && item.callId === callId)
  return at === -1 ? [] : [at + 1]
}

/**
 * What the agent chose to say by itself in the turn that began at `began`: one notification,
 * however many times it spoke. None when it notified the person itself, whose words went already.
 */
export function newsNotices(agent: Conversation, items: readonly Item[], began: Date): Notice[] {
  if (!notifies(agent)) return []
  const before = items.findIndex((item) => Date.parse(item.at) >= began.getTime())
  if (before === -1) return []
  const told = stretchesOf(items)
    .flatMap((stretch) => (stretch.by === 'itself' ? chosenIn(stretch) : []))
    .filter(({ place }) => place > before)
  const last = told.at(-1)
  if (last === undefined || told.some(({ notified }) => notified)) return []
  const journal = currentJournal(agent)
  const places = told.map(({ place }) => place)
  return [
    {
      // It leads to the last thing said, its answer, since what came before is a step of the work.
      ...about(agent, items, [last.place]),
      title: `${agent.title} tells you something`,
      text: 'Open Wica to read it.',
      key: `${journal}:${last.key}`,
      about: { kind: 'news', journal, places },
    },
  ]
}

/** What the calls of one turn ask of the person: an answer, or their leave. */
export function askNotice(
  agent: Conversation,
  items: readonly Item[],
  kind: 'question' | 'permission',
  callIds: readonly string[],
  { does, text }: Said,
): Notice | null {
  if (!notifies(agent)) return null
  const places = callIds.flatMap((callId) => placesOfCall(items, callId))
  const journal = currentJournal(agent)
  return {
    ...about(agent, items, places),
    title: `${agent.title} ${does}`,
    text,
    key: `${journal}:${callIds.at(-1)}:${kind}`,
    about: { kind, journal, places, callIds },
  }
}

/** That the agent stopped, and waits for the person to have it go on. */
export function stoppedNotice(
  agent: Conversation,
  items: readonly Item[],
  { does, text }: Said,
): Notice | null {
  if (!notifies(agent)) return null
  // One that has nothing yet has no place to see it at.
  const places = items.length === 0 ? [] : [items.length]
  const journal = currentJournal(agent)
  return {
    ...about(agent, items, places),
    title: `${agent.title} ${does}`,
    text,
    key: `${journal}:${items.length}:stopped`,
    about: { kind: 'stopped', journal, places },
  }
}

/** What a check of the agent waits for (ADR 0076), which the hall shows. */
export function checkNotice(
  agent: Conversation,
  checkId: string,
  calls: readonly string[],
  { does, text }: Said,
): Notice | null {
  if (!notifies(agent)) return null
  return {
    ...about(agent, [], []),
    title: `${agent.title} ${does}`,
    text,
    path: '/',
    key: `${agent.id}:check:${checkId}:${calls.join(',')}`,
    about: { kind: 'check', checkId },
  }
}

/**
 * That the agents of `channel`, named `names`, answered each other as many times as they may
 * without the person (ADR 0057). `message`: the one that waits to go on.
 */
export function heldNotice(
  channel: Conversation,
  names: readonly string[],
  message: string,
): Notice {
  const all =
    names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
  return {
    ...about(channel, [], []),
    title: `${all} wait for you`,
    text: 'They answered each other many times without you, and go on once you let them.',
    path: `/${encodeURIComponent(channel.organizationId ?? channel.owner)}/c/${encodeURIComponent(channel.id)}`,
    key: `${channel.id}:held:${message}`,
    about: { kind: 'held' },
  }
}

/**
 * Whether a notification still waits for the person: they did not see what it is about on any
 * device, nor answer it, and its agent still tells them things. What cannot be read counts as
 * waiting, so that a failure never silences a question.
 */
export const stillWaits =
  (deps: {
    readonly store: Pick<AgentStore, 'conversation' | 'check'>
    readonly read: (journal: string) => Promise<readonly Item[]>
    readonly seen: Pick<SeenStore, 'of'>
  }) =>
  async ({ personId, agentId, about: what }: Notification): Promise<boolean> => {
    if (what.kind === 'test') return false
    const found = await deps.store.conversation(agentId)
    if (!found.ok) return true
    const agent = found.value
    // What the person hid goes on working, and tells them nothing (ADR 0057).
    if (agent === null || agent.deletedAt !== null || agent.hidden) return false
    if (what.kind === 'check') {
      const check = await deps.store.check(agentId, what.checkId)
      if (!check.ok) return true
      // One that was answered has a moment to go on, before its run does.
      const { run, nextAt } = check.value ?? { run: null, nextAt: null }
      return run?.state === 'waiting' && run.asks.length > 0 && nextAt === null
    }
    if (what.kind === 'held') return agent.place?.kind === 'channel' && agent.place.held !== null
    if (what.journal !== currentJournal(agent)) return false
    const marks = await deps.seen.of(personId)
    const mark = marks.ok ? marks.value.find(({ journal }) => journal === what.journal) : undefined
    if (what.places.length > 0 && what.places.every((place) => isSeen(mark ?? null, place)))
      return false
    if (what.kind === 'news') return true
    const items = await deps.read(what.journal).catch(() => null)
    if (items === null) return true
    // Anything after the stop means that the agent went on.
    if (!('callIds' in what)) return items.length <= (what.places[0] ?? 0)
    return what.callIds.some((callId) => waitsForPerson(items, callId))
  }
