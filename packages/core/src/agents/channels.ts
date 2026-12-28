// Channels (ADR 0057): a conversation of the person and several agents, and the conversation of
// two agents. A channel keeps the messages everyone reads, the person's and the agents' replies,
// and Wica never runs it itself; each agent in it has a seat, its own journal of the channel,
// which Wica runs as that agent. This module decides who answers a message, writes the messages
// into the channel, hands each seat what it reads, and holds the agents back at a limit until the
// person lets them go on.

import { type Item, type Part, replay, type Trust } from '@workers-intelligence-commons/harness'
import {
  type Mentionable,
  mentionedIn,
  mentionOf,
  SAID_IN_CHANNEL_META,
  STAY_SILENT,
} from '@workers-intelligence-commons/wica-client/api'
import { stretchesOf } from '@workers-intelligence-commons/wica-client/passage'
import { journalId, seatId } from '@workers-intelligence-commons/wica-client/protocol'
import { union } from '../authz/port.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  type AgentFailure,
  type AgentStore,
  type Conversation,
  currentJournal,
  type EditedMessage,
  type HeldMessage,
  type Place,
  type Wake,
  type Someone,
} from './port.ts'
import { GENERAL_NOTE_HEAD } from './rewrite.ts'
import { choseSilence, turnStart } from './silence.ts'
import { askedAtEnd, askersOf } from './asked.ts'
import { isSent, mayEdit, WAKE_META, wakeSourceOf } from './wakes.ts'

/** How many replies agents give one another in a channel before the person must let them go on. */
export const REPLY_LIMIT = 10

export { seatId }

type ChannelPlace = Extract<Place, { kind: 'channel' }>

/** The channel's place, or `null` for any other conversation. */
export const channelPlace = (conversation: Pick<Conversation, 'place'>): ChannelPlace | null =>
  conversation.place?.kind === 'channel' ? conversation.place : null

