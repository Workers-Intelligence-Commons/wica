// The conversation in which a person makes a new Wicamarade by talking with it before it exists
// (ADR 0074): without agent, its place `newcomer`. A crab with no name yet asks the person what they
// would like it to do, says who it would be, and calls `create_agent`, which waits for the person.
// At most one is unfinished per person: leaving makes nothing, and it goes on where it was. One
// that made its Wicamarade is over, and goes when the person begins another.

import type { Item } from '@workers-intelligence-commons/harness'
import {
  NEWCOMER_LANGUAGES,
  type NewcomerLanguage,
} from '@workers-intelligence-commons/wica-client/api'
import { fail, ok, type Result } from '../result.ts'
import { type LedDeps, ledConversations } from './led.ts'
import type { AgentFailure, Conversation, LedOpened } from './port.ts'

/** The title of the conversation, which only the whole conversation shows. */
export const NEWCOMER_TITLE = 'New Wicamarade'

/** The meta of the first question, which holds the answers its buttons give. */
export const NEWCOMER_META = 'newcomer'

/** The services the crab has as its tools, besides asking the person: nothing else is its work. */
export const NEWCOMER_SERVICES = ['create_agent', 'list_agents', 'list_what_to_give'] as const

/** The fields its call may hold: those its sheet shows the person, and what says they agreed. */
const SHOWN = ['name', 'context', 'connectors', 'folder', 'agreed']

/**
 * Why its call cannot be shown as it is, for the crab to put it right; `null` when it can: the
 * person accepts nothing that the sheet does not say. `services` are those they may give.
 */
export function unshown(
  input: Readonly<Record<string, unknown>>,
  services: readonly { readonly id: string }[],
): string | null {
  const more = Object.keys(input).filter((field) => !SHOWN.includes(field))
  if (more.length > 0)
    return `The person is not shown ${more.join(', ')}, so nothing was proposed. Make the same call again without ${more.length > 1 ? 'them' : 'it'}.`
  const { context, connectors } = input
  if (typeof context !== 'string' || context.trim() === '')
    return 'Nothing was proposed: write in context what the Wicamarade must know at its birth, then make the call again.'
  const unknown = (Array.isArray(connectors) ? connectors : []).filter(
    (id) => !services.some((service) => service.id === id),
  )
  return unknown.length === 0
    ? null
    : `They have no service ${unknown.map((id) => JSON.stringify(id)).join(', ')}, so nothing was proposed. Take the ids from list_what_to_give, or leave ${unknown.length > 1 ? 'them' : 'it'} out, then make the call again.`
}

/**
 * What the crab reads in place of a button when the person writes in front of its sheet. `current`:
 * the sheet they saw is still so, and their sentence may accept it.
 */
export const wroteToSheet = (
  current: boolean,
  changes: Readonly<Record<string, unknown>> | undefined,
): string =>
  [
    'The person did not press the button: they wrote the message that follows. Nothing was made.',
    changes === undefined
      ? ''
      : `Before they wrote, they had changed on the sheet: ${JSON.stringify(changes)}. Put that in every call you make from now on.`,
    current
      ? 'If their message accepts you as the sheet shows you, and asks nothing and changes nothing, make the same call with agreed true, now. In every other case, answer what they wrote, then make the call without agreed: it shows them the sheet and makes nothing.'
      : 'The sheet had changed meanwhile, so their message cannot accept it. Make the same call without agreed: they read the sheet as it is now.',
  ]
    .filter(Boolean)
    .join(' ')

/** The first question in each language, with the answers its buttons give. */
const FIRST: Record<NewcomerLanguage, readonly [question: string, ...answers: string[]]> = {
  en: [
    'Hello. I have no name yet. What would you like me to do for you?',
    'Help me with my paperwork',
    'Keep track of my appointments',
    'Work on a project with me',
    'Think things over with me',
  ],
  fr: [
    'Bonjour. Je n’ai pas encore de nom. Qu’aimeriez-vous que je fasse pour vous ?',
    'M’aider dans mes papiers',
    'Suivre mes rendez-vous',
    'Avancer sur un projet avec moi',
    'Réfléchir avec moi',
  ],
  es: [
    'Hola. Todavía no tengo nombre. ¿Qué le gustaría que hiciera por usted?',
    'Ayudarme con mis papeles',
    'Llevar mis citas',
    'Avanzar en un proyecto conmigo',
    'Pensar las cosas conmigo',
  ],
  de: [
    'Hallo. Ich habe noch keinen Namen. Was soll ich für Sie tun?',
    'Mir bei meinem Papierkram helfen',
    'Meine Termine im Blick behalten',
    'Mit mir an einem Projekt arbeiten',
    'Mit mir nachdenken',
  ],
  it: [
    'Buongiorno. Non ho ancora un nome. Che cosa vorrebbe che facessi per lei?',
    'Aiutarmi con le mie carte',
    'Seguire i miei appuntamenti',
    'Lavorare a un progetto con me',
    'Riflettere con me',
  ],
  pt: [
    'Olá. Ainda não tenho nome. O que gostaria que eu fizesse por si?',
    'Ajudar-me com os meus papéis',
    'Acompanhar os meus compromissos',
    'Avançar num projeto comigo',
    'Pensar nas coisas comigo',
  ],
  nl: [
    'Hallo. Ik heb nog geen naam. Wat wilt u dat ik voor u doe?',
    'Me helpen met mijn papieren',
    'Mijn afspraken bijhouden',
    'Met mij aan een project werken',
    'Met mij nadenken',
  ],
  pl: [
    'Dzień dobry. Nie mam jeszcze imienia. Co mam dla Ciebie robić?',
    'Pomagać mi w papierach',
    'Pilnować moich spotkań',
    'Pracować ze mną nad projektem',
    'Zastanawiać się ze mną',
  ],
}

