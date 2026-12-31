// The search in what was said (ADR 0099), as a service: in every conversation of the person, or in
// one they may read, which may be someone else's.

import type {
  FoundMessageView,
  MessagesFoundView,
} from '@workers-intelligence-commons/wica-client/api'
import { around, wordsOf } from '@workers-intelligence-commons/wica-client/said'
import {
  type Conversation,
  conversationResource,
  currentJournal,
  nameOfRoom,
} from '../agents/port.ts'
import type { Rights } from '../authz/port.ts'
import {
  chosenBy,
  idOf,
  number,
  object,
  Refusal,
  type Service,
  type ServiceCall,
  text,
  writtenBy,
} from '../services/port.ts'
import { journalId } from '@workers-intelligence-commons/wica-client/protocol'
import type { FoundMessage } from './port.ts'
import type { SaidSearch } from './search.ts'

export type SaidServicesOptions = {
  readonly search: SaidSearch
  readonly rights: Pick<Rights, 'denyOwn' | 'may'>
  /** The conversation the call names, once its caller may read what is said there. */
  readonly conversationOf: (call: ServiceCall, id: unknown) => Promise<Conversation | Refusal>
  /** The conversations of the person of the call that its caller may read, without the trash. */
  readonly conversationsOf: (call: ServiceCall) => Promise<readonly Conversation[] | Refusal>
  /**
   * Whose words each message of a journal of the owner holds, by its identifier; `null` when it
   * cannot be read.
   */
  readonly writersOf: (
    journal: string,
    owner: string,
  ) => Promise<ReadonlyMap<string, readonly string[]> | null>
}

/** How many messages a search gives at most, and when it is not said. */
const MOST = 50
const USUAL = 20

/** The journals of a conversation that a person reads: the one that goes on and the earlier ones. */
const readIn = (conversation: Conversation) => [
  currentJournal(conversation),
  ...conversation.earlier.map((n) => journalId(conversation.id, n)),
]

const viewOf = (
  { room, journal, item, at, by, sender, text: said }: FoundMessage,
  of: Conversation,
  words: readonly string[],
): FoundMessageView =>
  chosenBy<FoundMessageView>(
    {
      conversation: room,
      title: of.title,
      journal,
      message: item,
      at,
      by,
      sender,
      text: around(said, words),
    },
    nameOfRoom(of),
  )

export function saidServices(options: SaidServicesOptions): readonly Service[] {
  const { search, rights } = options
  return [
    {
      name: 'search_messages',
      kind: 'read',
      right: async (call, input) => {
        if (input.conversation === undefined)
          return rights.denyOwn(call.principal, 'conversation.see')
        const found = await options.conversationOf(call, input.conversation)
        return found instanceof Refusal ? found : null
      },
      description:
        'Find messages by the words in them, whatever their case and accents, the newest first: those the person wrote and those they received. Give the few words the message must hold, not a question. Without a conversation, it looks in those of the person that you may read. When `more` is true, call it again to look in the older ones too.',
      input: object(
        {
          query: text('The words; a message is found when it holds every one of them.'),
          conversation: text('The one conversation to look in, by its identifier.'),
          limit: number(`How many at most, up to ${MOST}; ${USUAL} when left out.`),
        },
        ['query'],
      ),
      async run(call, input) {
        const words = wordsOf(idOf(input.query))
        if (words.length === 0)
          return new Refusal('InvalidRequest', '"query" must hold at least one word.')
        const limit = input.limit ?? USUAL
        if (typeof limit !== 'number' || !Number.isSafeInteger(limit) || limit < 1)
          return new Refusal('InvalidRequest', '"limit" must be a whole number from 1.')
        const named =
          input.conversation === undefined
            ? await options.conversationsOf(call)
            : await options.conversationOf(call, input.conversation)
        if (named instanceof Refusal) return named
        const among = 'id' in named ? [named] : named
        const found = await search.find(
          among.map((it) => ({ id: it.id, journals: readIn(it) })),
          words,
          Math.min(limit, MOST),
        )
        if (!found.ok) return new Refusal('StorageUnavailable')
        const messages: FoundMessageView[] = []
        const allowed = new Map<string, boolean>()
        const writers = new Map<string, ReadonlyMap<string, readonly string[]>>()
        for (const message of found.value.messages) {
          const room = among.find(({ id }) => id === message.room)
          if (room === undefined) continue
          let may = allowed.get(room.id)
          if (may === undefined) {
            const answer = await rights.may(
              call.principal,
              'conversation.see',
              conversationResource(room),
            )
            if (answer === null) return new Refusal('StorageUnavailable')
            may = answer
            allowed.set(room.id, may)
          }
          if (!may) continue
          const view = viewOf(message, room, words)
          if (call.principal.kind !== 'agent') {
            messages.push(view)
            continue
          }
          const { journal, item } = message
          const wrote = writers.get(journal) ?? (await options.writersOf(journal, room.owner))
          if (wrote === null) return new Refusal('StorageUnavailable')
          writers.set(journal, wrote)
          messages.push(writtenBy(view, wrote.get(item) ?? []))
        }
        return { messages, more: found.value.more } satisfies MessagesFoundView
      },
    },
  ]
}