/**
 * Who answers a message in a channel, and who only reads it (ADR 0086). A message wakes the agents
 * it calls with an `@`, and nobody when it calls none, but for two cases that call by themselves: a
 * sentence of a person that answers the only request that waits (ADR 0063), and what one of two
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

/** Who said what in the channel, as a seat reads the channel's past when it joins. */
export function pastOf(items: readonly Item[], nameOf: (id: string) => string): string {
  return items
    .flatMap((item) => {
      if (item.kind === 'message') return [`The person: ${textOf(item.parts)}`]
      if (item.kind === 'agent_message') return [`${nameOf(item.agent)}: ${textOf(item.parts)}`]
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
  /** Whether one of the two blocked the other, whose agents then read nothing of each other. */
  readonly apart: (one: string, other: string) => Promise<boolean>
  /** Whether the person may talk to the agent (ADR 0082). */
  readonly mayTalk: (personId: string, agent: Conversation) => Promise<boolean>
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

/** Who writes a message in a channel: the person, or one of its agents. */
export type ChannelAuthor =
  | {
      readonly kind: 'person'
      readonly actionId?: string | undefined
      /** Who, when it is not the owner but someone the channel is shared with (ADR 0082). */
      readonly someone?: Someone | undefined
      /** Who has it said again, when it is not the one who said it nor the owner. */
      readonly askedBy?: readonly string[] | undefined
    }
  | {
      readonly kind: 'agent'
      readonly agentId: string
      readonly trust: Trust
      /** Who asked for what it says, when it was not the owner (ADR 0082). */
      readonly askedBy: readonly string[]
    }

const storage = (cause: unknown): Result<never, AgentFailure> =>
  fail({ _tag: 'StorageUnavailable', cause })

export function createChannels(deps: ChannelsDeps) {
  const { store } = deps

  async function read(id: string): Promise<Result<readonly Item[], AgentFailure>> {
    return deps.journals.read(id).then(
      (items) => ok(items),
      (cause: unknown) => storage(cause),
    )
  }

  /** Writes `item` at the end of the channel's journal once, whatever was written meanwhile. */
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
      const agent = await store.conversation(id)
      if (agent.ok && agent.value !== null) found.set(id, agent.value.title)
    }
    return found
  }

  /** The seat of `agentId` in the channel, made the first time the agent is there. */
  async function seatOf(
    channel: Conversation,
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
   * Tells the agent where it now is: the channel, who is there, how a message reaches it, and
   * what was said before it came.
   */
  async function welcome(
    channel: Conversation,
    agentId: string,
  ): Promise<Result<void, AgentFailure>> {
    const place = channelPlace(channel)
    if (place === null) return ok(undefined)
    const seat = await seatOf(channel, agentId)
    if (!seat.ok) return seat
    const items = await read(currentJournal(channel))
    if (!items.ok) return items
    const known = await names(place.members)
    const nameOf = (id: string) => known.get(id) ?? id
    const members = await membersOf(place)
    const callOf = (id: string) => {
      const member = members.find((it) => it.id === id)
      return member === undefined ? id : mentionOf(member, members)
    }
    const others = place.members.filter((id) => id !== agentId)
    const past = pastOf(items.value, nameOf)
    const own = (await deps.instructionsOf(agentId)).trim()
    // In the channel of someone else, "the person" would read as its own.
    const isGuest = seat.value.owner !== channel.owner
    const whose = isGuest ? await deps.personName(channel.owner) : 'the person'
    const text = [
      place.between
        ? `This is your conversation with the agent ${others.map(nameOf).join(', ')}, which ${whose} can read and write in. What you write here is read by both.`
        : `You are in the channel "${channel.title}" with ${whose} and the agents ${others.map(callOf).join(', ') || '(none yet)'}. Everyone there reads what you write.`,
      ...(isGuest
        ? [
            `${whose} is not your owner: your owner lets them talk to you. When what is asked here needs something of your owner's that is refused to you, say so and go on with the rest.`,
          ]
        : []),
      place.between
        ? 'Each message the other one writes is for you to answer, and so is one of a person that calls you.'
        : `A message that calls you, ${callOf(agentId)}, is for you to answer. When you need an answer from another agent, write its name with the @ in your reply, as above: without the @, it reads you and does not answer. Write no @ when you only speak about an agent, because each one starts its work.`,
      'You read what the others write, never their reasoning or their tools.',
      `You may leave a message of another agent unanswered, for example a thanks or a goodbye: call ${STAY_SILENT}. Nothing of yours is then posted, and the exchange ends there without the person having to step in.`,
      ...(own === '' ? [] : [`${GENERAL_NOTE_HEAD}\n${own}`]),
      ...(past === '' ? [] : [`What was said before you came:\n\n${past}`]),
    ].join('\n\n')
    const told = await deps.wake(seat.value, {
      source: { kind: 'wica' },
      input: {
        type: 'context',
        role: 'user',
        trust: 'known',
        defer: true,
        parts: [{ type: 'text', text }],
      },
      key: `joined:${seat.value.id}:${items.value.length}`,
    })
    return told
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
    const reader = await store.conversation(seat.place.agent)
    const talks =
      reader.ok && reader.value !== null && (await deps.mayTalk(agent.owner, reader.value))
    return talks ? author.trust : 'untrusted'
  }

  /** Hands a message of the channel to the seats it wakes, and to the others to read. */
  async function deliver(
    channel: Conversation,
    message: Item,
    author: ChannelAuthor,
    to: { readonly wake: readonly string[]; readonly told: readonly string[] },
    rewrites?: ReadonlyMap<string, { readonly before: string; readonly from: number }>,
    again = false,
  ): Promise<void> {
    const parts =
      message.kind === 'message' || message.kind === 'agent_message' ? message.parts : []
    // A message held at the limit was read already: when the person lets it go, it wakes anew.
    const key = `channel:${message.id}${again ? ':again' : ''}`
    const writer = author.kind === 'agent' ? await store.conversation(author.agentId) : null
    const agent = writer?.ok ? writer.value : null
    const writes =
      author.kind === 'agent' ? agent?.owner : (author.someone?.personId ?? channel.owner)
    for (const agentId of [...to.wake, ...to.told]) {
      const seat = await seatOf(channel, agentId)
      if (!seat.ok) continue
      const { owner } = seat.value
      if (writes !== undefined && writes !== owner && (await deps.apart(writes, owner))) continue
      const someone = author.kind === 'person' ? await writerFor(channel, author, owner) : undefined
      const authorName =
        author.kind === 'agent' ? (agent?.title ?? author.agentId) : (someone?.name ?? 'The person')
      const trust = author.kind === 'agent' ? await trustOf(author, agent, seat.value) : 'known'
      const askedBy = askersIn(author, agent, channel, owner, rewrites !== undefined)
      const asked = askedBy.length > 0 ? { askedBy } : {}
      const rewrite = rewrites?.get(agentId)
      const woken = to.wake.includes(agentId)
      const said = message.id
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
                  agent: someone.name,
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
            source: { kind: 'wica', said },
            input: {
              type: 'context',
              role: 'user',
              trust: author.kind === 'person' && someone === undefined ? 'owner' : trust,
              defer: true,
              parts: [
                { type: 'text', text: `${authorName} wrote in the channel: ${textOf(parts)}` },
              ],
            },
            key,
          }
      await deps.wake(seat.value, rewrite === undefined ? wake : { ...wake, rewrite })
    }
  }

  /** The members of the channel as a message calls them. */
  async function membersOf(place: ChannelPlace): Promise<readonly Mentionable[]> {
    const members: { id: string; name: string; owner: string }[] = []
    for (const id of place.members) {
      const agent = await store.conversation(id)
      const { title: name = '', owner = '' } = (agent.ok && agent.value) || {}
      members.push({ id, name, owner })
    }
    const owners = await deps.usernames([...new Set(members.map(({ owner }) => owner))])
    return members.map((member) => ({ ...member, ownerName: owners.get(member.owner) }))
  }

  /** Whom the words of `writer` call in the channel. */
  const calledIn = async (place: ChannelPlace, parts: readonly Part[], writer: string) =>
    mentionedIn(ownWords(parts), await membersOf(place), writer)

  /** The members of the channel whose seat holds a call that waits for the person's permission. */
  async function askingIn(channel: Conversation, place: ChannelPlace): Promise<string[]> {
    const asking: string[] = []
    for (const agentId of place.members) {
      const seat = await store.conversation(seatId(channel.id, agentId))
      if (!seat.ok || seat.value === null) continue
      const items = await read(currentJournal(seat.value))
      if (!items.ok) continue
      const waits = replay(items.value).calls.some(
        (call) => call.permission === 'pending' && call.result !== 'final' && !call.outcome,
      )
      if (waits) asking.push(agentId)
    }
    return asking
  }

  /** Whom a message of a person in the channel is for, and whose request it answers. */
  async function audience(
    channel: Conversation,
    place: ChannelPlace,
    parts: readonly Part[],
    writer = channel.owner,
  ) {
    // What someone writes answers only what waits for them: the request of an agent of another person
    // is answered by that person (ADR 0086). In an organization, the role of each one says it.
    const asking: string[] = []
    for (const id of await askingIn(channel, place))
      if (channel.organizationId !== null || (await ownerOf(id)) === writer) asking.push(id)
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
    const agent = await store.conversation(agentId)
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
          : { kind: 'agent', agentId: author.agentId, askedBy: author.askedBy },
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
  async function askedIn(channel: Conversation, author: ChannelAuthor): Promise<ChannelAuthor> {
    if (author.kind === 'person') return author
    const agent = await store.conversation(author.agentId)
    if (!agent.ok || agent.value === null) return author
    return { ...author, askedBy: askersIn(author, agent.value, channel, channel.owner, false) }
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
    const item = itemOf(parts, await askedIn(channel, author), id)
    const posted = await post(channel, item)
    if (!posted.ok) return posted
    const from = author.kind === 'person' ? null : author.agentId
    const to =
      author.kind === 'person'
        ? (await audience(channel, place, parts, author.someone?.personId)).to
        : recipients(place, from, await calledIn(place, parts, await ownerOf(author.agentId)))
    if (author.kind === 'person') {
      const changed = await store.updateConversation(channel.id, {
        place: { ...place, replies: 0, held: null },
      })
      if (!changed.ok) return changed
      if (place.held !== null) deps.freed(channel)
      await deliver(changed.value, item, author, to)
      return changed
    }
    const held: HeldMessage = {
      from: author.agentId,
      message: item.id,
      text: textOf(parts),
      to: to.wake,
    }
    const next = afterReply(place, held)
    const changed = await store.updateConversation(channel.id, { place: next.place })
    if (!changed.ok) return changed
    await deliver(
      changed.value,
      item,
      author,
      next.holds ? { wake: [], told: [...to.told, ...to.wake] } : to,
    )
    // Another reply may come while they wait already, and tells nothing new.
    if (next.holds && place.held === null) {
      const members = (await membersOf(place)).flatMap(({ name }) => (name === '' ? [] : [name]))
      await deps.held(changed.value, members, item.id)
    }
    return changed
  }

  return {
    seatOf,
    welcome,
    askingIn,
    say,
    membersOf,

    /**
     * The seats of the channel whose request waits for the person and that a sentence of theirs
     * is for, named or the only one that waits (ADR 0063): the sentence answers each request.
     */
    async answeredBy(
      channel: Conversation,
      parts: readonly Part[],
      writer: string,
    ): Promise<Result<Conversation[], AgentFailure>> {
      const place = channelPlace(channel)
      if (place === null) return ok([])
      const { answers } = await audience(channel, place, parts, writer)
      const seats: Conversation[] = []
      for (const agentId of answers) {
        const seat = await store.conversation(seatId(channel.id, agentId))
        if (!seat.ok) return seat
        if (seat.value !== null) seats.push(seat.value)
      }
      return ok(seats)
    },
    deliver,
    read,
    post,

    /** Posts the reply a seat's agent just finished into its channel, once. */
    async replied(seat: Conversation): Promise<Result<void, AgentFailure>> {
      if (seat.place?.kind !== 'seat') return ok(undefined)
      const { channel: channelId, agent: agentId } = seat.place
      const channel = await store.conversation(channelId)
      if (!channel.ok) return channel
      const place = channel.value === null ? null : channelPlace(channel.value)
      if (channel.value === null || place === null || channel.value.deletedAt !== null)
        return ok(undefined)
      if (!place.members.includes(agentId)) return ok(undefined)
      const items = await read(currentJournal(seat))
      if (!items.ok) return items
      const reply = replyOf(items.value)
      if (reply === null) return ok(undefined)
      const id = `said:${seat.id}:${reply.id}`
      const present = await read(currentJournal(channel.value))
      if (!present.ok) return present
      if (present.value.some((item) => item.id === id)) return ok(undefined)
      const trust: Trust = 'known'
      const said = await say(
        channel.value,
        [{ type: 'text', text: reply.text }],
        { kind: 'agent', agentId, trust, askedBy: askedAtEnd(items.value, seat.owner) },
        id,
      )
      return said.ok ? ok(undefined) : said
    },

    /** Wakes the agents a held message would have woken, and starts the count again. */
    async goOn(channel: Conversation): Promise<Result<Conversation, AgentFailure>> {
      const place = channelPlace(channel)
      if (place === null) return fail({ _tag: 'UnknownConversation', conversationId: channel.id })
      const changed = await store.updateConversation(channel.id, {
        place: { ...place, replies: 0, held: null },
      })
      if (!changed.ok || place.held === null) return changed
      deps.freed(channel)
      const { held } = place
      const items = await read(currentJournal(channel))
      if (!items.ok) return items
      const message = items.value.find((item) => item.id === held.message)
      if (message === undefined) return changed
      await deliver(
        changed.value,
        message,
        {
          kind: 'agent',
          agentId: held.from,
          trust: 'known',
          askedBy: askersOf(wakeSourceOf(message), channel.owner),
        },
        { wake: held.to, told: [] },
        undefined,
        true,
      )
      return changed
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
      const seatRewrites = new Map<string, { before: string; from: number }>()
      const seatsNow: Record<string, number> = {}
      const seatsNext: Record<string, number> = {}
      for (const agentId of place.members) {
        const seat = await store.conversation(seatId(channel.id, agentId))
        if (!seat.ok) return seat
        if (seat.value === null) continue
        seatsNow[agentId] = seat.value.branch
        const journal = await read(currentJournal(seat.value))
        if (!journal.ok) return journal
        const before = journal.value.find((item) => saidOf(item) === original.id)?.id
        if (before === undefined) continue
        seatRewrites.set(agentId, { before, from: seat.value.rewrites })
        seatsNext[agentId] = seat.value.rewrites + 1
      }
      const sent = kept.filter((item) => item.kind === 'message' || item.kind === 'agent_message')
      const branches = { ...place.seatBranches }
      branches[String(channel.branch)] = { ...seatsNow, ...branches[String(channel.branch)] }
      branches[String(rewrites)] = { ...seatsNow, ...seatsNext }
      const changed = await store.updateConversation(channel.id, {
        rewrites,
        branch: rewrites,
        branches: [
          ...channel.branches,
          { journal: rewrites, parent: channel.branch, at: sent.length },
        ],
        place: { ...place, replies: 0, held: null, seatBranches: branches },
      })
      if (!changed.ok) return changed
      if (place.held !== null) deps.freed(channel)
      const author = editorOf(original, edit)
      const words = parts ?? original.parts
      const message = itemOf(words, { ...author, actionId })
      const posted = await post(changed.value, message)
      if (!posted.ok) return posted
      const writer = author.someone?.personId ?? channel.owner
      const to = recipients(place, null, await calledIn(place, words, writer))
      await deliver(changed.value, message, author, to, seatRewrites)
      return changed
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
const SEAT_OWN = ['rewrites', 'branch', 'branches', 'earlier', 'toolsChanged'] as const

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
      // An agent hidden, or the channel hidden, tells the person nothing of it there.
      hidden: agent.value.hidden || channel.value?.hidden === true,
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