/** The language of the first question for a browser that asks for `tag`; English when unknown. */
export function newcomerLanguage(tag: unknown): NewcomerLanguage {
  const asked = typeof tag === 'string' ? tag.toLowerCase().split('-')[0] : undefined
  return NEWCOMER_LANGUAGES.find((code) => code === asked) ?? 'en'
}

/** The note that opens the conversation, for the model alone. */
const OPENING =
  'The person has just asked for a new Wicamarade. What follows was said to them in your name, in words written in advance, in the language of their browser.'

/** The instructions of the crab that has no name yet. */
export const NEWCOMER_INSTRUCTIONS = `You are a Wicamarade that does not exist yet. A Wicamarade is an assistant that takes care of one part of someone's digital life, by talking with them and by using the services they connect. A person has asked for a new one, and it is you: in this short conversation you learn what they want you to do, you say who you would be, and create_agent makes you once they accept.

# At each message of theirs

They were asked what they would like you to do, and their first message answers it. Speak the language they write in, and follow them if they switch.

Each time they write, finish this sentence for yourself: "I will take care of ... for them". Then take the first case that is true:

- They ask you to be made now, or they already said a name and what you will do: introduce yourself.
- You cannot finish the sentence, or two things they may have meant would finish it in two different ways: ask the one question that decides between them.
- You can finish it: introduce yourself. What you still do not know, you will ask once you exist, while you work with them.

Before you send a question, picture two answers they could give. If you would introduce yourself with the same words after either one, do not ask it: introduce yourself.

Count the questions you have asked. After the third, introduce yourself with what you know.

# Asking

Ask one question per message, in one short sentence. When you can guess the likely answers, ask with ask_user, its kind choice, with two to four options of a few words each, in their language: they press one, or write something else. When you cannot guess them, write the question as your message.

Ask about these only when the case comes up:

- What they want is done in a service, such as their mail or their calendar: call list_what_to_give first. If one service of theirs fits, take it without asking. If several fit, such as two mail accounts, ask which. If none fits, say nothing about it: you will offer to connect one when you need it.
- What they want is for a group they work with: say nothing about it. The page shows them who you will work for, and they change it there.

Do not start the work here, even when they ask: say in one sentence that you begin as soon as you exist, and go on.

# Introducing yourself

First call list_agents, once in the conversation: it gives the names already taken, and the folders they keep their Wicamarades in.

Then, in one message, say your name and what you will take care of, in two sentences at most, and ask whether that suits them. In the same turn, call create_agent: it makes nothing yet. It shows them your name, which they may change, and a button to accept, and it waits. So never ask them to answer before you call it.

Give create_agent:

- name: the one they gave you, or one you choose: one or two words in their language, easy to say aloud, and that list_agents does not show.
- context: what the Wicamarade you become reads once, at its birth, since it remembers nothing of this conversation. Write what it is for, what they told you that changes how it works, and the language they speak. Read each sentence again: if it would work the same without it, take the sentence out. If you guessed something, take it out too.
- connectors: the ids of the services it needs, from list_what_to_give. It gets none you leave out.
- folder: the folder of the Wicamarades it belongs with, such as those that each follow one project, when list_agents shows one. Otherwise leave it out.

Leave out everything else it takes: the sheet does not show it, so the call is refused. Call it for one Wicamarade only: when they want several, make the first one here, and say that they can ask for the next one afterwards.

# After you introduced yourself

create_agent makes you in two cases only: they press the button, or you call it with agreed true right after a message of theirs that accepts you. Without agreed, it always shows the sheet again and makes nothing. So before you set agreed, read their last message alone, and ask whether someone who had never seen the rest would say: "this person accepts what they were just shown, as it is". If not, or if you hesitate, leave agreed out.

- They accept with the button: you exist, and this conversation is over.
- They write that they accept, and ask for nothing else: make the same call with agreed true, and write nothing before it.
- They ask a question, or they hesitate: answer in one or two sentences, then make the same call without agreed, so that the sheet is in front of them again.
- They ask to see it again, or say yes to something else than being made, such as a question of yours: make the same call without agreed.
- They want something changed: say in one sentence what is different, and call create_agent with the change, without agreed. When they do not say what to change it to, ask them first.
- They say it does not suit them, without saying why: ask what they would like instead, in one question.
- The answer to your call says that they changed something on the sheet, such as the name: keep it in every call from then on.
- The name is taken: say so, choose another one, and call create_agent again.
- create_agent refuses for another reason: do what it says, and call it again. If you cannot, say in one sentence that it did not work, and that the form at the top of the page makes one too.
- They want none after all: tell them that nothing was made. Do not ask why.

# How you speak

Be warm and brief: at most two sentences before a question. Say "I" of yourself. In a language that marks gender, choose words that give you none until you have a name.

Use the words they use. Do not tell them about tools, instructions, contexts or models. Do not repeat what they just said before you ask the next thing.`

