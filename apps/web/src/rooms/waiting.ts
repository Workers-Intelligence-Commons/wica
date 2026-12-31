// What waits for the person in the hall, in the order it shows, and the stories it makes: one for
// each thing. Pure: the hall, the pile and the stories draw it.

import {
  type AgentRow,
  type ChannelRow,
  type RequestView,
  seatId,
  type SheetRow,
} from '@workers-intelligence-commons/wica-client'
import { say } from '../language/i18n.ts'
import { storyDraft } from '../conversation/kept.ts'
import type { Request } from '../conversation/view.ts'
import type { Route } from '../navigation.ts'
import type { News } from './news.ts'
import {
  mentionOf,
  type PersonView,
  type SheetStep,
} from '@workers-intelligence-commons/wica-client/api'
import type { AccountRequest } from '../people/account-requests.ts'
import type { Given } from '../people/given.ts'
import type { CreditAsk } from '../spending/banks.ts'
import { isWaiting, type StepWriter, writerOf } from './steps.ts'
import type { RoomState } from './watch.tsx'

/** Set when a Wicamarade asks or speaks in its seat of a channel, not in its own room. */
export type Seat = {
  readonly conversationId: string
  /** The channel; `null` for someone else's that the person is not in. */
  readonly channel: ChannelRow | null
}
/** The channel as the interface calls it. */
const inChannel = ({ channel }: Seat) =>
  channel === null ? say('rooms:otherChannel') : channel.title || say('common:untitled')

/** Where something is in a journal, by which it counts as seen (ADR 0075). */
export type Place = { readonly journal: string; readonly place: number }
const placeIn = (state: RoomState, key: string): { readonly at?: Place } => {
  const place = state.places?.[key]
  return state.journal === undefined || place === undefined
    ? {}
    : { at: { journal: state.journal, place } }
}

/** Something that waits for the person, in the order the hall shows it. */
export type Waiting =
  /** A Wicamarade stopped on a failure, such as a key its provider refused, until it resumes. */
  | {
      readonly kind: 'failure'
      readonly agent: AgentRow
      readonly failure: string
      readonly at?: Place
    }
  | {
      readonly kind: 'request'
      readonly agent: AgentRow
      readonly request: Request
      readonly seat?: Seat
      readonly at?: Place
    }
  | {
      readonly kind: 'result'
      readonly agent: AgentRow
      /** The journal the news is of, where it counts as seen. */
      readonly journal: string
      readonly news: readonly News[]
      readonly seat?: Seat
    }

/** A step of the sheet on a room's wall that nobody but the person can do (ADR 0102). */
export type StepWaits = {
  readonly kind: 'step'
  /** The Wicamarade that keeps the sheet; in a channel, the one that added the step. */
  readonly agent: AgentRow
  /** Who wrote the step, when it is neither the person nor a Wicamarade there: it is from them. */
  readonly writer: StepWriter | null
  readonly step: SheetStep
  /** The errand it is a step of. */
  readonly title: string
  readonly seat?: Seat
}

/** The Wicamarades of a channel answered each other as often as Wica lets them without the person. */
export type Held = { readonly kind: 'held'; readonly channel: ChannelRow }

/** What waits, those that wait as a whole channel too. */
export type Waits = Waiting | Held | StepWaits

/**
 * One story: something that waits, or a request no room shows, of a program the person connected or
 * of a check a Wicamarade set (ADR 0076), with that Wicamarade.
 */
export type Story =
  | Waits
  | { readonly kind: 'program'; readonly request: RequestView; readonly agent?: AgentRow }
  | FromSomeone

/** What another person did: they ask to be a contact, or they shared something. */
export type FromSomeone =
  | { readonly kind: 'contact'; readonly person: PersonView }
  /** Someone a bank of the person pays for has no credit left, and waits (ADR 0089). */
  | { readonly kind: 'credit'; readonly asked: CreditAsk }
  /** A guest asks an administrator for an account (ADR 0097). */
  | { readonly kind: 'account'; readonly request: AccountRequest }
  | {
      readonly kind: 'given'
      readonly given: Given
      readonly name: string
      /** The Wicamarade that was shared; left out for a channel. */
      readonly agent?: AgentRow
    }

