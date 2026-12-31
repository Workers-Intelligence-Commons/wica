// Channels (ADR 0057): a conversation of the person and several agents, and the conversation of
// two agents. A channel keeps the messages everyone reads, the person's and the agents' replies,
// and Wica never runs it itself; each agent in it has a seat, its own journal of the channel,
// which Wica runs as that agent. This module decides who answers a message, writes the messages
// into the channel, hands each seat what it reads, and holds the agents back at a limit until the
// person lets them go on.

import type { Item, Part, Trust } from '@workers-intelligence-commons/harness'
import {
  cardId,
  cardWriter,
  type Mentionable,
  mentionedIn,
  mentionOf,
  SAID_IN_CHANNEL_META,
  STAY_SILENT,
  wiconseilWords,
} from '@workers-intelligence-commons/wica-client/api'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import { journalId, seatId } from '@workers-intelligence-commons/wica-client/protocol'
import { union, UNKNOWN_ASKER } from '../authz/port.ts'
import { nameOnly, namesApart, quoted, quotedList } from '../services/port.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  type AgentFailure,
  type AgentStore,
  type Conversation,
  type ConversationChange,
  currentJournal,
  type EditedMessage,
  type Handing,
  type HeldMessage,
  type Place,
  type SeatRewrite,
  type Tries,
  type Wake,
  type Wiconseil,
  type Someone,
} from './port.ts'
import {
  type Elsewhere,
  isPassing,
  type Joining,
  isDue,
  OWED_MS,
  type SaidByAgent,
  type SeatDoing,
  type SeatState,
  triedAgain,
} from './elsewhere.ts'
import { waitingCalls } from './answer.ts'
import { GENERAL_NOTE_HEAD } from './rewrite.ts'
import { choseSilence, turnStart } from './silence.ts'
import { askedAtEnd, askersOf, carried, cutsTurn, isUnderWay, waitsForCall } from './asked.ts'
import { isSent, mayEdit, WAKE_META, wakeSourceOf } from './wakes.ts'
import { CARD_ASKED, cardRequest, wiconseilWelcome } from './wiconseil.ts'

/** How many replies agents give one another in a channel before the person must let them go on. */
export const REPLY_LIMIT = 10

export { seatId }

export type ChannelPlace = Extract<Place, { kind: 'channel' }>
type SeatPlace = Extract<Place, { kind: 'seat' }>

/** When what is under way here, or could not be read, is looked at again. */
const LOOK_SOON_MS = 15_000

/** The channel's place, or `null` for any other conversation. */
export const channelPlace = (conversation: Pick<Conversation, 'place'>): ChannelPlace | null =>
  conversation.place?.kind === 'channel' ? conversation.place : null

/**
 * Who answers a message in a channel, and who only reads it (ADR 0086). A message wakes the agents
 * it calls with an `@`, and nobody when it calls none, but for two cases that call by themselves: a
 * sentence of a person that answers the only request that waits (ADR 0096), and what one of two
 * agents says in their own conversation, which the other one answers.
 * `waiting`: the agents whose request waits for a person.
 */
export function recipients(
  place: Pick<ChannelPlace, 'members' | 'between'>,
  from: string | null,
  called: readonly string[],
  waiting: readonly string[] = [],
): { readonly wake: string[]; readonly told: string[] } {
  const others = place.members.filter((id) => id !== from)
  const asked = called.filter((id) => others.includes(id))
  const answered = from === null ? waiting.filter((id) => others.includes(id)) : []
  const wake =
    asked.length > 0
      ? asked
      : from !== null
        ? place.between
          ? others
          : []
        : answered.length === 1
          ? answered
          : []
  return { wake, told: others.filter((id) => !wake.includes(id)) }
}

/**
 * The place after an agent's reply: it counts toward the limit, and past it the agents it would
 * wake wait for the person.
 */
export function afterReply(
  place: ChannelPlace,
  held: HeldMessage,
): { readonly place: ChannelPlace; readonly holds: boolean } {
  const replies = place.replies + 1
  const holds = held.to.length > 0 && replies >= REPLY_LIMIT
  return { place: { ...place, replies, held: holds ? held : place.held }, holds }
}

/** What the author says, without the words of the passages they comment on: those name nobody. */
const ownWords = (parts: readonly Part[]) =>
  stretchesOf(textOf(parts))
    .map(({ text }) => text)
    .join('\n')

const textOf = (parts: readonly Part[]) =>
  parts
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('')
    .trim()

/**
 * The text of a seat's reply: the texts the agent wrote since what started its turn, or none
 * when it chose not to answer.
 */
export function replyOf(
  items: readonly Item[],
): { readonly id: string; readonly text: string } | null {
  // An agent that chose not to answer another agent says nothing in the channel.
  if (choseSilence(items)) return null
  const start = turnStart(items)
  const texts = items.slice(start + 1).filter((item) => item.kind === 'text')
  const last = texts.at(-1)
  if (last === undefined) return null
  const text = texts
    .map((item) => (item.kind === 'text' ? item.text : ''))
    .join('\n\n')
    .trim()
  return text === '' ? null : { id: last.id, text }
}

/** The message of the channel that an item of a seat's journal is, by its identifier there. */
export const saidOf = (item: Item): string | undefined =>
  (item.meta?.[WAKE_META] as { readonly said?: string } | undefined)?.said

/** `text` with a mark before each line, so that none of its lines reads as anyone else's words. */
const cited = (text: string) =>
  text
    .split(/\r\n|[\n\v\f\r\u0085\u2028\u2029]/u)
    .map((line) => `> ${line}`)
    .join('\n')

/**
 * Who said what in the channel, as a seat reads the channel's past when it joins. `person` is how it
 * names whoever has the channel.
 */
export function pastOf(
  items: readonly Item[],
  nameOf: (id: string) => string,
  person: string,
): string {
  return items
    .flatMap((item) => {
      if (item.kind === 'message') return [`${person}:\n${cited(textOf(item.parts))}`]
      if (item.kind === 'agent_message')
        return [`${quoted(nameOf(item.agent))}:\n${cited(textOf(item.parts))}`]
      return []
    })
    .join('\n\n')
}

/** What the channel module needs from the agents module. */
export type ChannelsDeps = {
  /** The store, which shows a seat with its agent's settings. */
  readonly store: AgentStore
  /** The journals, by their own identifier. */
  readonly journals: {
    read(id: string): Promise<readonly Item[]>
    append(id: string, expectedLast: string | null, items: readonly Item[]): Promise<unknown>
  }
  readonly now: () => Date
  readonly newId: () => string
  /** The instructions an agent wrote for itself, which every conversation of it starts with. */
  readonly instructionsOf: (agentId: string) => Promise<string>
  /** How a person is called, for an agent of someone else that reads what they write. */
  readonly personName: (personId: string) => Promise<string>
  /** The username of each of the people who has one, which tells two agents of one name apart. */
  readonly usernames: (ids: readonly string[]) => Promise<ReadonlyMap<string, string>>
  /** Those of these agents someone else than their owner may manage, and so rename (ADR 0082). */
  readonly managed: (agents: readonly string[]) => Promise<ReadonlySet<string>>
  /** Whether one of the two blocked the other, whose agents then read nothing of each other. */
  readonly apart: (one: string, other: string) => Promise<boolean>
  /** Whether the person may talk to the agent (ADR 0082). */
  readonly mayTalk: (personId: string, agent: Conversation) => Promise<boolean>
  /** The conversation `id`, also when another place keeps it. */
  readonly look: (id: string) => Promise<Result<Conversation | null, AgentFailure>>
  /** The agents other places keep; absent where all are together. */
  readonly elsewhere?: Elsewhere
  /** Called when something is left to do in a moment, for a platform that sets an alarm. */
  readonly scheduled?: () => void
  /** Whether each of those who ask may talk to the agent of the seat there (ADR 0082). */
  readonly mayAsk: (
    seat: Conversation,
    askers: readonly string[],
  ) => Promise<Result<boolean, AgentFailure>>
  /** Queues `wake` for the seat and runs its queue in the background. */
  readonly wake: (seat: Conversation, wake: Wake) => Promise<Result<void, AgentFailure>>
  /** Counts nothing as seen of a seat that has just been made (ADR 0075). */
  readonly nothingSeen: (seat: Conversation) => Promise<void>
  /** Tells the person that the agents named `names` wait for them, since `message` (ADR 0077). */
  readonly held: (
    channel: Conversation,
    names: readonly string[],
    message: string,
  ) => Promise<unknown>
  /** Called once the person let the agents of a channel go on. */
  readonly freed: (channel: Conversation) => void
}

/** What asks for the card as the Wiconseil stands. */
const cardAsked = ({ id }: Conversation, { asked }: Wiconseil) =>
  `${CARD_ASKED}${id}:${asked?.times ?? 0}`

