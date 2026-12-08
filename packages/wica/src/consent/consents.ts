import { fail, ok, type Result } from '../result.ts'
import type {
  Acceptance,
  ConsentFailure,
  ConsentStore,
  ConsentText,
  Consents,
  Instance,
} from './port.ts'

/** The consents of a server, over `store`, as `instance` says whether it is the official one. */
export function createConsents(store: ConsentStore, instance: Instance): Consents {
  const textOf = (consentId: string): ConsentText | undefined =>
    instance.kind === 'official'
      ? [...instance.texts, instance.contribution].find((text) => text.id === consentId)
      : undefined

  const contributing = async (personId: string): Promise<Result<boolean, ConsentFailure>> => {
    if (instance.kind !== 'official') return fail({ _tag: 'NotOfficialInstance' })
    const acceptances = await store.acceptances(personId)
    if (!acceptances.ok) return acceptances
    return ok(accepted(acceptances.value, instance.contribution))
  }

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
    async withdraw(personId, consentId, at) {
      if (textOf(consentId) === undefined) return fail({ _tag: 'UnknownText', consentId })
      return store.withdraw(personId, consentId, at)
    },
    async contributor(personId) {
      if (instance.kind !== 'official') return ok({ shown: false })
      const on = await contributing(personId)
      if (!on.ok) return on
      return ok({ shown: true, on: on.value, text: instance.contribution })
    },
    async markContributed(conversationId, personId, at) {
      const on = await contributing(personId)
      if (!on.ok) return on
      if (!on.value || instance.kind !== 'official') return fail({ _tag: 'NotContributor' })
      return store.contribute({
        conversationId,
        personId,
        version: instance.contribution.version,
        contributedAt: at,
      })
    },
    async contribution(conversationId) {
      if (instance.kind !== 'official') return fail({ _tag: 'NotOfficialInstance' })
      return store.contribution(conversationId)
    },
    async answers(personId) {
      if (instance.kind !== 'official') return ok([])
      return store.acceptances(personId)
    },
    async contributions(personId) {
      if (instance.kind !== 'official') return fail({ _tag: 'NotOfficialInstance' })
      return store.contributionsOf(personId)
    },
  }
}

/** Whether the person's acceptance in force covers the text's current version. */
const accepted = (acceptances: readonly Acceptance[], text: ConsentText) =>
  acceptances.some((a) => a.consentId === text.id && a.version === text.version)