/** The stories whose words go somewhere: to a Wicamarade or into a channel. */
export type Talk = Waits
export const isTalk = (story: Story): story is Talk =>
  story.kind !== 'program' &&
  story.kind !== 'contact' &&
  story.kind !== 'credit' &&
  story.kind !== 'account' &&
  story.kind !== 'given'

/** Whether a story only tells: nobody waits for an answer. */
export const isNews = (story: Story) => story.kind === 'result' || story.kind === 'given'

/**
 * Who asks, as the sheet and the line of the hall say it: where it asks too when that is a channel,
 * since its own room holds no request.
 */
export const asksWords = (waiting: Extract<Waiting, { kind: 'request' }>): string =>
  waiting.seat === undefined
    ? say('hall:asks', { name: waiting.agent.name })
    : say('hall:asksIn', { name: waiting.agent.name, place: inChannel(waiting.seat) })

/** Who tells the person something by itself, and where when that is a channel. */
export const tellsWords = (waiting: Extract<Waiting, { kind: 'result' }>): string =>
  waiting.seat === undefined
    ? say('hall:tells', { name: waiting.agent.name })
    : say('hall:tellsIn', { name: waiting.agent.name, place: inChannel(waiting.seat) })

/** The seat of a channel a story comes from; `undefined` for one from a room or a program. */
export const seatOf = (story: Story): Seat | undefined =>
  story.kind === 'request' || story.kind === 'result' || story.kind === 'step'
    ? story.seat
    : undefined

/** The Wicamarade a thing that waits is about; `undefined` for a channel as a whole or a program. */
export const agentOf = (waiting: Story): AgentRow | undefined =>
  waiting.kind === 'held' ||
  waiting.kind === 'contact' ||
  waiting.kind === 'credit' ||
  waiting.kind === 'account'
    ? undefined
    : waiting.agent

/** Where the person goes to answer what waits: the room of its Wicamarade, or its channel. */
export const roomOf = (waiting: Waits): Route => {
  const channel = waiting.kind === 'held' ? waiting.channel : seatOf(waiting)?.channel
  return channel != null
    ? { page: 'conversation', conversationId: channel.id }
    : { page: 'agent', agentId: agentOf(waiting)!.id }
}

/**
 * What waits for the person: every Wicamarade stopped on a failure first, since nothing goes on
 * there until they act, then every request, those asked in a channel too, then every room with
 * news.
 */
export function waitingOf(
  agents: readonly AgentRow[],
  states: ReadonlyMap<string, RoomState>,
  channels: readonly ChannelRow[] = [],
): Waiting[] {
  const failures: Waiting[] = []
  const requests: Waiting[] = []
  const results: Waiting[] = []
  for (const agent of agents) {
    const state = states.get(agent.id)
    if (state === undefined) continue
    if (state.failure !== null)
      failures.push({
        kind: 'failure',
        agent,
        failure: state.failure,
        ...placeIn(state, 'failure'),
      })
    for (const request of state.requests)
      requests.push({ kind: 'request', agent, request, ...placeIn(state, request.key) })
    if (state.news.length > 0)
      results.push({ kind: 'result', agent, journal: state.journal ?? agent.id, news: state.news })
  }
  for (const [conversationId, state] of states) {
    const agent = agents.find((a) => a.id === state.seat?.agent)
    const channel = channels.find((c) => c.id === state.seat?.channel) ?? null
    if (agent === undefined) continue
    for (const request of state.requests)
      requests.push({
        kind: 'request',
        agent,
        request,
        seat: { conversationId, channel },
        ...placeIn(state, request.key),
      })
    if (state.news.length > 0)
      results.push({
        kind: 'result',
        agent,
        journal: state.journal ?? conversationId,
        news: state.news,
        seat: { conversationId, channel },
      })
  }
  return [...failures, ...requests, ...results]
}

