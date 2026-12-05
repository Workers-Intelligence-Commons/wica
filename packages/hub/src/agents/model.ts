// The model of an agent on a hosted provider: model-pi, with the credential the secrets module
// gives at the moment of each call, so the key never reaches the harness or the agent's context.

import type { ModelPort } from '@workers-intelligence-commons/harness'
import { piModel, type PiModelOptions } from '@workers-intelligence-commons/model-pi'
import type { Owner, Secrets } from '../secrets/port.ts'

/** The secret that holds the credential of a provider. */
export const modelSecretName = (provider: string) => `model:${provider}`

export function secretModel(
  options: Omit<PiModelOptions, 'credential'> & {
    readonly secrets: Pick<Secrets, 'credential'>
    /** Whose secrets pay for the calls: the person, or the organization they spend for. */
    readonly owner: Owner
  },
): ModelPort {
  const { secrets, owner, ...pi } = options
  return piModel({ ...pi, credential: secrets.credential(owner, { name: modelSecretName }) })
}
