// The model of an agent on a hosted provider: model-pi, with the credential the secrets module
// gives at the moment of each call, so the key never reaches the harness or the agent's context.
// The hub's model catalog turns the name an agent gives into such a model.

import type { Api, Model, Provider } from '@earendil-works/pi-ai'
import { builtinProviders } from '@earendil-works/pi-ai/providers/all'
import {
  ModelFailed,
  type ModelPort,
  modelFromPromise,
} from '@workers-intelligence-commons/harness'
import { piModel, type PiModelOptions } from '@workers-intelligence-commons/model-pi'
import type { Owner, Secrets } from '../secrets/port.ts'
import type { Agent } from './port.ts'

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

/** A provider's model as pi-ai lists it, with the provider that calls it. */
export type ProviderModel = {
  readonly provider: Pick<Provider, 'streamSimple'>
  readonly model: Model<Api>
}

/** Finds the model `modelId` of `provider`, or `null` when the provider does not list it. */
export type FindModel = (provider: string, modelId: string) => ProviderModel | null

/** pi-ai's built-in providers and the models each lists. */
export function builtinModels(): FindModel {
  const providers = new Map(builtinProviders().map((provider) => [provider.id, provider]))
  return (providerId, modelId) => {
    const provider = providers.get(providerId)
    const model = provider?.getModels().find((found) => found.id === modelId)
    return provider && model ? { provider, model: model as Model<Api> } : null
  }
}

/** Whose secrets an agent's model calls use: its organization's when it spends for one. */
export function payerOf(agent: Pick<Agent, 'owner' | 'organizationId'>): Owner {
  return agent.organizationId === null
    ? { kind: 'person', id: agent.owner }
    : { kind: 'organization', id: agent.organizationId }
}

/** A model that refuses every call with `reason`, which the agent shows. */
export function refusingModel(reason: string): ModelPort {
  return modelFromPromise({
    contextSize: 128_000,
    reasoningLevels: [],
    stream: () => {
      throw new ModelFailed({ message: reason, retryable: false })
    },
  })
}

export type ModelCatalogOptions = {
  /** The model of every agent that names none: the operator's. */
  readonly defaultModel: ModelPort
  /** The models a name `<provider>/<model>` can give. */
  readonly find: FindModel
  /** The secrets that hold the providers' credentials; absent, only the default model runs. */
  readonly secrets?: Pick<Secrets, 'credential'>
}

/**
 * The hub's model catalog: an agent that names no model calls the default one; an agent that
 * names `<provider>/<model>`, such as `anthropic/claude-sonnet-4-5`, calls that provider with the
 * key its payer stored as the secret `model:<provider>`, read at the moment of each call.
 */
export function modelCatalog(options: ModelCatalogOptions): (agent: Agent) => ModelPort {
  return (agent) => {
    if (agent.model === null) return options.defaultModel
    const slash = agent.model.indexOf('/')
    const found =
      slash > 0 ? options.find(agent.model.slice(0, slash), agent.model.slice(slash + 1)) : null
    if (found === null) return refusingModel(`The hub knows no model named ${agent.model}.`)
    if (!options.secrets) {
      return refusingModel(`This hub keeps no secrets, so it cannot call ${agent.model}.`)
    }
    return secretModel({ ...found, secrets: options.secrets, owner: payerOf(agent) })
  }
}