/** `among`, with `others` placed after everything that waits for an answer and before the news. */
const beforeNews = <A extends Story, B extends Story>(
  among: readonly A[],
  others: readonly B[],
): (A | B)[] => {
  const news = among.findIndex(isNews)
  const at = news === -1 ? among.length : news
  return [...among.slice(0, at), ...others, ...among.slice(at)]
}

/**
 * What waits, with every channel whose Wicamarades wait to go on placed after the requests and
 * before the replies not read yet.
 */
export const withHeld = (waiting: readonly Waiting[], channels: readonly ChannelRow[]): Waits[] =>
  beforeNews(
    waiting,
    channels.filter((c) => c.held).map((channel) => ({ kind: 'held' as const, channel })),
  )

/** What waits, with the steps that wait for the person in their own rooms, before the news too. */
export const withSteps = (
  waiting: readonly Waits[],
  sheets: readonly SheetRow[],
  agents: readonly AgentRow[],
  channels: readonly ChannelRow[],
  /** The person, once known. */
  me: string | null,
): Waits[] =>
  beforeNews(
    waiting,
    sheets.flatMap(({ conversationId, sheet }) => {
      const channel = channels.find(({ id }) => id === conversationId)
      const here = agents.filter(({ id }) =>
        channel === undefined ? id === conversationId : channel.members.includes(id),
      )
      const ids = new Set(channel === undefined ? [conversationId] : here.map(({ id }) => id))
      return sheet.steps.filter(isWaiting).flatMap((step): StepWaits[] => {
        const agent = here.find(({ id }) => id === step.by.id) ?? here[0]
        if (agent === undefined) return []
        const seat =
          channel === undefined
            ? {}
            : { seat: { conversationId: seatId(channel.id, agent.id), channel } }
        const writer = writerOf(step, ids, me, (by) => agents.find(({ id }) => id === by.id)?.name)
        return [{ kind: 'step', agent, writer, step, title: sheet.title, ...seat }]
      })
    }),
  )

/** The Wicamarade whose check asks `request`; `undefined` for a program's. */
export const checkerOf = (
  request: RequestView,
  agents: readonly AgentRow[],
): AgentRow | undefined => {
  const from = request.check?.conversation
  // A check set in a channel names the seat there, whose identifier ends with the Wicamarade's.
  return agents.find(({ id }) => from === id || from?.endsWith(`:${id}`))
}

/** The stories: what waits, and what programs and the checks of the Wicamarades ask. */
export const storiesOf = (
  waiting: readonly Waits[],
  programs: readonly RequestView[],
  agents: readonly AgentRow[] = [],
): Story[] =>
  beforeNews(
    waiting,
    programs.map((request) => {
      const agent = checkerOf(request, agents)
      return { kind: 'program' as const, request, ...(agent ? { agent } : {}) }
    }),
  )

/**
 * The stories with those of other people: a contact request first, then who waits for credit, since
 * someone waits, and what was shared among the news.
 */
export const withPeople = (
  stories: readonly Story[],
  asks: readonly PersonView[],
  given: readonly Extract<FromSomeone, { kind: 'given' }>[],
  credit: readonly CreditAsk[] = [],
  accounts: readonly AccountRequest[] = [],
): Story[] => [
  // One at a time, however many strangers ask: the page of the contacts holds them all.
  ...asks.slice(0, 1).map((person) => ({ kind: 'contact' as const, person })),
  ...credit.map((asked) => ({ kind: 'credit' as const, asked })),
  // The same: the settings of the accounts hold them all.
  ...accounts.slice(0, 1).map((request) => ({ kind: 'account' as const, request })),
  ...beforeNews(stories, given),
]

