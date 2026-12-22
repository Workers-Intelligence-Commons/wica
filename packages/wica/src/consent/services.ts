// The association's texts, contributing and the conversations given to the commons, as services (ADR
// 0015, 0056). Accepting a text always needs the person, and so does giving a conversation, which
// nothing takes back.

import type { Conversation } from '../agents/port.ts'
import type { Action } from '../authz/port.ts'
import {
  flag,
  idOf,
  type Input,
  NOTHING,
  object,
  Refusal,
  type Service,
  type ServiceCall,
  text,
} from '../services/port.ts'
import type { ConsentFailure, Consents, Contribution } from './port.ts'

export type ConsentServicesOptions = {
  /** Absent, Wica shows no text and no setting, as a self-hosted instance. */
  readonly consents?: Consents
  /** The conversation a call names, once its caller may do `action` on it. */
  readonly conversationOf: (
    call: ServiceCall,
    id: unknown,
    action: Action,
  ) => Promise<Conversation | Refusal>
  readonly now: () => Date
}

const contributionView = (mark: Contribution) => ({
  conversationId: mark.conversationId,
  version: mark.version,
  contributedAt: mark.contributedAt.toISOString(),
})

const refusal = (failure: ConsentFailure): Refusal => {
  switch (failure._tag) {
    case 'OutdatedVersion':
      return new Refusal('OutdatedVersion', 'The text changed: read it again.')
    case 'StorageUnavailable':
      return new Refusal('StorageUnavailable')
    case 'NotContributor':
      return new Refusal('Forbidden', 'Turn contributing on first.')
    default:
      return new Refusal('NotOffered')
  }
}

const CONVERSATION = text('The id of the conversation or of the agent.')
const VERSION = text('The version of the text the person read.')

export function consentServices(options: ConsentServicesOptions): readonly Service[] {
  const { consents, conversationOf, now } = options
  const on = (action: Action) => async (call: ServiceCall, input: Input) => {
    const found = await conversationOf(call, input.conversation, action)
    return found instanceof Refusal ? found : null
  }
  const setting = async (person: string) =>
    consents
      ? consents.contributor(person)
      : { ok: true as const, value: { shown: false as const } }

  return [
    {
      name: 'list_texts_to_accept',
      kind: 'read',
      right: 'settings.manage',
      description: "List the association's texts the person has yet to accept, with their words.",
      input: NOTHING,
      async run({ person }) {
        if (!consents) return { texts: [] }
        const pending = await consents.pending(person)
        return pending.ok ? { texts: pending.value } : refusal(pending.failure)
      },
    },
    {
      name: 'accept_text',
      kind: 'always',
      right: 'settings.manage',
      description: "Accept one of the association's texts.",
      input: object({ text: text('Its id, from list_texts_to_accept.'), version: VERSION }, [
        'text',
        'version',
      ]),
      async run({ person }, input) {
        if (idOf(input.version) === '') return new Refusal('InvalidRequest')
        if (!consents) return new Refusal('NotOffered')
        const accepted = await consents.accept(person, idOf(input.text), idOf(input.version), now())
        return accepted.ok ? null : refusal(accepted.failure)
      },
    },
    {
      name: 'read_contributor',
      kind: 'read',
      right: 'settings.manage',
      description:
        'Read whether the person contributes conversations to the commons, with the text they accept for it.',
      input: NOTHING,
      async run({ person }) {
        const found = await setting(person)
        return found.ok ? found.value : refusal(found.failure)
      },
    },
    {
      name: 'set_contributor',
      kind: 'always',
      right: 'settings.manage',
      description:
        'Turn contributing conversations to the commons on, which accepts its text, or off.',
      input: object({ on: flag('Whether the person contributes.'), version: VERSION }, ['on']),
      async run({ person }, input) {
        const version = idOf(input.version)
        if (typeof input.on !== 'boolean' || (input.on && version === ''))
          return new Refusal('InvalidRequest')
        const found = await setting(person)
        if (!found.ok) return refusal(found.failure)
        if (!consents || !found.value.shown) return new Refusal('NotOffered')
        const { id } = found.value.text
        const changed = input.on
          ? await consents.accept(person, id, version, now())
          : await consents.withdraw(person, id, now())
        return changed.ok ? null : refusal(changed.failure)
      },
    },
    {
      name: 'read_contribution',
      kind: 'read',
      right: on('conversation.see'),
      description: 'Read whether a conversation was given to the commons, and when.',
      input: object({ conversation: CONVERSATION }, ['conversation']),
      async run(call, input) {
        const found = await conversationOf(call, input.conversation, 'conversation.see')
        if (found instanceof Refusal) return found
        if (!consents) return new Refusal('NotOffered')
        const mark = await consents.contribution(found.id)
        if (!mark.ok) return refusal(mark.failure)
        return { contribution: mark.value === null ? null : contributionView(mark.value) }
      },
    },
    {
      name: 'contribute_conversation',
      kind: 'always',
      right: on('conversation.manage'),
      description: 'Give a conversation to the commons, for good: nothing takes it back.',
      input: object({ conversation: CONVERSATION }, ['conversation']),
      async run(call, input) {
        const found = await conversationOf(call, input.conversation, 'conversation.manage')
        if (found instanceof Refusal) return found
        if (!consents) return new Refusal('NotOffered')
        const marked = await consents.markContributed(found.id, found.owner, now())
        return marked.ok ? contributionView(marked.value) : refusal(marked.failure)
      },
    },
  ]
}