/** Who writes a message in a channel: the person, or one of its agents. */
export type ChannelAuthor =
  | {
      readonly kind: 'person'
      readonly actionId?: string | undefined
      /** Who, when it is not the owner but someone the channel is shared with (ADR 0082). */
      readonly someone?: Someone | undefined
      /** Who has it said again, when it is not the one who said it nor the owner. */
      readonly askedBy?: readonly string[] | undefined
      /** The last items they had before them as they wrote, when it waited to leave (ADR 0105). */
      readonly seen?: readonly string[] | undefined
    }
  | {
      readonly kind: 'agent'
      readonly agentId: string
      readonly trust: Trust
      /** Who asked for what it says, when it was not the owner (ADR 0082). */
      readonly askedBy: readonly string[]
      /** Who only wrote what it read before, whose access nothing here needs. */
      readonly readFrom?: readonly string[] | undefined
    }

/** How long what waits in a seat's queue counts as about to be taken: one left there longer failed. */
const TAKEN_MS = 5 * 60_000

const IDLE: SeatDoing = { works: false, asks: [], queued: false }

const storage = (cause: unknown): Result<never, AgentFailure> =>
  fail({ _tag: 'StorageUnavailable', cause })

export function createChannels(deps: ChannelsDeps) {
  const { store, elsewhere } = deps
  /** The last change under way of each channel's place, which the next one waits for. */
  const changing = new Map<string, Promise<unknown>>()
  /** How many times this process is handing something of each channel on. */
  const handingNow = new Map<string, number>()

  /** Changes the place of the channel from what it is now, one change after the other. */
  function change(
    channel: Conversation,
    alter: (place: ChannelPlace) => ChannelPlace,
    more: ConversationChange = {},
  ): Promise<Result<Conversation, AgentFailure>> {
    const { id } = channel
    const run = async (): Promise<Result<Conversation, AgentFailure>> => {
      const found = await store.conversation(id)
      if (!found.ok) return found
      const place = found.value === null ? null : channelPlace(found.value)
      if (place === null) return fail({ _tag: 'UnknownConversation', conversationId: id })
      return store.updateConversation(id, { ...more, place: alter(place) })
    }
    const changed = (changing.get(id) ?? Promise.resolve()).then(run, run)
    changing.set(id, changed)
    void changed.finally(() => {
      if (changing.get(id) === changed) changing.delete(id)
    })
    return changed
  }

  /** Runs `work` while this process answers for what the channel hands on. */
  async function handingOf<A>(channel: Conversation, work: () => Promise<A>): Promise<A> {
    const { id } = channel
    handingNow.set(id, (handingNow.get(id) ?? 0) + 1)
    try {
      return await work()
    } finally {
      const left = (handingNow.get(id) ?? 1) - 1
      if (left > 0) handingNow.set(id, left)
      else handingNow.delete(id)
    }
  }

  /**
   * Keeps that `handing` was handed on, but to the agents of `missed`, which are tried again later,
   * and later each time. The channel says it once Wica gives up.
   */
  async function handed(channel: Conversation, handing: Handing, missed: readonly string[]) {
    const tries = missed.length === 0 ? null : triedAgain(handing.tries, deps.now())
    if (tries === null)
      for (const agentId of missed) await post(channel, await unreached(handing, agentId))
    const left: readonly Handing[] =
      tries === null
        ? []
        : [
            handing.kind === 'welcome'
              ? { ...handing, tries }
              : {
                  ...handing,
                  tries,
                  wake: handing.wake.filter((id) => missed.includes(id)),
                  told: handing.told.filter((id) => missed.includes(id)),
                },
          ]
    await change(channel, ({ handing: all, ...place }) => {
      const next = (all ?? []).flatMap((it) => (it.id === handing.id ? left : [it]))
      return next.length === 0 ? place : { ...place, handing: next }
    })
    if (tries !== null) deps.scheduled?.()
  }

  /** Hands a message of the channel on, and keeps what no place took. */
  async function handOn(
    channel: Conversation,
    message: Item,
    author: ChannelAuthor,
    handing: Extract<Handing, { kind: 'message' }>,
  ): Promise<void> {
    await handed(channel, handing, await deliver(channel, message, author, handing))
    // It may have found that the last one awaited will not answer.
    if (channelPlace(channel)?.wiconseil !== undefined) await askForCard(channel, true)
  }

  /** The neighbour that keeps the agent or the channel `id`; `null` when it is here or nowhere. */
  async function keeperOf(id: string) {
    if (elsewhere === undefined) return ok(null)
    const owner = await elsewhere.ownerOf(id)
    if (!owner.ok) return owner
    return ok(
      owner.value === null || owner.value === elsewhere.person ? null : elsewhere.of(owner.value),
    )
  }

  async function read(id: string): Promise<Result<readonly Item[], AgentFailure>> {
    return deps.journals.read(id).then(
      (items) => ok(items),
      (cause: unknown) => storage(cause),
    )
  }

  /** Writes `item` at the end of the journal of the channel, or of a seat, once, whatever was written meanwhile. */
  async function post(channel: Conversation, item: Item): Promise<Result<void, AgentFailure>> {
    const target = currentJournal(channel)
    for (let tries = 0; tries < 5; tries++) {
      const items = await read(target)
      if (!items.ok) return items
      if (items.value.some((it) => it.id === item.id)) return ok(undefined)
      const written = await deps.journals
        .append(target, items.value.at(-1)?.id ?? null, [item])
        .then(() => null)
        .catch((cause: unknown) => cause)
      if (written === null) return ok(undefined)
    }
    return storage('the channel could not be written')
  }

  const names = async (ids: readonly string[]) => {
    const found = new Map<string, string>()
    for (const id of ids) {
      const agent = await deps.look(id)
      if (agent.ok && agent.value !== null) found.set(id, agent.value.title)
    }
    return found
  }

  /** The seat of `agentId` in the channel, made the first time the agent is there. */
  async function seatOf(
    channel: Pick<Conversation, 'id'>,
    agentId: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const id = seatId(channel.id, agentId)
    const found = await store.conversation(id)
    if (!found.ok) return found
    if (found.value !== null) return ok(found.value)
    const agent = await store.conversation(agentId)
    if (!agent.ok) return agent
    if (agent.value === null) return fail({ _tag: 'UnknownConversation', conversationId: agentId })
    const made = await store.createConversation({
      ...agent.value,
      id,
      agent: 'seat',
      madeBy: null,
      place: { kind: 'seat', channel: channel.id, agent: agentId },
      title: '',
      instructions: '',
      webhookToken: null,
      rewrites: 0,
      branch: 0,
      branches: [],
      earlier: [],
      toolsChanged: false,
      folder: null,
      favorite: false,
      hidden: false,
      sheet: null,
      look: null,
      createdAt: deps.now(),
      deletedAt: null,
    })
    if (!made.ok) return made
    await deps.nothingSeen(made.value)
    return store
      .conversation(id)
      .then((seat) =>
        seat.ok && seat.value !== null ? ok(seat.value) : seat.ok ? storage('no seat') : seat,
      )
  }

  /**
   * The seat of the agent in the channel, wherever it is kept, made here the first time the agent is
   * there: one of another place is what its owner's agent is, and is made as it is first handed
   * something.
   */
  async function readerOf(
    channel: Conversation,
    agentId: string,
  ): Promise<Result<{ readonly seat: Conversation; readonly here: boolean }, AgentFailure>> {
    const agent = elsewhere === undefined ? null : await store.conversation(agentId)
    if (agent !== null && !agent.ok) return agent
    if (agent === null || agent.value !== null) {
      const seat = await seatOf(channel, agentId)
      return seat.ok ? ok({ seat: seat.value, here: true }) : seat
    }
    const far = await deps.look(agentId)
    if (!far.ok) return far
    if (far.value === null) return fail({ _tag: 'UnknownConversation', conversationId: agentId })
    const place = { kind: 'seat', channel: channel.id, agent: agentId } as const
    const id = seatId(channel.id, agentId)
    return ok({ seat: { ...far.value, id, agent: 'seat', place }, here: false })
  }

  /** Queues `wake` for the seat of the agent, where that seat is kept. */
  async function handTo(
    channel: Conversation,
    agentId: string,
    { seat, here }: { readonly seat: Conversation; readonly here: boolean },
    wake: Wake,
  ): Promise<Result<void, AgentFailure>> {
    if (here || elsewhere === undefined) return deps.wake(seat, wake)
    return elsewhere.of(seat.owner).hand(namedChannel(channel), agentId, wake)
  }

  /** Keeps that the seat may owe the channel a reply for `wake`, before its turn can be cut short. */
  async function owing(seat: Conversation, wake: Wake): Promise<Result<void, AgentFailure>> {
    if (seat.place?.kind !== 'seat' || wake.input.type === 'context') return ok(undefined)
    // The channel can be reached again, so what it did not take before goes first.
    if (seat.place.tries !== undefined) await sayReply(seat)
    const { tries: _tries, ...now } = seat.place
    const place = { ...now, owes: deps.now().toISOString() }
    const kept = await store.updateConversation(seat.id, { place })
    deps.scheduled?.()
    return kept.ok ? ok(undefined) : kept
  }

  /**
   * Tells the agent where it now is: the channel, who is there, how a message reaches it, and
   * what was said before it came.
   */
  async function welcome(
    channel: Conversation,
    agentId: string,
    at?: number,
  ): Promise<Result<void, AgentFailure>> {
    const place = channelPlace(channel)
    if (place === null) return ok(undefined)
    const reader = await readerOf(channel, agentId)
    if (!reader.ok) return reader
    const items = await read(currentJournal(channel))
    if (!items.ok) return items
    const { owner, id: seatOfIt } = reader.value.seat
    const members = readBy(await membersOf(place), owner)
    const nameOf = (id: string) => members.find((it) => it.id === id)?.name ?? nameOnly(id)
    const callOf = (id: string) => {
      const member = members.find((it) => it.id === id)
      return member === undefined ? id : mentionOf(member, members)
    }
    const whose = owner === channel.owner ? '' : calledBy(await deps.personName(channel.owner))
    const before = items.value.slice(0, at)
    const joining: Joining = {
      channel: namedChannel(channel),
      agentId,
      called: callOf(agentId),
      others: place.members
        .filter((member) => member !== agentId)
        .map(place.between ? nameOf : callOf),
      whose,
      // What was said since is handed to it as any message.
      past: pastOf(before, nameOf, whose === '' ? 'The person' : quoted(whose)),
      askedBy: union(
        ...before.filter(isSaid).map((item) => writersOf(channel, authorOf(channel, item), owner)),
      ),
      key: `joined:${seatOfIt}:${at ?? items.value.length}`,
    }
    return reader.value.here || elsewhere === undefined
      ? greet(joining)
      : elsewhere.of(owner).welcome(joining)
  }

  /** Gives the agent, which this place keeps, its seat in the channel and its welcome there. */
  async function greet(joining: Joining): Promise<Result<void, AgentFailure>> {
    const { channel, agentId, called, others, past, askedBy, key } = joining
    const seat = await seatOf(channel, agentId)
    if (!seat.ok) return seat
    const own = (await deps.instructionsOf(agentId)).trim()
    // In the channel of someone else, "the person" would read as its own.
    const isGuest = seat.value.owner !== channel.owner
    const whose = isGuest ? quoted(joining.whose) : 'the person'
    const text = [
      channel.wiconseil
        ? wiconseilWelcome(whose)
        : channel.between
          ? `This is your conversation with the agent ${quotedList(others)}, which ${whose} can read and write in. What you write here is read by both.`
          : // Its title may be anyone's words, which no agent needs to answer there.
            `You are in a channel with ${whose} and the agents ${others.join(', ') || '(none yet)'}. Everyone there reads what you write.`,
      ...(isGuest
        ? [
            `${whose} is not your owner: your owner lets them talk to you. When what is asked here needs something of your owner's that is refused to you, say so and go on with the rest.`,
          ]
        : []),
      ...(channel.wiconseil
        ? []
        : [
            channel.between
              ? 'Each message the other one writes is for you to answer, and so is one of a person that calls you.'
              : `A message that calls you, ${called}, is for you to answer. When you need an answer from another agent, write its name with the @ in your reply, as above: without the @, it reads you and does not answer. Write no @ when you only speak about an agent, because each one starts its work.`,
            'You read what the others write, never their reasoning or their tools.',
            `You may leave a message of another agent unanswered, for example a thanks or a goodbye: call ${STAY_SILENT}. Nothing of yours is then posted, and the exchange ends there without the person having to step in.`,
          ]),
      ...(own === '' ? [] : [`${GENERAL_NOTE_HEAD}\n${own}`]),
      ...(past === '' ? [] : [`What was said before you came:\n\n${past}`]),
    ].join('\n\n')
    return deps.wake(seat.value, {
      source: { kind: 'wica', askedBy },
      input: {
        type: 'context',
        role: 'user',
        trust: 'known',
        defer: true,
        parts: [{ type: 'text', text }],
      },
      key,
    })
  }

  /**
   * Who writes, for an agent of `owner`: nobody but the person when it is its owner, and someone by
   * their name otherwise, the owner of the channel included.
   */
  async function writerFor(
    channel: Conversation,
    author: Extract<ChannelAuthor, { kind: 'person' }>,
    owner: string,
  ): Promise<Someone | undefined> {
    const personId = author.someone?.personId ?? channel.owner
    if (personId === owner) return undefined
    return author.someone ?? { personId, name: await deps.personName(personId) }
  }

  /**
   * How far the seat trusts what `agent` says: as the agent does, but as words from outside when its
   * owner may not talk to the one that reads them.
   */
  async function trustOf(
    author: Extract<ChannelAuthor, { kind: 'agent' }>,
    agent: Conversation | null,
    seat: Conversation,
  ): Promise<Trust> {
    if (agent === null || agent.owner === seat.owner || seat.place?.kind !== 'seat')
      return author.trust
    const reader = await deps.look(seat.place.agent)
    const talks =
      reader.ok && reader.value !== null && (await deps.mayTalk(agent.owner, reader.value))
    return talks ? author.trust : 'untrusted'
  }

  /**
   * Hands a message of the channel to the seats it wakes, and to the others to read. Returns the
   * agents it could not reach and may later. `forCard`: it is an answer, for the card it is written
   * from (ADR 0107).
   */
  async function deliver(
    channel: Conversation,
    message: Item,
    author: ChannelAuthor,
    to: Omit<Extract<Handing, { kind: 'message' }>, 'kind' | 'id'>,
    forCard = false,
  ): Promise<readonly string[]> {
    const { rewrites, again = false } = to
    const missed: string[] = []
    const parts =
      message.kind === 'message' || message.kind === 'agent_message' ? message.parts : []
    // A message held at the limit was read already: when the person lets it go, it wakes anew.
    const key = `channel:${message.id}${again ? ':again' : ''}`
    const writer = author.kind === 'agent' ? await deps.look(author.agentId) : null
    // Without whose agent it is, nothing would say that they ask for it too.
    if (writer !== null && !writer.ok) return [...to.wake, ...to.told]
    const agent = writer?.value ?? null
    const place = channelPlace(channel)
    const members = agent === null || place === null ? [] : await membersOf(place)
    /** The name of the agent that wrote, as those of `owner` read it: it may have left since. */
    const agentName = (owner: string) =>
      agent === null
        ? 'agent'
        : (readBy(members, owner).find(({ id }) => id === agent.id)?.name ??
          (nameOnly(agent.title) || 'Wicamarade'))
    const writes =
      author.kind === 'agent' ? agent?.owner : (author.someone?.personId ?? channel.owner)
    for (const agentId of [...to.wake, ...to.told]) {
      const reader = await readerOf(channel, agentId)
      if (!reader.ok) {
        if (isPassing(reader.failure)) missed.push(agentId)
        continue
      }
      const { seat } = reader.value
      const { owner } = seat
      if (writes !== undefined && writes !== owner && (await deps.apart(writes, owner))) continue
      // Its place in the channel may end a moment after the block of the two (ADR 0085).
      if (channel.owner !== owner && (await deps.apart(channel.owner, owner))) continue
      const someone = author.kind === 'person' ? await writerFor(channel, author, owner) : undefined
      const authorName =
        author.kind === 'agent'
          ? quoted(agentName(owner))
          : someone === undefined
            ? 'The person'
            : quoted(calledBy(someone.name))
      const trust = author.kind === 'agent' ? await trustOf(author, agent, seat) : 'known'
      const askedBy = askersIn(author, agent, channel, owner, rewrites !== undefined)
      const asked = askedBy.length > 0 ? { askedBy } : {}
      const readFrom = readersIn(author, owner, askedBy)
      const wrote = readFrom.length > 0 ? { readFrom } : {}
      const rewrite = rewrites?.[agentId]
      const woken = to.wake.includes(agentId)
      const said = message.id
      const askers = union(askedBy, someone === undefined ? [] : [someone.personId])
      if (woken) {
        const may = await deps.mayAsk(seat, askers)
        if (may.ok && !may.value) {
          await post(channel, notForThem(message, agentId, seat.title, askers.length > 1))
          continue
        }
      }
      const wake: Wake = woken
        ? author.kind === 'person'
          ? someone === undefined
            ? {
                source: { kind: 'person', said, ...asked },
                input: { type: 'message', parts: [...parts] },
                key,
              }
            : {
                source: { kind: 'person', someone, said, ...asked },
                input: {
                  type: 'agent_message',
                  agent: calledBy(someone.name),
                  trust: 'known',
                  parts: [...parts],
                },
                key,
              }
          : {
              source: {
                kind: 'agent',
                agentId: author.agentId,
                said,
                askedBy,
                ...wrote,
              },
              input: {
                type: 'agent_message',
                agent: author.agentId,
                trust,
                parts: [...parts],
              },
              key,
            }
        : {
            // It wakes nobody, and whoever wrote it asks for the turn that reads it all the same.
            source: {
              kind: 'wica',
              said,
              askedBy: askers,
              ...wrote,
              ...(forCard ? { lasting: true } : {}),
            },
            input: {
              type: 'context',
              role: 'user',
              trust: author.kind === 'person' && someone === undefined ? 'owner' : trust,
              defer: true,
              parts: [
                {
                  type: 'text',
                  text: `${authorName} ${forCard ? 'answered the question' : 'wrote in the channel'}:\n${cited(textOf(parts))}`,
                },
                ...parts.filter((part) => part.type === 'file'),
              ],
            },
            key,
          }
      const whole = rewrite === undefined ? wake : { ...wake, rewrite }
      const taken = await handTo(channel, agentId, reader.value, whole)
      if (taken.ok) continue
      if (isPassing(taken.failure)) missed.push(agentId)
      // Its owner took the access back since it was asked about, just above.
      else if (woken) await post(channel, notForThem(message, agentId, seat.title, false))
    }
    return missed
  }

  /**
   * What the channel says when the agent a message is for does not answer who wrote it: without it,
   * they would wait for an answer that never comes.
   */
  function notForThem(message: Item, agentId: string, name: string, several: boolean): Item {
    const text = `${quoted(name)} does not answer this message: its owner has not let ${several ? 'everyone who asks for this' : 'whoever wrote it'} talk to it. They can share it from its settings.`
    return told(`unanswered:${message.id}:${agentId}`, text)
  }

  /** What the channel says of an agent whose place did not answer for as long as Wica tried. */
  async function unreached(handing: Handing, agentId: string): Promise<Item> {
    const known = await deps.look(agentId)
    const owner = known.ok ? null : await elsewhere?.ownerOf(agentId)
    const whose = owner?.ok && owner.value !== null ? await deps.personName(owner.value) : null
    const name =
      known.ok && known.value !== null
        ? quoted(known.value.title)
        : `A Wicamarade of ${whose === null ? 'someone else' : quoted(whose)}`
    const tried = `${name} could not be reached for an hour`
    if (handing.kind === 'welcome')
      return told(
        `unreached:${agentId}:${handing.at}`,
        `${tried}, so it does not know yet that it is in this channel. Write to it with an @ before its name to try again.`,
      )
    return told(
      `unreached:${handing.id}:${agentId}${handing.again ? ':again' : ''}`,
      handing.wake.includes(agentId)
        ? `${tried}, so it does not answer this message. Write to it again to try once more.`
        : `${tried}, so it has not read this message.`,
    )
  }

  /** What Wica itself says in a channel. */
  function told(id: string, text: string): Item {
    return {
      id,
      at: deps.now().toISOString(),
      kind: 'context',
      role: 'user',
      trust: 'known',
      parts: [{ type: 'text', text }],
      meta: { [WAKE_META]: { kind: 'wica' } },
    }
  }

  /** The members of the channel as a message calls them. */
  async function membersOf(place: ChannelPlace): Promise<readonly Member[]> {
    const members: { id: string; name: string; owner: string }[] = []
    for (const id of place.members) {
      const agent = await deps.look(id)
      const { title: name = '', owner = '' } = (agent.ok && agent.value) || {}
      members.push({ id, name, owner })
    }
    const owners = await deps.usernames([...new Set(members.map(({ owner }) => owner))])
    const short = namesApart(members, 'Wicamarade')
    const managed = await deps.managed(members.map(({ id }) => id))
    return members.map((member, i) => ({
      ...member,
      ownerName: owners.get(member.owner),
      alias: short[i] as string,
      managed: managed.has(member.id),
    }))
  }

  /** Whom the words of `writer` call in the channel. */
  const calledIn = async (place: ChannelPlace, parts: readonly Part[], writer: string) =>
    mentionedIn(ownWords(parts), await membersOf(place), writer)

  /** The requests for a card this process is handing on, which no queue holds yet. */
  const handingCard = new Set<string>()

  /**
   * Whether the seat finished a reply that its channel has not taken yet: it is sent again by itself,
   * so asking anyone for the same thing meanwhile would pay for it twice.
   */
  const holdsReply = ({ place, owner }: Conversation, items: readonly Item[]): boolean => {
    if (place?.kind !== 'seat' || place.owes === undefined) return false
    if (deps.now().getTime() - Date.parse(place.owes) >= OWED_MS) return false
    if (isUnderWay(items, owner) || waitsForCall(items)) return false
    const end = items.findLast((item) => item.kind === 'text' || cutsTurn(item))
    return end !== undefined && !cutsTurn(end) && end.at >= place.owes
  }

  /** What the seat of an agent does now, which this place keeps; `seen` as `waitingCalls` reads it. */
  async function doingOf(
    id: string,
    seen?: readonly string[] | null,
  ): Promise<Result<SeatDoing, AgentFailure>> {
    const seat = await store.conversation(id)
    if (!seat.ok) return seat
    if (seat.value === null) return ok(IDLE)
    // Read first: what leaves the queue is run by then.
    const queue = await store.queued(id)
    if (!queue.ok) return queue
    const running = await store.running([id], deps.now())
    if (!running.ok) return running
    const items = await read(currentJournal(seat.value))
    if (!items.ok) return items
    const asks = waitingCalls(items.value, seen).map(({ callId }) => callId)
    // What a break, a request or a failure keeps in the queue may stay there for long.
    const queued =
      !seat.value.stopped &&
      waitingCalls(items.value).length === 0 &&
      queue.value.some(
        ({ input, queuedAt }) =>
          input.type !== 'context' && deps.now().getTime() - queuedAt.getTime() < TAKEN_MS,
      )
    return ok({
      works: running.value.length > 0,
      asks,
      queued: queued || holdsReply(seat.value, items.value),
    })
  }

  /** What each agent of the channel does there now, wherever it is kept. */
  async function doingIn(channel: Conversation, place: ChannelPlace, seen?: readonly string[]) {
    return Promise.all(
      place.members.map(async (agentId) => {
        const id = seatId(channel.id, agentId)
        const agent = await deps.look(agentId)
        const owner = (agent.ok && agent.value?.owner) || ''
        const keeper = elsewhere === undefined ? ok(null) : await keeperOf(agentId)
        const doing = !keeper.ok
          ? keeper
          : await (keeper.value === null ? doingOf(id, seen) : keeper.value.doing(id, seen))
        // One whose place does not answer is shown as doing nothing, though nothing says so.
        return { agentId, owner, known: doing.ok, ...(doing.ok ? doing.value : IDLE) }
      }),
    )
  }

  /** Whom a message of a person in the channel is for, and whose request it answers. */
  async function audience(
    channel: Conversation,
    place: ChannelPlace,
    parts: readonly Part[],
    writer = channel.owner,
    seen?: readonly string[],
  ) {
    // What someone writes answers only what waits for them: the request of an agent of another person
    // is answered by that person (ADR 0086). In an organization, the role of each one says it.
    const asking = (await doingIn(channel, place, seen))
      .filter(
        (it) => it.asks.length > 0 && (channel.organizationId !== null || it.owner === writer),
      )
      .map(({ agentId }) => agentId)
    const named = await calledIn(place, parts, writer)
    const to = recipients(place, null, named, asking)
    // A sentence answers the request of the one it calls, or of the only one that asks; when several
    // ask and it calls nobody, it answers none: the person says which.
    const answers =
      named.length > 0
        ? named.filter((id) => asking.includes(id))
        : asking.length === 1
          ? asking
          : []
    return { to, answers }
  }

  const ownerOf = async (agentId: string) => {
    const agent = await deps.look(agentId)
    return (agent.ok && agent.value?.owner) || ''
  }

  /** What `author` says in a channel, as the channel keeps it. */
  function itemOf(parts: readonly Part[], author: ChannelAuthor, id?: string): Item {
    const at = deps.now().toISOString()
    const itemId =
      id ??
      (author.kind === 'person' && author.actionId !== undefined
        ? `message:${author.actionId}`
        : deps.newId())
    const meta = {
      [SAID_IN_CHANNEL_META]: true,
      [WAKE_META]:
        author.kind === 'person'
          ? {
              kind: 'person',
              ...(author.actionId ? { actionId: author.actionId } : {}),
              ...(author.someone ? { someone: author.someone } : {}),
              ...(author.askedBy ? { askedBy: author.askedBy } : {}),
            }
          : {
              kind: 'agent',
              agentId: author.agentId,
              askedBy: author.askedBy,
              ...(author.readFrom?.length ? { readFrom: author.readFrom } : {}),
            },
    }
    return author.kind === 'person' && author.someone === undefined
      ? { id: itemId, at, kind: 'message', parts: [...parts], meta }
      : {
          id: itemId,
          at,
          kind: 'agent_message',
          agent: author.kind === 'agent' ? author.agentId : (author.someone?.name ?? ''),
          trust: author.kind === 'agent' ? author.trust : 'known',
          parts: [...parts],
          meta,
        }
  }

  /** The author as the channel keeps them: what an agent of someone else says is asked by its owner. */
  async function askedIn(
    channel: Conversation,
    author: ChannelAuthor,
  ): Promise<Result<ChannelAuthor, AgentFailure>> {
    if (author.kind === 'person') return ok(author)
    const agent = await deps.look(author.agentId)
    if (!agent.ok) return agent
    const askedBy =
      agent.value === null
        ? union(author.askedBy, [UNKNOWN_ASKER])
        : askersIn(author, agent.value, channel, channel.owner, false)
    return ok({ ...author, askedBy, readFrom: readersIn(author, channel.owner, askedBy) })
  }

  /**
   * Writes a message into the channel and hands it on. The person's message lets the agents go
   * on: their count of replies starts again. An agent's message counts toward the limit, past
   * which the agents it would wake wait for the person.
   */
  async function say(
    channel: Conversation,
    parts: readonly Part[],
    author: ChannelAuthor,
    id?: string,
  ): Promise<Result<Conversation, AgentFailure>> {
    const place = channelPlace(channel)
    if (place === null) return fail({ _tag: 'UnknownConversation', conversationId: channel.id })
    const asked = await askedIn(channel, author)
    if (!asked.ok) return asked
    const item = itemOf(parts, asked.value, id)
    const from = author.kind === 'person' ? null : author.agentId
    const answers = from !== null && place.members.includes(from)
    const to =
      place.wiconseil !== undefined
        ? // Its question is for every agent there, and what one answers for none (ADR 0107).
          { wake: answers ? [] : [...place.members], told: [] }
        : author.kind === 'person'
          ? (await audience(channel, place, parts, author.someone?.personId, author.seen)).to
          : recipients(place, from, await calledIn(place, parts, await ownerOf(author.agentId)))
    return handingOf(channel, async () => {
      let handing = { kind: 'message', id: item.id, ...to } as const
      let before = place
      let holds = false
      // What it hands on is kept before the message is written: a message nobody was handed would
      // wait for an answer for ever, and one that was not written is said again by its author.
      const changed = await change(channel, (now) => {
        before = now
        if (author.kind === 'person') return toHand({ ...now, replies: 0, held: null }, handing)
        // Said again after a stop, it was counted already.
        if (now.handing?.some((it) => it.id === item.id)) return now
        const held = {
          from: author.agentId,
          message: item.id,
          text: textOf(parts),
          to: to.wake,
        }
        const next = afterReply(now, held)
        holds = next.holds
        if (holds) handing = { ...handing, wake: [], told: [...to.told, ...to.wake] }
        return toHand(next.place, handing)
      })
      if (!changed.ok) return changed
      const posted = await post(channel, item)
      if (!posted.ok) return posted
      if (author.kind === 'person' && before.held !== null) deps.freed(channel)
      await handOn(changed.value, item, asked.value, handing)
      // Another reply may come while they wait already, and tells nothing new.
      if (holds && before.held === null) {
        const members = (await membersOf(place)).flatMap(({ name }) => (name === '' ? [] : [name]))
        await deps.held(changed.value, members, item.id)
      }
      return changed
    })
  }

  /** What an agent says in the channel, wherever the agent is kept; said once by its identifier. */
  async function sayAs(
    channel: Conversation,
    said: SaidByAgent,
  ): Promise<Result<void, AgentFailure>> {
    const { parts, agentId, trust, askedBy, readFrom } = said
    const wiconseil = channelPlace(channel)?.wiconseil
    const isCard = wiconseil !== undefined && said.answers?.startsWith(CARD_ASKED) === true
    // One asked for the card before another took its turn is late: the card is the other's to write.
    if (isCard && said.answers !== cardAsked(channel, wiconseil)) return ok(undefined)
    const id = isCard ? cardId(channel.id) : said.id
    const present = await read(currentJournal(channel))
    if (!present.ok) return present
    // What it answers was changed since, or is in a branch no longer shown: it answers nothing here.
    if (
      !isCard &&
      said.answers !== undefined &&
      !present.value.some((item) => item.id === said.answers)
    )
      return ok(undefined)
    if (!present.value.some((item) => item.id === id)) {
      const author = { kind: 'agent', agentId, trust, askedBy, readFrom } as const
      const done = await say(channel, parts, author, id)
      if (!done.ok) return done
    }
    if (wiconseil === undefined) return ok(undefined)
    const after = await (isCard ? cardWritten(channel) : askForCard(channel, true))
    return after.ok ? ok(undefined) : after
  }

  /** Changes where the card of the channel stands, from what is kept now. */
  const changeCard = (
    channel: Conversation,
    alter: (place: ChannelPlace, wiconseil: Wiconseil) => ChannelPlace,
  ) => change(channel, (now) => (now.wiconseil === undefined ? now : alter(now, now.wiconseil)))

  const cardWritten = (channel: Conversation) =>
    changeCard(channel, (now, wiconseil) => ({
      ...now,
      wiconseil: { ...wiconseil, written: true },
    }))

  /**
   * Whether the one asked for the card may be writing it when its place does not answer: for as long
   * as anything is waited for, and unless its place never took the request.
   */
  const isAwaited = (channel: Conversation, wiconseil: Wiconseil, items: readonly Item[]) => {
    const { asked } = wiconseil
    if (asked?.at === undefined) return false
    if (deps.now().getTime() - Date.parse(asked.at) >= OWED_MS) return false
    const givenUp = `unreached:${cardAsked(channel, wiconseil)}:${asked.writer}`
    return !items.some(({ id }) => id === givenUp)
  }

  /** Whether nobody else can be asked for the card yet, as nothing says whether it is being written. */
  async function cardHeldIn(channel: Conversation): Promise<boolean> {
    const place = channelPlace(channel)
    const { asked, written } = place?.wiconseil ?? { asked: null, written: false }
    if (!place?.wiconseil || asked === null || written || elsewhere === undefined) return false
    // One that left writes nothing, so the card can be asked for at once.
    if (!place.members.includes(asked.writer)) return false
    const items = await read(currentJournal(channel))
    if (!items.ok || !isAwaited(channel, place.wiconseil, items.value)) return false
    const doing = await doingIn(channel, { ...place, members: [asked.writer] })
    return doing.some(({ known }) => !known)
  }

  /**
   * Asks one agent of the Wiconseil for the card, from what was answered so far (ADR 0107). By itself,
   * once `whole`, it does so only when each one answered or could not be handed the question, and
   * nobody was asked yet.
   */
  async function askForCard(
    channel: Conversation,
    whole = false,
  ): Promise<Result<Conversation, AgentFailure>> {
    const place = channelPlace(channel)
    if (place?.wiconseil === undefined)
      return fail({ _tag: 'UnknownConversation', conversationId: channel.id })
    const { asked, written } = place.wiconseil
    const items = await read(currentJournal(channel))
    if (!items.ok) return items
    const { answers, card, unreached: out } = wiconseilWords(channel.id, items.value)
    // A stop between the card and the mark of it left the mark to make.
    if (card !== null) return written ? ok(channel) : cardWritten(channel)
    const awaited = place.members.some((id) => !answers.has(id) && !out.has(id))
    if (whole && (asked !== null || awaited || answers.size === 0)) return ok(channel)
    if (asked !== null) {
      if (handingCard.has(cardAsked(channel, place.wiconseil))) return ok(channel)
      const doing = await doingIn(channel, place)
      const last = doing.find(({ agentId }) => agentId === asked.writer)
      const mayWrite = last?.known === false && isAwaited(channel, place.wiconseil, items.value)
      if (last?.works || last?.queued || mayWrite) return ok(channel)
    }
    const of = [...answers.keys()]
    const writer = cardWriter(place.members, new Set(of), asked?.writer)
    if (writer === null)
      return fail({
        _tag: 'NotOffered',
        reason:
          of.length === 0
            ? 'Nobody has answered yet: wait for one answer.'
            : 'Whoever answered is no longer here, and none of the others has answered: nobody can write the card.',
      })
    const times = (asked?.times ?? 0) + 1
    const request = `${CARD_ASKED}${channel.id}:${times}`
    handingCard.add(request)
    return handingOf(channel, async () => {
      const changed = await changeCard(channel, (now, wiconseil) => {
        // Someone else asked for it at the same moment.
        if ((wiconseil.asked?.times ?? 0) !== times - 1) return now
        const next = { ...wiconseil, asked: { times, writer, of, at: deps.now().toISOString() } }
        const handing = { id: cardAsked(channel, next), wake: [writer], told: [] }
        return toHand({ ...now, wiconseil: next }, { kind: 'message', ...handing })
      })
      if (!changed.ok) return changed
      await handCard(changed.value, {
        kind: 'message',
        id: request,
        wake: [writer],
        told: [],
      })
      return changed
    }).finally(() => handingCard.delete(request))
  }

  /**
   * Takes the agent out of the channel, whatever took it away. In a Wiconseil that waited for it
   * alone, the card is then asked for.
   */
  async function takeOut(
    channel: Conversation,
    agentId: string,
  ): Promise<Result<void, AgentFailure>> {
    const left = await change(channel, (now) => withoutMember(now, agentId))
    if (!left.ok) return left
    if (channelPlace(left.value)?.wiconseil === undefined || left.value.deletedAt !== null)
      return ok(undefined)
    const asked = await askForCard(left.value, true)
    // Nobody left can write it, which keeps nobody from leaving.
    return asked.ok || !isPassing(asked.failure) ? ok(undefined) : asked
  }

  /** Hands the answers to the agent that writes the card, then asks it for the card. */
  async function handCard(
    channel: Conversation,
    handing: Extract<Handing, { kind: 'message' }>,
  ): Promise<void> {
    const place = channelPlace(channel)
    const asked = place?.wiconseil?.asked
    const items = await read(currentJournal(channel))
    if (!items.ok) return handed(channel, handing, handing.wake)
    const { question, answers } = wiconseilWords(channel.id, items.value)
    // Another one was asked since.
    if (
      !place ||
      !asked ||
      question === null ||
      handing.id !== cardAsked(channel, place.wiconseil!)
    )
      return handed(channel, handing, [])
    const { writer, of } = asked
    for (const answer of of.flatMap((id) => answers.get(id) ?? [])) {
      const to = { wake: [], told: [writer] }
      const missed = await deliver(channel, answer, authorOf(channel, answer), to, true)
      if (missed.length > 0) return handed(channel, handing, missed)
    }
    const missing = place.members.filter((id) => !of.includes(id))
    const reader = await deps.look(writer)
    const known = readBy(
      await membersOf(place),
      reader.ok ? (reader.value?.owner ?? null) : null,
    ).filter(({ id }) => missing.includes(id))
    const text = cardRequest(known.map(({ name }) => name))
    // Whoever asked the question asks for its card.
    const author = authorOf(channel, question)
    const message = itemOf([{ type: 'text', text }], author, handing.id)
    const to = { wake: [writer], told: [] }
    await handed(channel, handing, await deliver(channel, message, author, to))
  }

  /** The first of these moments that is to come; one that came already is for a little later. */
  function firstOf(moments: readonly (string | undefined)[]): Date | null {
    if (moments.length === 0) return null
    const soon = soonAgain().getTime()
    const now = deps.now().getTime()
    const times = moments.map((at) => (at === undefined ? soon : Date.parse(at)))
    return new Date(Math.min(...times.map((time) => (time > now ? time : soon))))
  }
  const soonAgain = () => new Date(deps.now().getTime() + LOOK_SOON_MS)

  /** Hands on what a stop or a failure left in the channel; when to look at it again, if at all. */
  async function goThrough(channel: Conversation): Promise<Date | null> {
    // This process is at it: what it could not hand is kept as it ends.
    if (handingNow.has(channel.id)) return soonAgain()
    const place = channelPlace(channel)
    if (place?.handing === undefined || channel.deletedAt !== null) return null
    const handing = place.handing.filter((it) => isDue(it.tries, deps.now()))
    if (handing.length === 0) return firstOf(place.handing.map(({ tries }) => tries?.at))
    const items = await read(currentJournal(channel))
    if (!items.ok) return soonAgain()
    await handingOf(channel, async () => {
      for (const it of handing) {
        if (it.kind === 'welcome') {
          const welcomed = await welcome(channel, it.id, it.at)
          await handed(channel, it, !welcomed.ok && isPassing(welcomed.failure) ? [it.id] : [])
          continue
        }
        const message = items.value.find((item) => item.id === it.id)
        if (it.id.startsWith(CARD_ASKED)) await handCard(channel, it)
        // Its author was told it was not said.
        else if (message === undefined) await handed(channel, it, [])
        else await handOn(channel, message, authorOf(channel, message), it)
      }
    })
    const now = await store.conversation(channel.id)
    if (!now.ok) return soonAgain()
    const left = channelPlace(now.value ?? channel)?.handing ?? []
    return firstOf(left.map(({ tries }) => tries?.at))
  }

  /** Keeps that the seat owes nothing, unless something else waits in its queue. */
  async function settled(seat: Conversation): Promise<void> {
    if (seat.place?.kind !== 'seat') return
    const queue = await store.queued(seat.id)
    if (!queue.ok || queue.value.length > 0) return
    await keepSeat(seat.id, ({ owes: _owes, tries: _tries, ...place }) => place)
  }

  /** Has the seat keep no reply its channel did not take, since someone stopped what is said there. */
  async function stoppedReply(seat: Conversation): Promise<void> {
    if (seat.place?.kind !== 'seat' || seat.place.owes === undefined) return
    const running = await store.running([seat.id], deps.now())
    // The turn it cuts leaves nothing to post, and what waits in the queue is for a later one.
    if (running.ok && running.value.length === 0) await settled(seat)
    await keepSeat(seat.id, ({ tries: _tries, ...place }) => place)
  }

  /** Changes where the seat stands, from what is kept now. */
  async function keepSeat(id: string, alter: (place: SeatPlace) => SeatPlace) {
    const seat = await store.conversation(id)
    if (!seat.ok || seat.value?.place?.kind !== 'seat') return
    await store.updateConversation(id, { place: alter(seat.value.place) })
  }

  /** Posts the reply a stop or a failure kept from the channel; when to look again, if at all. */
  async function payOff(seat: Conversation): Promise<Date | null> {
    if (seat.place?.kind !== 'seat' || seat.place.owes === undefined) return null
    const { tries } = seat.place
    if (tries !== undefined && !isDue(tries, deps.now())) return new Date(tries.at)
    const isRecent = deps.now().getTime() - Date.parse(seat.place.owes) < OWED_MS
    const later = isRecent ? soonAgain() : null
    // Whoever runs it posts its reply as its turn ends.
    const running = await store.running([seat.id], deps.now())
    if (!running.ok || running.value.length > 0) return later
    const queue = await store.queued(seat.id)
    if (!queue.ok || queue.value.length > 0) return later
    const items = await read(currentJournal(seat))
    if (!items.ok) return soonAgain()
    // What waits for the person may wait for good. Their answer has it owe again.
    if (waitsForCall(items.value)) {
      await settled(seat)
      return null
    }
    if (isUnderWay(items.value, seat.owner)) return later
    // A reply someone stopped is not posted, as when nothing cuts this place.
    const end = items.value.findLast((item) => item.kind === 'text' || cutsTurn(item))
    if (end === undefined || cutsTurn(end)) {
      await settled(seat)
      return null
    }
    if ((await replied(seat)).ok) return null
    const now = await store.conversation(seat.id)
    const left = now.ok && now.value?.place?.kind === 'seat' ? now.value.place : seat.place
    return left.owes === undefined ? null : firstOf([left.tries?.at])
  }

  /** Posts the reply a seat's agent just finished into its channel, once. */
  async function replied(seat: Conversation): Promise<Result<void, AgentFailure>> {
    const done = await sayReply(seat)
    if (!done.ok && isPassing(done.failure)) await missedReply(seat)
    return done
  }

  /**
   * Keeps that the channel did not take the reply of the seat, to send it later. Once Wica gives up,
   * nothing can be said in a channel that cannot be reached, so the agent learns it, and says again
   * what matters if someone writes to it there.
   */
  async function missedReply(seat: Conversation): Promise<void> {
    let isOver = false
    await keepSeat(seat.id, (place) => {
      const { owes, tries: before, ...rest } = place
      const now = deps.now()
      const tries = triedAgain(before, now)
      isOver = tries === null
      return tries === null ? rest : { ...rest, owes: owes ?? now.toISOString(), tries }
    })
    if (!isOver) return deps.scheduled?.()
    const text =
      'Your last answer did not reach the channel, which could not be reached for an hour: nobody there read it. If someone writes to you there again, give again what still matters of it.'
    const at = deps.now().toISOString()
    await post(seat, { ...told(`unreached:${at}`, text), defer: true } as Item)
  }

  /** Takes the agent of the seat out of its channel, which another place keeps. */
  async function leaveFrom(
    seat: Conversation,
    before?: Tries,
  ): Promise<Result<void, AgentFailure>> {
    if (seat.place?.kind !== 'seat') return ok(undefined)
    const { channel, agent } = seat.place
    const keeper = await keeperOf(channel)
    // A channel that is gone holds nobody.
    const left = keeper.ok ? ((await keeper.value?.leave(channel, agent)) ?? ok(undefined)) : keeper
    const isMissed = !left.ok && isPassing(left.failure)
    const leaving = isMissed ? triedAgain(before, deps.now()) : null
    await keepSeat(seat.id, ({ leaving: _leaving, ...place }) =>
      leaving === null ? place : { ...place, leaving },
    )
    if (leaving !== null) deps.scheduled?.()
    return isMissed ? left : ok(undefined)
  }

  /** Tells the channel again that the agent left it; when to look at it again, if at all. */
  async function leaveAgain(seat: Conversation): Promise<Date | null> {
    if (seat.place?.kind !== 'seat' || seat.place.leaving === undefined) return null
    const { leaving, agent, channel } = seat.place
    if (!isDue(leaving, deps.now())) return new Date(leaving.at)
    const own = await store.conversation(agent)
    const owner = await elsewhere?.ownerOf(channel)
    if (!own.ok || !owner?.ok) return soonAgain()
    // Its owner let whoever has the channel talk to it again since: it stays.
    if (own.value !== null && owner.value !== null && (await deps.mayTalk(owner.value, own.value)))
      await keepSeat(seat.id, ({ leaving: _leaving, ...place }) => place)
    else await leaveFrom(seat, leaving)
    const now = await store.conversation(seat.id)
    if (!now.ok) return soonAgain()
    return now.value?.place?.kind === 'seat' && now.value.place.leaving !== undefined
      ? firstOf([now.value.place.leaving.at])
      : null
  }

  /**
   * Says in the channel, wherever it is kept, that the agent of the seat does not answer what waited
   * in its queue, as whoever wrote it may not talk to it any more.
   */
  async function dropped(seat: Conversation, wake: Wake): Promise<void> {
    const said = 'said' in wake.source ? wake.source.said : undefined
    if (seat.place?.kind !== 'seat' || said === undefined) return
    const { channel, agent } = seat.place
    const keeper = await keeperOf(channel)
    if (keeper.ok && keeper.value !== null) await keeper.value.unanswered(channel, said, agent)
    else await unanswered(channel, said, agent)
  }

  /** Says in a channel kept here that the agent does not answer the message `said`. */
  async function unanswered(
    channelId: string,
    said: string,
    agentId: string,
  ): Promise<Result<void, AgentFailure>> {
    const channel = await store.conversation(channelId)
    if (!channel.ok) return channel
    if (channel.value === null || channelPlace(channel.value) === null) return ok(undefined)
    const items = await read(currentJournal(channel.value))
    if (!items.ok) return items
    const message = items.value.find((item) => item.id === said)
    if (message === undefined) return ok(undefined)
    const known = (await names([agentId])).get(agentId)
    const posted = await post(
      channel.value,
      notForThem(message, agentId, known ?? 'The Wicamarade', false),
    )
    if (posted.ok && channelPlace(channel.value)?.wiconseil !== undefined)
      await askForCard(channel.value, true)
    return posted
  }

  async function sayReply(seat: Conversation): Promise<Result<void, AgentFailure>> {
    if (seat.place?.kind !== 'seat') return ok(undefined)
    const { channel: channelId, agent: agentId } = seat.place
    const channel = await store.conversation(channelId)
    if (!channel.ok) return channel
    const keeper = channel.value === null ? await keeperOf(channelId) : ok(null)
    if (!keeper.ok) return keeper
    const items = await read(currentJournal(seat))
    if (!items.ok) return items
    const reply = replyOf(items.value)
    const began = items.value[turnStart(items.value)]
    const answers = began === undefined ? undefined : saidOf(began)
    const place = channel.value === null ? null : channelPlace(channel.value)
    const isIn =
      keeper.value !== null ||
      (channel.value?.deletedAt === null && place?.members.includes(agentId) === true)
    if (reply === null || !isIn) {
      await settled(seat)
      return ok(undefined)
    }
    const said: SaidByAgent = {
      id: `said:${seat.id}:${reply.id}`,
      agentId,
      parts: [{ type: 'text', text: reply.text }],
      trust: 'known',
      ...carried(askedAtEnd(items.value, seat.owner)),
      ...(answers === undefined ? {} : { answers }),
    }
    const done =
      keeper.value !== null
        ? await keeper.value.say(channelId, said)
        : await sayAs(channel.value as Conversation, said)
    if (!done.ok && isPassing(done.failure)) return done
    await settled(seat)
    return ok(undefined)
  }

  /** Where the seat of an agent stands, which this place keeps. */
  async function stateOf(
    id: string,
    said: string,
  ): Promise<Result<SeatState | null, AgentFailure>> {
    const seat = await store.conversation(id)
    if (!seat.ok) return seat
    if (seat.value === null) return ok(null)
    const { branch, rewrites } = seat.value
    const journal = await read(currentJournal(seat.value))
    if (!journal.ok) return journal
    const before = journal.value.find((item) => saidOf(item) === said)?.id
    return ok({ branch, rewrites, ...(before === undefined ? {} : { before }) })
  }

  return {
    seatOf,
    welcome,
    say,
    askForCard,
    cardHeldIn,
    takeOut,
    membersOf,

    /**
     * The seats of the channel whose request waits for `writer` and that a sentence of theirs is for,
     * called or the only one that waits (ADR 0096): the sentence answers each request.
     */
    async answeredBy(
      channel: Conversation,
      parts: readonly Part[],
      writer: string,
      seen?: readonly string[],
    ): Promise<Result<readonly string[], AgentFailure>> {
      const place = channelPlace(channel)
      if (place === null) return ok([])
      const { answers } = await audience(channel, place, parts, writer, seen)
      return ok(answers.map((agentId) => seatId(channel.id, agentId)))
    },
    doingIn,
    doingOf,
    change,
    greet,
    owing,
    sayAs,
    stateOf,
    replied,
    stoppedReply,
    leaveFrom,
    dropped,
    unanswered,
    keeperOf,

    /**
     * Welcomes the agents that join, once the channel keeps that it has to: `change` puts them in
     * its place.
     */
    async join(
      channel: Conversation,
      agents: readonly string[],
      alter: (place: ChannelPlace) => ChannelPlace,
      more?: ConversationChange,
    ): Promise<Result<Conversation, AgentFailure>> {
      const items = await read(currentJournal(channel))
      if (!items.ok) return items
      const at = items.value.length
      return handingOf(channel, async () => {
        const welcomes = agents.map((id) => ({ kind: 'welcome', id, at }) as const)
        const changed = await change(channel, (now) => welcomes.reduce(toHand, alter(now)), more)
        if (!changed.ok) return changed
        for (const it of welcomes) {
          const welcomed = await welcome(changed.value, it.id, at)
          const isMissed = !welcomed.ok && isPassing(welcomed.failure)
          await handed(changed.value, it, isMissed ? [it.id] : [])
          if (!welcomed.ok && !(isMissed && elsewhere !== undefined)) return welcomed
        }
        return changed
      })
    },

    /**
     * Goes on with what a stop or a failure cut short. Returns when to look again, or `null` when
     * nothing is left.
     */
    async takeUp(): Promise<Result<Date | null, AgentFailure>> {
      const moments: (Date | null)[] = []
      const all = await store.cutShort()
      if (!all.ok) return all
      for (const id of all.value) {
        const found = await store.conversation(id)
        if (!found.ok) moments.push(soonAgain())
        else if (found.value?.place?.kind === 'channel') moments.push(await goThrough(found.value))
        else if (found.value !== null)
          moments.push(await leaveAgain(found.value), await payOff(found.value))
      }
      const left = moments.filter((at) => at !== null).map((at) => at.getTime())
      return ok(left.length === 0 ? null : new Date(Math.min(...left)))
    },

    /** Wakes the agents a held message would have woken, and starts the count again. */
    async goOn(channel: Conversation): Promise<Result<Conversation, AgentFailure>> {
      const place = channelPlace(channel)
      if (place === null) return fail({ _tag: 'UnknownConversation', conversationId: channel.id })
      const { held } = place
      if (held === null) return change(channel, (now) => ({ ...now, replies: 0, held: null }))
      const handing = {
        kind: 'message',
        id: held.message,
        wake: held.to,
        told: [],
        again: true,
      } as const
      return handingOf(channel, async () => {
        const changed = await change(channel, (now) =>
          toHand({ ...now, replies: 0, held: null }, handing),
        )
        if (!changed.ok) return changed
        deps.freed(channel)
        const items = await read(currentJournal(channel))
        if (!items.ok) return items
        const message = items.value.find((item) => item.id === held.message)
        if (message === undefined) return changed
        const source = wakeSourceOf(message)
        const askedBy = askersOf(source, channel.owner)
        const { readFrom } = source ?? {}
        const author = {
          kind: 'agent',
          agentId: held.from,
          trust: 'known',
          askedBy,
          readFrom,
        } as const
        await handOn(changed.value, message, author, handing)
        return changed
      })
    },

    /**
     * Rewrites the channel from the person's message `itemId` (ADR 0033): the channel goes on from
     * a new journal that keeps what came before it, with `parts` in its place, and the journal of
     * every agent there is rewritten at the same point. The branches of the channel keep which
     * journal each agent had there, so that showing one shows theirs.
     */
    async rewrite(
      channel: Conversation,
      edit: EditedMessage,
    ): Promise<Result<Conversation, AgentFailure>> {
      const { itemId, parts, actionId, by } = edit
      const place = channelPlace(channel)
      if (place === null) return fail({ _tag: 'UnknownConversation', conversationId: channel.id })
      const items = await read(currentJournal(channel))
      if (!items.ok) return items
      const named = items.value.findIndex((item) => item.id === itemId)
      // Making a reply again rewrites from the message of a person it answers, as it was.
      const at = items.value.findLastIndex((item, i) => i <= named && byPerson(item))
      const original = items.value[at]
      if (named < 0 || original === undefined || !isSaid(original))
        return fail({ _tag: 'UnknownMessage', conversationId: channel.id, itemId })
      if (!mayEdit(original, by))
        return fail({ _tag: 'NotTheirMessage', conversationId: channel.id })
      const kept = items.value.slice(0, at)
      const rewrites = channel.rewrites + 1
      const target = journalId(channel.id, rewrites)
      const present = await read(target)
      if (!present.ok) return present
      if (present.value.length === 0 && kept.length > 0) {
        const copied = await deps.journals
          .append(target, null, kept)
          .then(() => null)
          .catch((cause: unknown) => cause)
        if (copied !== null) return storage(copied)
      }
      // Each agent's journal is rewritten before the message it read at that point.
      const seatRewrites: Record<string, SeatRewrite> = {}
      const seatsNow: Record<string, number> = {}
      const seatsNext: Record<string, number> = {}
      for (const agentId of place.members) {
        const id = seatId(channel.id, agentId)
        const agent = elsewhere === undefined ? null : await store.conversation(agentId)
        if (agent !== null && !agent.ok) return agent
        const keeper = agent === null || agent.value !== null ? ok(null) : await keeperOf(agentId)
        if (!keeper.ok) return keeper
        const seat = await (keeper.value === null
          ? stateOf(id, original.id)
          : keeper.value.seat(id, original.id))
        if (!seat.ok) return seat
        if (seat.value === null) continue
        const { branch, rewrites: from, before } = seat.value
        seatsNow[agentId] = branch
        if (before === undefined) continue
        seatRewrites[agentId] = { before, from }
        seatsNext[agentId] = from + 1
      }
      const sent = kept.filter((item) => item.kind === 'message' || item.kind === 'agent_message')
      const branches = { ...place.seatBranches }
      branches[String(channel.branch)] = { ...seatsNow, ...branches[String(channel.branch)] }
      branches[String(rewrites)] = { ...seatsNow, ...seatsNext }
      const author = editorOf(original, edit)
      const words = parts ?? original.parts
      const message = itemOf(words, { ...author, actionId })
      const writer = author.someone?.personId ?? channel.owner
      const to = recipients(place, null, await calledIn(place, words, writer))
      const handing = { kind: 'message', id: message.id, ...to, rewrites: seatRewrites } as const
      return handingOf(channel, async () => {
        const changed = await change(
          channel,
          (now) => toHand({ ...now, replies: 0, held: null, seatBranches: branches }, handing),
          {
            rewrites,
            branch: rewrites,
            branches: [
              ...channel.branches,
              { journal: rewrites, parent: channel.branch, at: sent.length },
            ],
          },
        )
        if (!changed.ok) return changed
        if (place.held !== null) deps.freed(channel)
        const posted = await post(changed.value, message)
        if (!posted.ok) return posted
        await handOn(changed.value, message, author, handing)
        return changed
      })
    },
  }
}

