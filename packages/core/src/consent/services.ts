// The association's texts, as services (ADR 0015, 0056). Accepting a text always needs the person.

import { idOf, NOTHING, object, Refusal, type Service, text } from '../services/port.ts'
import type { ConsentFailure, Consents } from './port.ts'

export type ConsentServicesOptions = {
  /** Absent, Wica shows no text, as a self-hosted instance. */
  readonly consents?: Consents
  readonly now: () => Date
}

const refusal = (failure: ConsentFailure): Refusal => {
  switch (failure._tag) {
    case 'OutdatedVersion':
      return new Refusal('OutdatedVersion', 'The text changed: read it again.')
    case 'StorageUnavailable':
      return new Refusal('StorageUnavailable')
    default:
      return new Refusal('NotOffered')
  }
}

const VERSION = text('The version of the text the person read.')

export function consentServices(options: ConsentServicesOptions): readonly Service[] {
  const { consents, now } = options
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
      kind: 'change',
      personal: true,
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
  ]
}