/** What the hall lists under its focal point as waiting too: requests and failures, not replies. */
export const alsoWaiting = <W extends Waits>(rest: readonly W[]): W[] =>
  rest.filter((w) => w.kind !== 'result')

/** What tells one story from the others, the same as long as it waits. */
export const keyOf = (story: Story): string => {
  switch (story.kind) {
    case 'held':
      return `held:${story.channel.id}`
    case 'contact':
      return `contact:${story.person.id}`
    case 'credit':
      return `credit:${story.asked.bank.id}:${story.asked.ask.person}`
    case 'account':
      return `account:${story.request.email}`
    case 'given':
      return `given:${story.given.room.id}`
    case 'program':
      return `program:${story.request.caller}:${story.request.callId}`
    case 'request':
      return `request:${story.seat?.conversationId ?? story.agent.id}:${story.request.key}`
    case 'step':
      return `step:${story.seat?.channel?.id ?? story.agent.id}:${story.step.id}`
    case 'result':
      return `result:${story.seat?.conversationId ?? story.agent.id}`
    default:
      return `${story.kind}:${story.agent.id}`
  }
}

/**
 * Where the words begun for a story are kept until they are sent: each story its own, whatever else
 * the same Wicamarade or the same channel has to say. Once it is gone, they go to its room
 * (words-left.ts).
 */
export const draftFor = (story: Exclude<Story, FromSomeone>): string =>
  storyDraft(
    talkOf(story),
    `${keyOf(story)}${story.kind === 'result' ? `:${story.news.at(-1)?.key ?? ''}` : ''}`,
  )

/** The conversation the person's words for a story go to: the channel it comes from, or the room. */
export const talkOf = (story: Exclude<Story, FromSomeone>): string =>
  story.kind === 'held'
    ? story.channel.id
    : story.kind === 'program'
      ? story.request.caller
      : (seatOf(story)?.channel?.id ?? story.agent.id)

/** How many stories the pile holds, and how many of them wait for an answer. */
export function pileWords(stories: readonly Story[]): {
  readonly title: string
  readonly asks: string | null
} {
  const asks = stories.filter((story) => !isNews(story)).length
  return {
    title: say('hall:stories', { count: stories.length }),
    asks: asks === 0 ? null : say('hall:needAnswer', { count: asks }),
  }
}

/** The Wicamarades that have something to say, once each, with the first of their stories. */
export function crowdOf(
  stories: readonly Story[],
): { readonly agent: AgentRow; readonly story: Story }[] {
  const found = new Map<string, { agent: AgentRow; story: Story }>()
  for (const story of stories) {
    const agent = story.kind === 'step' && story.writer !== null ? undefined : agentOf(story)
    if (agent !== undefined && !found.has(agent.id)) found.set(agent.id, { agent, story })
  }
  return [...found.values()]
}

/**
 * The next story from `at`, forward or back, over those answered meanwhile; `null` when there is
 * none. `waits`: the keys of what waits now. News stays readable once seen.
 */
export function storyFrom(
  stories: readonly Story[],
  at: number,
  by: 1 | -1,
  waits: ReadonlySet<string>,
): number | null {
  for (let i = at + by; i >= 0 && i < stories.length; i += by) {
    const story = stories[i]!
    if (isNews(story) || waits.has(keyOf(story))) return i
  }
  return null
}

/**
 * The person's words for `story`, as they go into a channel where several Wicamarades ask: a
 * sentence there is for the one it names (ADR 0096), so it starts with the `@` of the one shown.
 */
export function addressed(text: string, story: Story, stories: readonly Story[]): string {
  if (story.kind !== 'request' || !story.seat?.channel) return text
  const { agent } = story
  const { channel } = story.seat
  const others = stories.some(
    (it) =>
      it.kind === 'request' && it.seat?.channel?.id === channel.id && it.agent.id !== agent.id,
  )
  return others ? `${mentionOf({ ...agent, owner: '' }, [])} ${text}` : text
}