export type Channels = ReturnType<typeof createChannels>

/**
 * The people other than `owner`, whose agent reads it, who ask for what `author` says: those the
 * author names, and the owner of the agent that says it. For an agent of someone else, whatever
 * happens in a channel is also asked by its owner, but for what that agent's own person just wrote.
 */
const askersIn = (
  author: ChannelAuthor,
  agent: Pick<Conversation, 'owner'> | null,
  channel: Pick<Conversation, 'owner'>,
  owner: string,
  rewritten: boolean,
): readonly string[] =>
  union(
    author.askedBy ?? [],
    agent === null ? [] : [agent.owner],
    owner !== channel.owner &&
      (author.kind === 'agent' || author.askedBy !== undefined || rewritten)
      ? [channel.owner]
      : [],
  ).filter((id) => id !== owner)

/** The people other than `owner` who only wrote what `author` had read, and ask for nothing. */
const readersIn = (
  author: ChannelAuthor,
  owner: string,
  askedBy: readonly string[],
): readonly string[] =>
  author.kind === 'person'
    ? []
    : (author.readFrom ?? []).filter((id) => id !== owner && !askedBy.includes(id))

/**
 * The people other than `owner` whose words an item of the channel's journal holds. The journal keeps
 * whose agent spoke among those who asked, but for whoever has the channel.
 */
