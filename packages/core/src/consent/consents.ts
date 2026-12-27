import { fail, ok } from '../result.ts'
import type { Acceptance, ConsentStore, ConsentText, Consents, Instance } from './port.ts'

/** The consents of a server, over `store`, as `instance` says whether it is the official one. */
export function createConsents(store: ConsentStore, instance: Instance): Consents {
  const textOf = (consentId: string): ConsentText | undefined =>
    instance.kind === 'official' ? instance.texts.find((text) => text.id === consentId) : undefined

  return {
    async pending(personId) {
      if (instance.kind !== 'official') return ok([])
      const acceptances = await store.acceptances(personId)
      if (!acceptances.ok) return acceptances
      return ok(instance.texts.filter((text) => !accepted(acceptances.value, text)))
    },
    async accept(personId, consentId, version, at) {
      const text = textOf(consentId)
      if (text === undefined) return fail({ _tag: 'UnknownText', consentId })
      if (text.version !== version) return fail({ _tag: 'OutdatedVersion', current: text })
      return store.accept(personId, consentId, version, at)
    },
    async answers(personId) {
      if (instance.kind !== 'official') return ok([])
      return store.acceptances(personId)
    },
  }
}

/** Whether the person's acceptance in force covers the text's current version. */
const accepted = (acceptances: readonly Acceptance[], text: ConsentText) =>
  acceptances.some((a) => a.consentId === text.id && a.version === text.version)
