// The agents of two people together where each person's agents live apart, as on Cloudflare
// (ADR 0082). A channel is kept with its owner, and the seat of each agent with the owner of that
// agent, who alone runs it. The two places send each other what is below, and nothing else: each one
// writes only what it keeps, and checks for itself who may do what.

import type { Part, Trust } from '@workers-intelligence-commons/harness'
import type { Result } from '../result.ts'
import type { AgentFailure, Conversation, Stopper, Tries, Wake } from './port.ts'

/** What a seat needs to know of its channel. */
export type ChannelNamed = Pick<Conversation, 'id' | 'owner' | 'title'> & {
  readonly between: boolean
  /** It is a Wiconseil (ADR 0107), where the agent answers alone. */
  readonly wiconseil?: boolean
}

/** What an agent reads as it joins a channel. */
export type Joining = {
  readonly channel: ChannelNamed
  readonly agentId: string
  /** How a message calls it there. */
  readonly called: string
  /** The other agents there, as a message calls them. */
  readonly others: readonly string[]
  /** Whose channel it is, by name, for an agent of someone else. */
  readonly whose: string
  /** What was said before it came. */
  readonly past: string
  /** Whose words the past holds, besides the owner of the agent. */
  readonly askedBy: readonly string[]
  /** Welcomes it once, however many times this is sent. */
  readonly key: string
}

/** What an agent says in a channel. `id` has it said once, however many times this is sent. */
export type SaidByAgent = {
  readonly id: string
  readonly agentId: string
  readonly parts: readonly Part[]
  readonly trust: Trust
  readonly askedBy: readonly string[]
  /** Who only wrote what the agent read before it said this. */
  readonly readFrom?: readonly string[]
  /** What of the channel it answers, by identifier, when its turn began with that. */
  readonly answers?: string
}

/** Where a seat stands: its journals, and in the one it uses, its own item of the message `said`. */
export type SeatState = {
  readonly branch: number
  readonly rewrites: number
  readonly before?: string
}

/**
 * What a seat does now. `asks`: its calls that wait for a person. `queued`: it is about to take what
 * just came in its queue.
 */
export type SeatDoing = {
  readonly works: boolean
  readonly asks: readonly string[]
  readonly queued: boolean
}

/** What the owner of a channel has every seat there do. */
export type SeatOrder =
  /** `putAway`: the channel went in the trash, so what the seat left running on machines stops too. */
  | { readonly kind: 'stop'; readonly by: Stopper; readonly putAway?: true }
  | { readonly kind: 'resume' }
  | { readonly kind: 'erase' }
  | { readonly kind: 'branch'; readonly branch: number }

/** What the place that keeps one person's agents does for the others'. */
export type Neighbour = {
  /** A conversation kept there, without what only its owner reads; `null` when none is. */
  look(id: string): Promise<Result<Conversation | null, AgentFailure>>
  /** Gives the agent its seat in the channel, and tells it where it is. */
  welcome(joining: Joining): Promise<Result<void, AgentFailure>>
  /** Queues `wake` for the agent's seat in the channel. */
  hand(channel: ChannelNamed, agentId: string, wake: Wake): Promise<Result<void, AgentFailure>>
  /** Where the seat stands; `null` when the agent has none there. */
  seat(id: string, said: string): Promise<Result<SeatState | null, AgentFailure>>
  /** Has a conversation go on, when it stopped because the bank that pays for it had no credit. */
  creditCame(id: string): Promise<Result<void, AgentFailure>>
  /** What the seat does now; with `seen`, it asks only what waited there already (ADR 0105). */
  doing(id: string, seen?: readonly string[] | null): Promise<Result<SeatDoing, AgentFailure>>
  /**
   * Has the sentence `writer` just wrote in the channel answer what the seat asks (ADR 0096), when
   * they are one of those who agree to it. `seen` as `doing` takes it.
   */
  answer(
    id: string,
    writer: string,
    seen?: readonly string[] | null,
  ): Promise<Result<void, AgentFailure>>
  order(seatId: string, order: SeatOrder): Promise<Result<void, AgentFailure>>
  /** Writes what an agent says into the channel, and hands it on. */
  say(channelId: string, said: SaidByAgent): Promise<Result<void, AgentFailure>>
  /** Says in the channel that the agent does not answer the message, whose author lost the right. */
  unanswered(channelId: string, said: string, agentId: string): Promise<Result<void, AgentFailure>>
  /** Who a conversation kept there is shared with changed for someone of another place. */
  accessChanged(conversationId: string): Promise<Result<void, AgentFailure>>
  /** Takes the agent out of the channel. */
  leave(channelId: string, agentId: string): Promise<Result<void, AgentFailure>>
}

/** The agents kept in other places than this one; absent where all are together. */
export type Elsewhere = {
  /** The person whose agents this place keeps. */
  readonly person: string
  /** Whose the conversation is, wherever it is kept; `null` when nobody has it. */
  ownerOf(id: string): Promise<Result<string | null, AgentFailure>>
  /** The place that keeps the agents of this person. */
  of(personId: string): Neighbour
  /** The seats of the channel that other places keep, with their owners. */
  seatsOf(
    channelId: string,
  ): Promise<Result<readonly { readonly id: string; readonly owner: string }[], AgentFailure>>
  /**
   * Runs what is queued here in a moment, and even if this place stops meanwhile: a turn that began
   * within the request of another place would deepen the chain of requests at each reply.
   */
  soon(): Promise<void>
}

/** How long a seat may owe a reply before this place stops looking for it every minute. */
export const OWED_MS = 60 * 60_000

/** Whether sending again may work: the other place, or its storage, did not answer. */
export const isPassing = (failure: AgentFailure) => failure._tag === 'StorageUnavailable'

/** How long after a first failure another place is asked again; each next wait is twice as long. */
const FIRST_WAIT_MS = 15_000
/** How many failures in a row end it, a little more than an hour after the first. */
const TRIES_MAX = 9

/** When to ask again a place that failed once more, or `null` to give up. */
export const triedAgain = (before: Tries | undefined, now: Date): Tries | null => {
  const times = (before?.times ?? 0) + 1
  if (times >= TRIES_MAX) return null
  return { times, at: new Date(now.getTime() + FIRST_WAIT_MS * 2 ** (times - 1)).toISOString() }
}

/** Whether its moment came, for what a place did not take. */
export const isDue = (tries: Tries | undefined, now: Date): boolean =>
  tries === undefined || Date.parse(tries.at) <= now.getTime()