const writersOf = (
  channel: Pick<Conversation, 'owner'>,
  author: ChannelAuthor,
  owner: string,
): readonly string[] =>
  union(author.askedBy ?? [], author.kind === 'agent' ? (author.readFrom ?? []) : [], [
    author.kind === 'person' && author.someone ? author.someone.personId : channel.owner,
  ]).filter((id) => id !== owner)

/** The author of a message of the channel, as its journal keeps them. */
function authorOf(channel: Conversation, item: Item): ChannelAuthor {
  const source = wakeSourceOf(item)
  if (source?.kind === 'agent')
    return {
      kind: 'agent',
      agentId: source.agentId,
      trust: item.kind === 'agent_message' ? item.trust : 'known',
      askedBy: askersOf(source, channel.owner),
      readFrom: source.readFrom,
    }
  const { someone, askedBy } = source?.kind === 'person' ? source : {}
  return { kind: 'person', someone, askedBy }
}

/** What a model reads as the name of a person or an agent that is not its own person's. */
const calledBy = (name: string) => nameOnly(name) || 'someone'

/**
 * A member of a channel. `alias` is what the agents of others read as its name, and those of its
 * owner too once it is `managed` by someone else, who may have chosen the name.
 */
type Member = Mentionable & { readonly alias: string; readonly managed: boolean }

