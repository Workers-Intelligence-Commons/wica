// The buttons of a person as services (ADR 0100). A button only holds what its person would write:
// its request is sent as any message, so each press is decided as they write in that room.

import type { ButtonView } from '@workers-intelligence-commons/wica-client/api'
import type { Conversation } from '../agents/port.ts'
import {
  idOf,
  NOTHING,
  object,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import type { ButtonStore, OwnButton } from './port.ts'

export type ButtonServicesOptions = {
  readonly store: ButtonStore
  /** The room the call names, once its caller may write there. */
  readonly roomOf: (call: ServiceCall, id: unknown) => Promise<Conversation | Refusal>
  readonly now: () => Date
  readonly newId: () => string
}

/** How many buttons a person has at most, in all their rooms. */
export const MOST_BUTTONS = 60
/** How long a name and a request may be, in characters. */
const NAME_MOST = 40
const TEXT_MOST = 4000

const viewOf = ({ id, room, name, text: sends }: OwnButton): ButtonView => ({
  id,
  conversation: room,
  name,
  text: sends,
})

/** The first words of a request, as the name of its button. */
export function nameFor(request: string): string {
  const line = request.trim().split(/\s+/u).join(' ')
  if (line.length <= NAME_MOST) return line
  const cut = line.slice(0, NAME_MOST - 1)
  return `${cut.replace(/\s\S*$/u, '').trimEnd() || cut}…`
}

/** The name and the request of a button, as they are kept, or why they are not. */
function wordsOf(name: unknown, request: unknown): Refusal | { name: string; text: string } {
  const sends = typeof request === 'string' ? request.replaceAll('\0', '').trim() : ''
  if (sends === '') return new Refusal('InvalidRequest', 'Give the request the button sends.')
  if (sends.length > TEXT_MOST)
    return new Refusal('InvalidRequest', `A request has at most ${TEXT_MOST} characters.`)
  const given = typeof name === 'string' ? name.replaceAll('\0', '').trim() : ''
  if (given.length > NAME_MOST)
    return new Refusal('InvalidRequest', `A name has at most ${NAME_MOST} characters.`)
  return { name: given === '' ? nameFor(sends) : given, text: sends }
}

const NAME = text(
  `Two to four words that say what it does, up to ${NAME_MOST} characters; the first words of the request when left out.`,
)
const REQUEST = text('The message it sends, word for word, as the person would write it.')
const BUTTON = text('The button, by its identifier.')

const gone = () => new Refusal('UnknownButton')

export function buttonServices(options: ButtonServicesOptions): readonly Service[] {
  const { store, now, newId } = options

  /** The buttons the caller sees: an agent sees those of its own room only. */
  async function seen({ person, principal }: ServiceCall) {
    const all = await store.of(person)
    if (!all.ok) return new Refusal('StorageUnavailable')
    return principal.kind === 'agent'
      ? all.value.filter(({ room }) => room === principal.agentId)
      : all.value
  }
  async function named(call: ServiceCall, id: unknown) {
    const all = await seen(call)
    return all instanceof Refusal ? all : (all.find((it) => it.id === id) ?? gone())
  }

  return [
    {
      name: 'list_buttons',
      kind: 'read',
      right: 'settings.manage',
      description:
        'List the buttons of the person: each sends one request they often make, at one press. You see those of your own room.',
      input: NOTHING,
      async run(call) {
        const all = await seen(call)
        return all instanceof Refusal ? all : { buttons: all.map(viewOf) }
      },
    },
    {
      name: 'make_button',
      kind: 'change',
      right: 'settings.manage',
      description:
        'Make a button that sends you one request of the person at one press, in your room and on their Home. Make one when they ask for it. When they have written the same request several times, offer it in one sentence, and make it once they say yes. Before you make it, read the request alone, as if you knew nothing else: when it leans on something said before, such as "do it again", write what it means instead.',
      input: object(
        {
          conversation: text('The room it writes in, by its identifier; yours when left out.'),
          text: REQUEST,
          name: NAME,
        },
        ['text'],
      ),
      async run(call, input) {
        const { principal } = call
        const own = principal.kind === 'agent' ? principal.agentId : undefined
        const room = await options.roomOf(call, input.conversation ?? own)
        if (room instanceof Refusal) return room
        const words = wordsOf(input.name, input.text)
        if (words instanceof Refusal) return words
        const button = { id: newId(), room: room.id, ...words }
        const added = await store.add(call.person, button, now(), MOST_BUTTONS)
        if (!added.ok) return new Refusal('StorageUnavailable')
        return added.value
          ? viewOf(button)
          : new Refusal(
              'TooManyButtons',
              `A person has at most ${MOST_BUTTONS} buttons: remove one first.`,
            )
      },
    },
    {
      name: 'change_button',
      kind: 'change',
      right: 'settings.manage',
      description: 'Change the name of a button of the person, or the request it sends.',
      input: object({ button: BUTTON, name: NAME, text: REQUEST }, ['button']),
      async run(call, input) {
        const found = await named(call, idOf(input.button))
        if (found instanceof Refusal) return found
        const words = wordsOf(input.name ?? found.name, input.text ?? found.text)
        if (words instanceof Refusal) return words
        const changed = await store.change(call.person, found.id, words)
        if (!changed.ok) return new Refusal('StorageUnavailable')
        return changed.value ? viewOf({ ...found, ...words }) : gone()
      },
    },
    {
      name: 'remove_button',
      kind: 'change',
      right: 'settings.manage',
      description: 'Remove a button of the person. What it sent before stays in the conversation.',
      input: object({ button: BUTTON }, ['button']),
      async run(call, input) {
        const found = await named(call, idOf(input.button))
        if (found instanceof Refusal) return found
        const removed = await store.remove(call.person, found.id)
        if (!removed.ok) return new Refusal('StorageUnavailable')
        return removed.value ? null : gone()
      },
    },
  ]
}
