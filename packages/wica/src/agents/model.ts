// The model of an agent on a hosted provider: model-pi, with the credential the secrets module
// gives at the moment of each call, so the key never reaches the harness or the agent's context.
// Wica's model catalog turns the name an agent gives into such a model.

import type { Api, Model, Provider } from '@earendil-works/pi-ai'
import { builtinProviders } from '@earendil-works/pi-ai/providers/all'
import {
  ModelFailed,
  type ModelPort,
  modelFromPromise,
} from '@workers-intelligence-commons/harness'
import { piModel, type PiModelOptions } from '@workers-intelligence-commons/model-pi'
import { Effect, Stream } from 'effect'
import { type Action, asAgent, type Authorization, type Resource } from '../authz/port.ts'
import { type Owner, type SecretRef, type Secrets, secretResource } from '../secrets/port.ts'
import type { Conversation } from './port.ts'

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
export function payerOf(agent: Pick<Conversation, 'owner' | 'organizationId'>): Owner {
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

/**
 * An agent's model as the authorization sees it. The model of an agent that spends for an
 * organization is that organization's, since it pays; a person's named model is theirs; the
 * default model is the instance's, which everyone may use.
 */
export function modelResource(
  agent: Pick<Conversation, 'owner' | 'organizationId' | 'model'>,
): Resource {
  const id = agent.model ?? 'default'
  if (agent.organizationId !== null) {
    const organizationId = agent.organizationId
    return {
      kind: 'model',
      id,
      placement: {
        owner: { kind: 'organization', organizationId },
        visibility: { level: 'organization', organizationId },
      },
    }
  }
  if (agent.model === null)
    return {
      kind: 'model',
      id,
      placement: { owner: { kind: 'instance' }, visibility: { level: 'instance' } },
    }
  return {
    kind: 'model',
    id,
    placement: {
      owner: { kind: 'person', personId: agent.owner },
      visibility: { level: 'private' },
    },
  }
}

/**
 * The model, asking the authorization before each call whether the agent may still do every one
 * of `checks`. A refusal fails the call with `ModelFailed` coded `forbidden`, before the provider
 * is called and anything is charged, so a person removed from an organization stops spending its
 * keys and quota at the next call of their agents.
 */
export function authorizedModel(
  model: ModelPort,
  authorization: Pick<Authorization, 'may'>,
  agent: Pick<Conversation, 'id' | 'owner'>,
  checks: readonly (readonly [Action, Resource])[],
): ModelPort {
  const principal = asAgent(agent)
  return {
    contextSize: model.contextSize,
    reasoningLevels: model.reasoningLevels,
    stream: (request) =>
      Stream.unwrap(
        Effect.promise(async () => {
          for (const [action, resource] of checks) {
            const decided = await authorization.may(principal, action, resource)
            if (!decided.ok)
              return new ModelFailed({
                message: 'the rights to this model could not be checked',
                retryable: true,
                code: 'rights_unavailable',
              })
            if (!decided.value)
              return new ModelFailed({
                message:
                  action === 'secret.use'
                    ? 'this agent may no longer use the key that pays for its model'
                    : 'this agent may no longer use its model',
                retryable: false,
                code: 'forbidden',
              })
          }
          return null
        }).pipe(
          Effect.map((refused) =>
            refused === null ? model.stream(request) : Stream.fail(refused),
          ),
        ),
      ),
  }
}

export type ModelCatalogOptions = {
  /** The model of every agent that names none: the operator's. */
  readonly defaultModel: ModelPort
  /** The models a name `<provider>/<model>` can give. */
  readonly find: FindModel
  /** The secrets that hold the providers' credentials; absent, only the default model runs. */
  readonly secrets?: Pick<Secrets, 'credential'>
  /**
   * Asked before each call whether the agent may use its model (`model.use`) and the secret that
   * pays for it (`secret.use`).
   */
  readonly authorization: Pick<Authorization, 'may'>
}

/**
 * Wica's model catalog: an agent that names no model calls the default one; an agent that
 * names `<provider>/<model>`, such as `anthropic/claude-sonnet-4-5`, calls that provider with the
 * key its payer stored as the secret `model:<provider>`, read at the moment of each call.
 */
export function modelCatalog(options: ModelCatalogOptions): (agent: Conversation) => ModelPort {
  return (agent) => {
    const gate = (port: ModelPort, secret?: SecretRef) =>
      authorizedModel(port, options.authorization, agent, [
        ['model.use', modelResource(agent)],
        ...(secret ? [['secret.use', secretResource(secret)] as const] : []),
      ])
    if (agent.model === null) return gate(options.defaultModel)
    const slash = agent.model.indexOf('/')
    const found =
      slash > 0 ? options.find(agent.model.slice(0, slash), agent.model.slice(slash + 1)) : null
    if (found === null) return refusingModel(`Wica knows no model named ${agent.model}.`)
    if (!options.secrets) {
      return refusingModel(`This server keeps no secrets, so it cannot call ${agent.model}.`)
    }
    const owner = payerOf(agent)
    return gate(secretModel({ ...found, secrets: options.secrets, owner }), {
      owner,
      name: modelSecretName(agent.model.slice(0, slash)),
    })
  }
}