/** The members of a channel under the names the agents of `reader` read (ADR 0082). */
const readBy = (members: readonly Member[], reader: string | null): readonly Member[] =>
  members.map((it) => (it.owner === reader && !it.managed ? it : { ...it, name: it.alias }))

/** What a seat needs to know of its channel. */
const namedChannel = (channel: Conversation) => ({
  id: channel.id,
  owner: channel.owner,
  title: channel.title,
  between: channelPlace(channel)?.between === true,
  ...(channelPlace(channel)?.wiconseil === undefined ? {} : { wiconseil: true }),
})

const without = (all: readonly Handing[] | undefined, id: string) =>
  (all ?? []).filter((it) => it.id !== id)

/** The place with `handing` to hand on, which a stop may cut short. */
const toHand = (place: ChannelPlace, handing: Handing): ChannelPlace => ({
  ...place,
  handing: [...without(place.handing, handing.id), handing],
})

/** Whether a person wrote the item, its owner or someone the channel is shared with. */
const byPerson = (item: Item) => isSent(item) && (wakeSourceOf(item)?.kind ?? 'person') === 'person'
const isSaid = (item: Item): item is Extract<Item, { kind: 'message' | 'agent_message' }> =>
  isSent(item)

/** Who says the message once edited: whoever writes new words, or whoever wrote it at first. */
function editorOf(
  original: Item,
  { parts, from, by }: Pick<EditedMessage, 'parts' | 'from' | 'by'>,
): Extract<ChannelAuthor, { kind: 'person' }> {
  if (parts !== undefined)
    return from?.kind === 'someone'
      ? { kind: 'person', someone: { personId: from.personId, name: from.name } }
      : { kind: 'person' }
  const source = wakeSourceOf(original)
  return {
    kind: 'person',
    ...(source?.kind === 'person' ? { someone: source.someone } : {}),
    ...(by === undefined ? {} : { askedBy: [by.personId] }),
  }
}