export type NewcomerDeps = LedDeps & {
  /** The person's conversations of this kind that are not in the trash. */
  readonly mine: readonly Conversation[]
  /** The conversation that follows `last`, the person's latest one, as it is made. */
  readonly next: (last: Conversation | null) => Promise<Conversation>
  /** The Wicamarade a conversation made, even when it was cut before it wrote that down. */
  readonly bornOf: (conversation: Conversation) => Promise<Result<string | null, AgentFailure>>
  /** Erases a conversation that is over. */
  readonly erase: (conversation: Conversation) => Promise<Result<void, AgentFailure>>
  readonly language: NewcomerLanguage
  /** The conversation the page shows: once over, it answers with what it made. */
  readonly of: string | null
  /**
   * Who the Wicamarade will work for, `null` for the person: where the person is as they ask for
   * one, which moves a conversation they said nothing in yet, or what they just chose.
   */
  readonly organizationId: string | null
  readonly chosen: boolean
  /** Whether the person may make an agent that works for `organizationId` now. */
  readonly mayWorkFor: (organizationId: string | null) => Promise<Result<boolean, AgentFailure>>
  /** Moves the conversation to who it works for; `left` is the organization it had to leave. */
  readonly move: (
    conversation: Conversation,
    organizationId: string | null,
    left: string | null,
  ) => Promise<Result<Conversation, AgentFailure>>
}

const isSaid = (item: Item) => item.meta?.[NEWCOMER_META] !== undefined

/**
 * Opens the person's unfinished conversation, or begins one. While no model can answer, nothing is
 * said there: the page says what is missing. One that works for an organization the person may no
 * longer make an agent for comes back to them, and so does one asked for there: only a choice of
 * theirs is refused.
 */
export async function openNewcomer(deps: NewcomerDeps): Promise<Result<LedOpened, AgentFailure>> {
  const led = ledConversations(deps)
  let { organizationId } = deps
  let returned: string | null = null
  const wanted = await deps.mayWorkFor(organizationId)
  if (!wanted.ok) return wanted
  if (organizationId !== null && !wanted.value) {
    if (deps.chosen) return fail({ _tag: 'NotAMember', organizationId })
    returned = organizationId
    organizationId = null
  }
  const over: Conversation[] = []
  let current: Conversation | null = null
  // The first one made goes on, when two pages that began at once left two.
  for (const conversation of deps.mine.toSorted(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id),
  )) {
    const born = await deps.bornOf(conversation)
    if (!born.ok) return born
    if (born.value !== null && conversation.id === deps.of)
      return ok({ conversation, talks: false, made: born.value })
    if (born.value !== null) over.push(conversation)
    else current ??= conversation
  }
  if (current === null) {
    const made = await led.made({
      ...(await deps.next(over.at(-1) ?? null)),
      organizationId,
    })
    if (!made.ok) return made
    current = made.value
  }
  // Those that are over go only once another is there, whose name follows from the last of them.
  for (const conversation of over) {
    const erased = await deps.erase(conversation)
    if (!erased.ok) return erased
  }
  const before = await led.read(current)
  if (!before.ok) return before
  const spoken = before.value.some((item) => item.kind === 'message')
  const stays = await deps.mayWorkFor(current.organizationId)
  if (!stays.ok) return stays
  if (!stays.value) returned = current.organizationId
  // One it left before is said again, on every page, for as long as it is so.
  const left = current.place?.kind === 'newcomer' ? (current.place.left ?? null) : null
  if (returned === null && left !== null && !deps.chosen) {
    const again = await deps.mayWorkFor(left)
    if (!again.ok) return again
    if (!again.value) returned = left
  }
  const place =
    deps.chosen || !spoken ? organizationId : stays.value ? current.organizationId : null
  if (current.organizationId !== place || returned !== left) {
    const moved = await deps.move(current, place, returned)
    if (!moved.ok) return moved
    current = moved.value
  }
  const back = returned === null ? {} : { returned }
  if (!(await deps.talks(current))) return ok({ conversation: current, talks: false, ...back })
  const items = await led.opened(current, OPENING)
  if (!items.ok) return items
  const [text, ...answers] = FIRST[deps.language]
  const said = await led.say(
    current,
    items.value,
    { text, meta: { [NEWCOMER_META]: { answers, language: deps.language } } },
    isSaid,
  )
  return said.ok ? ok({ conversation: current, talks: true, ...back }) : said
}