/** What a seat keeps of its own: its journals and where it is; the rest is its agent's. */
const SEAT_OWN = ['place', 'rewrites', 'branch', 'branches', 'earlier', 'toolsChanged'] as const

/**
 * The store that shows a seat as its agent in that channel: the agent's settings, model, rights
 * and budget, with the seat's own journals. A change of the journals goes to the seat, and any
 * other change to its agent, so the agent stays one whatever channel it works in.
 */
export function seated(store: AgentStore): AgentStore {
  const compose = async (seat: Conversation): ReturnType<AgentStore['conversation']> => {
    if (seat.place?.kind !== 'seat') return ok(seat)
    const agent = await store.conversation(seat.place.agent)
    if (!agent.ok) return agent
    if (agent.value === null) return ok(null)
    const channel = await store.conversation(seat.place.channel)
    if (!channel.ok) return channel
    return ok({
      ...agent.value,
      id: seat.id,
      place: seat.place,
      rewrites: seat.rewrites,
      branch: seat.branch,
      branches: seat.branches,
      earlier: seat.earlier,
      toolsChanged: seat.toolsChanged,
      webhookToken: null,
      // An agent hidden, or the channel hidden, tells the person nothing of it there. How someone
      // else arranged their own channel changes nothing for them.
      hidden:
        agent.value.hidden || (channel.value?.owner === agent.value.owner && channel.value.hidden),
      createdAt: seat.createdAt,
      deletedAt: seat.deletedAt ?? agent.value.deletedAt,
    })
  }
  return {
    ...store,
    async conversation(id) {
      const found = await store.conversation(id)
      if (!found.ok || found.value === null) return found
      return compose(found.value)
    },
    async updateConversation(id, change) {
      const found = await store.conversation(id)
      if (!found.ok) return found
      const seat = found.value
      if (seat?.place?.kind !== 'seat') return store.updateConversation(id, change)
      const own: Record<string, unknown> = {}
      const agents: Record<string, unknown> = {}
      for (const [field, value] of Object.entries(change))
        ((SEAT_OWN as readonly string[]).includes(field) ? own : agents)[field] = value
      if (Object.keys(agents).length > 0) {
        const changed = await store.updateConversation(seat.place.agent, agents)
        if (!changed.ok) return changed
      }
      const changed = await store.updateConversation(id, own)
      if (!changed.ok) return changed
      const composed = await compose(changed.value)
      if (!composed.ok) return composed
      return composed.value === null
        ? fail({ _tag: 'UnknownConversation', conversationId: id })
        : ok(composed.value)
    },
  }
}

/** The channel's place once `agentId` left it. */
export function withoutMember(place: ChannelPlace, agentId: string): ChannelPlace {
  const members = place.members.filter((id) => id !== agentId)
  const held =
    place.held === null || place.held.from === agentId
      ? null
      : { ...place.held, to: place.held.to.filter((id) => id !== agentId) }
  return { ...place, members, held }
}
