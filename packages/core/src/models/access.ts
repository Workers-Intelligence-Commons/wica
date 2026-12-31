// The models module (ADR 0022, 0050): the providers Wica offers through the SDK's multi-provider
// adapter, the model servers people add (ADR 0049), the instance's own model and the Test
// provider; the access a person, an organization and the instance connect to them, as secrets of
// their owner (ADR 0013); and the model each agent calls, paid by its payer's access, otherwise
// the instance's, decided again at each call.

import {
  ModelFailed,
  type ModelPort,
  type ModelRequest,
  modelFromPromise,
} from '@workers-intelligence-commons/harness'
import type {
  CatalogFailure,
  ModelInfo,
  Provider,
} from '@workers-intelligence-commons/multi-provider'
import { SPENDING_STOPS } from '@workers-intelligence-commons/wica-client/api'
import type {
  ModelAccessLevel,
  ModelConnectionView,
  ModelServerView,
  ModelSignInEnd,
  ModelSignInEvent,
  ModelSignInFailure,
  ModelView,
  ProviderAccessView,
} from '@workers-intelligence-commons/wica-client/api'
import { Effect, Stream } from 'effect'
import { type Conversation, isHouse, isNewcomer } from '../agents/port.ts'
import type { Principal } from '../auth/port.ts'
import { readable } from './readable.ts'
import {
  type Action,
  asAgent,
  asPerson,
  type Authorization,
  modelAccessId,
  placed,
  type Resource,
  type WhileAllowed,
} from '../authz/port.ts'
import { type SecretWithheld, secretWithheldReason } from '../machines/port.ts'
import { ownerKey, ownVisibility, sameOwner } from '../orgs/port.ts'
import { challengeOf, randomToken } from '../pkce.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  type Owner,
  type SecretInfo,
  type SecretMaterial,
  type SecretRef,
  type Secrets,
  secretResource,
  type UseFailure,
  withoutEcho,
} from '../secrets/port.ts'
import {
  INSTANCE_PROVIDER,
  type ChosenModel,
  type InstanceModel,
  type KeyCredit,
  type ModelAccess,
  type ModelChoice,
  type ModelAccessFailure,
  type ModelAccessStore,
  type ModelConnection,
  type ModelPrices,
  type ModelServer,
  type StorageUnavailable,
  modelSecretName,
  NOT_LENT,
  type OfferedProvider,
  type ProviderSignIn,
  SUBSCRIPTION_WARNING,
  TERMS_NOTICE,
  TEST_PROVIDER,
  type ReachedAccess,
} from './port.ts'
import { serverAddressProblem, serverBase, serverProvider, sizeServerModels } from './servers.ts'
import { checkCredential, listModels } from './catalog.ts'
import { chosenBy } from '../services/port.ts'
import { calledModel, type Line, type Meter } from '../spending/port.ts'
import { longPromptOf } from './long-prompts.ts'
import { wayOf } from './sign-in.ts'
import { isTestModel, testModel, type TestModelOptions, testModelViews } from './test-provider.ts'
import { type ModelLevels, nearestLevel, reachableModel, TEST_DEFAULT } from './choice.ts'

export type ModelAccessOptions = {
  readonly store: ModelAccessStore
  /** Absent, nobody connects access and only the instance's model and the Test provider run. */
  readonly secrets?: Pick<Secrets, 'write' | 'remove' | 'list' | 'material'>
  /** Asked before each call whether the agent may use the model and the access that pays it. */
  readonly authorization: Pick<Authorization, 'may' | 'isGuest'>
  /** The providers people connect now, the preferred first (ADR 0050). */
  readonly providers: () => readonly OfferedProvider[]
  /** Every provider this Wica knows, for the name of one it no longer offers and the end of its sign-in. */
  readonly known?: () => readonly OfferedProvider[]
  /** The instance's own model now, which its access reaches; `null` when it has none. */
  readonly instanceModel?: () => InstanceModel | null
  /** Counts each call that is paid for (ADR 0088), and makes it. */
  readonly meter: Meter
  /** The bank that pays for the agent's next call (ADR 0089); none of them does when absent. */
  readonly bankOf?: (agent: Conversation) => Promise<Result<PayingBank | null, ModelFailed>>
  /** The bank that would pay for a new conversation of the person; none does when absent. */
  readonly bankForNew?: (personId: string) => Promise<Result<PayingBank | null, ModelFailed>>
  /** Stops a call that runs as soon as `may` says no, for the person it is for (ADR 0082). */
  readonly whileAllowed?: WhileAllowed
  /** The accesses of others that are shared with `payer` to be used (ADR 0082); none when absent. */
  readonly sharedWith?: (
    payer: Owner,
  ) => Promise<Result<readonly ModelConnection[], StorageUnavailable>>
  readonly now: () => Date
  readonly newId: () => string
  readonly testModels?: TestModelOptions
  /** Waits between two looks at the answer of a sign-in. */
  readonly sleep?: (ms: number) => Promise<void>
  /** How long a sign-in may wait for the person; ten minutes by default. */
  readonly signInMs?: number
  /** Sends the requests of the providers and of the servers reached directly; `fetch` when absent. */
  readonly fetch?: typeof fetch
  /**
   * Sends a model server's requests, which carry the secrets of `carried`, through the machine of
   * identifier `machineId`, never one named so, for `principal` (ADR 0047), which the
   * authorization lets use that machine or not, and only while the machine's person may manage those
   * secrets (ADR 0054); absent, no server is reached through a machine.
   */
  readonly machineFetch?: (
    principal: Principal,
    machineId: string,
    carried?: readonly SecretRef[],
  ) => typeof fetch
  /**
   * The identifier of the machine `principal` names by `machine`, its identifier or a name, when
   * the authorization lets `principal` use it (ADR 0040, 0047); `null` when it does not, or when
   * `principal` reaches no such machine; `SecretWithheld` when the machine's person may not manage a
   * secret of `carried` (ADR 0054). Present whenever `machineFetch` is.
   */
  readonly machineOf?: (
    principal: Principal,
    machine: string,
    carried?: readonly SecretRef[],
  ) => Promise<Result<string | null, StorageUnavailable | SecretWithheld>>
  /** How Wica names itself to the providers that ask a coding agent to, as OpenCode Go does. */
  readonly userAgent?: string
}

/** The bank that pays for a call: whose key it is on, and the one provider it pays. */
export type PayingBank = {
  readonly id: string
  readonly name: string
  readonly ownerId: string
  readonly provider: string
  /** Whom it pays for, when it is for one of those who asked (ADR 0089). */
  readonly asker?: string
}

const ANSWER_POLL_MS = 1000
/** How often the page the browser comes back to looks whether its sign-in ended. */
const END_POLL_MS = 250
/** How long a provider's list of models is kept, and how long Wica waits for it. */
const LIST_KEPT_MS = 10 * 60_000
const CREDIT_KEPT_MS = 60_000
const SERVER_LIST_KEPT_MS = 60_000
const LIST_TIMEOUT_MS = 15_000
/** The context size of a provider's model that no description nor list sized yet. */
const UNSIZED_CONTEXT = 128_000
/** The prefix of a model server's identifier, which names its models `<id>/<model>`. */
const SERVER_PREFIX = 'server-'

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Splits `<provider>/<model>`; `null` for a name without both. */
function splitName(name: string): { provider: string; model: string } | null {
  const slash = name.indexOf('/')
  if (slash <= 0 || slash === name.length - 1) return null
  return { provider: name.slice(0, slash), model: name.slice(slash + 1) }
}

/** Whose access an agent's model calls spend first: its organization's, otherwise its person's. */
export function payerOf(agent: Pick<Conversation, 'owner' | 'organizationId'>): Owner {
  return agent.organizationId === null
    ? { kind: 'person', personId: agent.owner }
    : { kind: 'organization', organizationId: agent.organizationId }
}

/**
 * The access `owner` connected to `provider`, as the authorization sees it (ADR 0040): an agent
 * calls a model of the provider only through an access its person may use and gave it.
 */
export const modelResource = (owner: Owner, provider: string): ReturnType<typeof placed> =>
  placed('model', modelAccessId(owner, provider), { owner, visibility: ownVisibility(owner) })

/** The provider of a model's name `<provider>/<model>`. */
const providerOf = (name: string): string => name.slice(0, Math.max(0, name.indexOf('/')))

const INSTANCE: Owner = { kind: 'instance' }

/** How many times a call its provider refuses for now is made again, where its way says nothing. */
const RETRIES = 3

/**
 * Whether the model may think without its reply telling so. These two say when a thought begins,
 * even one whose words they keep; nothing says it of a model nobody described.
 */
const thinksApart = (provider: string, model: ModelInfo | undefined): boolean =>
  model === undefined ||
  (model.reasoningLevels.length > 0 &&
    !(provider === 'openai' && model.api === 'responses') &&
    model.api !== 'anthropic-messages')

/** A model that refuses every call with `reason`, which the agent shows. */
export const refusingModel = (reason: string): ModelPort =>
  failingModel(new ModelFailed({ message: reason, retryable: false }))

function failingModel(failure: ModelFailed): ModelPort {
  return modelFromPromise({
    contextSize: 128_000,
    reasoningLevels: [],
    stream: () => {
      throw failure
    },
  })
}

/** Who can say what a model costs, for whoever is refused because nobody did. */
const PRICED_BY: Readonly<Record<Owner['kind'], string>> = {
  person: 'Whoever it belongs to can give its price on the page of spending.',
  organization: 'Whoever runs the organization can give its price on the page of spending.',
  instance: 'An administrator of this Wica can give its price.',
}

/** A credential that pays a call, with whose it is and the bank it is spent through. */
type Funded = Usage & {
  readonly owner: Owner
  readonly bankId: string | null
  /** Whom the bank pays for, when it is one of those who asked. */
  readonly asker?: string
}

/**
 * The model, asking the authorization before each call whether the agent may still do every one
 * of `checks`. A refusal fails the call with `ModelFailed` coded `forbidden`, before the provider
 * is called and anything is charged.
 */
export function authorizedModel(
  model: ModelPort,
  authorization: Pick<Authorization, 'may'>,
  agent: Conversation,
  checks: readonly (readonly [Action, Resource])[],
): ModelPort {
  return {
    contextSize: model.contextSize,
    reasoningLevels: model.reasoningLevels,
    stream: (request) =>
      Stream.unwrap(
        Effect.promise(() => mayUse(authorization, asAgent(agent), checks)).pipe(
          Effect.map((refused) =>
            refused === null ? model.stream(request) : Stream.fail(refused),
          ),
        ),
      ),
  }
}

/** `null` when the agent may do every one of `checks`, or the failure of its call. */
async function mayUse(
  authorization: Pick<Authorization, 'may'>,
  principal: Principal,
  checks: readonly (readonly [Action, Resource])[],
): Promise<ModelFailed | null> {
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
            ? 'this agent may no longer use the access that pays for its model'
            : 'this agent may no longer use its model',
        retryable: false,
        code: 'forbidden',
      })
  }
  return null
}

/** Why a secret could not pay for a call, worded for the person. */
function useFailureMessage(name: string, failure: UseFailure): ModelFailed {
  switch (failure._tag) {
    case 'RefreshUnavailable':
    case 'RefreshFailed':
      return new ModelFailed({
        message: `The sign-in to ${name} expired: sign in again.`,
        retryable: false,
        code: 'sign_in_expired',
      })
    case 'RefreshNotReached':
    case 'RefreshBusy':
    case 'StorageUnavailable':
    case 'MasterKeyUnavailable':
      return new ModelFailed({
        message: `Wica could not read the access to ${name} for now.`,
        retryable: true,
        code: 'access_unavailable',
      })
    default:
      return new ModelFailed({
        message: `Wica could not use the access to ${name}: connect it again.`,
        retryable: false,
        code: 'access_unreadable',
      })
  }
}

/** A secret's kind as the interface shows it: a key the person typed, or a sign-in's. */
const connectionOf = (info: SecretInfo | undefined): ModelConnectionView =>
  info === undefined
    ? null
    : { kind: info.kind === 'key' ? 'key' : 'sign-in', since: info.updatedAt.toISOString() }

/** The view of the instance's own model, which Wica names `wica/<id>`. */
const instanceView = (model: InstanceModel): ModelView => ({
  id: `${INSTANCE_PROVIDER}/${model.id}`,
  name: model.id,
  provider: { id: INSTANCE_PROVIDER, name: 'Wica', logo: null },
  reasoningLevels: [...model.port.reasoningLevels],
  contextSize: model.port.contextSize,
  access: null,
})

/** How one level reaches an offered provider: its sign-in first, its API key last (ADR 0050). */
function accessView(offered: OfferedProvider, info: SecretInfo | undefined): ProviderAccessView {
  const { provider, signIn } = offered
  return {
    id: provider.id,
    name: provider.name,
    logo: offered.logo,
    apiKey: offered.apiKey
      ? {
          name: `${provider.name} API key`,
          settings: [],
          ...(offered.subscription ? { subscription: true as const } : {}),
        }
      : null,
    signIn: signIn
      ? {
          name: signIn.name,
          subscription: signIn.subscription,
          ...(signIn.way === 'api-key' && !signIn.subscription ? { key: true as const } : {}),
        }
      : null,
    connection: connectionOf(info),
  }
}

/** Whose the names a server gives are: its own, and those of its models. */
const nameOfServer = ({ owner }: ModelServer) => ({
  owner: owner.kind === 'person' ? owner.personId : null,
})

const serverView = (server: ModelServer, key: boolean): ModelServerView =>
  chosenBy(
    {
      id: server.id,
      name: server.name,
      baseUrl: server.baseUrl,
      api: server.api,
      machine: server.machineId,
      key,
      since: server.createdAt.toISOString(),
    },
    nameOfServer(server),
  )

const modelView = (
  provider: Pick<Provider, 'id' | 'name'>,
  logo: string | null,
  model: ModelInfo,
  access: ModelAccessLevel,
): ModelView => ({
  id: `${provider.id}/${model.id}`,
  name: model.name ?? model.id,
  provider: { id: provider.id, name: provider.name, logo },
  reasoningLevels: [...model.reasoningLevels],
  contextSize: model.contextSize ?? UNSIZED_CONTEXT,
  access,
})

/** A provider that needs no connection, as Wica's own model and the Test provider. */
const always = (id: string, name: string): ProviderAccessView => ({
  id,
  name,
  logo: null,
  apiKey: null,
  signIn: null,
  connection: { kind: 'always' },
})

/** What a call sends for a stored credential, or `null` when this deployment cannot use it. */
type Usage = {
  readonly way: string
  /** Whether it is a subscription, whose calls cost nothing more. */
  readonly subscription: boolean
  readonly credential: () => Promise<string | { secret: string; headers?: Record<string, string> }>
  readonly context: Readonly<Record<string, string>>
}

function usageOf(offered: OfferedProvider, material: SecretMaterial): Usage | null {
  const way = wayOf(material)
  const { signIn } = offered
  if (signIn && signIn.way === way)
    return {
      way,
      subscription: signIn.subscription,
      credential: () => signIn.credential(material),
      context: signIn.context?.(material) ?? {},
    }
  if (way === 'api-key' && offered.apiKey && material.kind === 'key')
    return {
      way,
      subscription: offered.subscription === true,
      credential: async () => material.key,
      context: {},
    }
  return null
}

/** The outcome of an Effect of the adapter's catalog, as a plain result. */
const runCatalog = <A>(effect: Effect.Effect<A, CatalogFailure>) =>
  Effect.runPromise(
    Effect.result(effect.pipe(Effect.timeout(LIST_TIMEOUT_MS))).pipe(
      Effect.map((r) =>
        r._tag === 'Success'
          ? ({ ok: true, value: r.success } as const)
          : ({ ok: false, failure: r.failure } as const),
      ),
    ),
  )

/**
 * What a catalog failure says to a person, never in the words of the server: its text may repeat
 * the key it was sent (ADR 0013).
 */
function catalogReason(name: string, failure: CatalogFailure | { _tag: string }): string {
  if (failure._tag === 'TimeoutError') return `${name} did not answer in time.`
  return 'status' in failure && typeof failure.status === 'number'
    ? `${name} answered with the error ${failure.status}.`
    : `${name} could not be reached, or did not answer with its models.`
}
const keyRefused = (name: string, status: number | undefined) =>
  `${name} refused this key${status === undefined ? '' : `, with the error ${status}`}.`

/** Where the key of `server` is kept, under its owner. */
const serverKeyRef = (server: Pick<ModelServer, 'id' | 'owner'>): SecretRef => ({
  owner: server.owner,
  name: modelSecretName(server.id),
})

/** The access of `owner` to a provider, or to its server `serverId`, as others name it. */
const connectedAs = (
  owner: Owner,
  provider: string,
  serverId: string | null = null,
): ModelConnection => ({ id: modelAccessId(owner, provider), owner, provider, serverId })

const nothing = () => {}

/** The payer of what `principal` asks for. */
const payerFor = (principal: Principal, organizationId: string | null | undefined): Owner =>
  organizationId === undefined || organizationId === null
    ? { kind: 'person', personId: principal.personId }
    : { kind: 'organization', organizationId }

/** A model someone may choose, with the owner of the access that pays it. */
type ListedModel = { readonly owner: Owner; readonly view: ModelView }

export function createModelAccess(options: ModelAccessOptions): ModelAccess {
  const { store, secrets, authorization, now } = options
  const sleep = options.sleep ?? defaultSleep
  const signInMs = options.signInMs ?? 10 * 60_000
  const send = withoutEcho(options.fetch ?? fetch)
  const knownNow = (id: string) => options.known?.().find((p) => p.provider.id === id)
  const offeredNow = (id: string) => options.providers().find((p) => p.provider.id === id)
  const instanceNow = () => options.instanceModel?.() ?? null
  const defaultName = () => {
    const instance = instanceNow()
    return instance ? `${INSTANCE_PROVIDER}/${instance.id}` : TEST_DEFAULT
  }
  /** The models each owner's access listed, by `ownerKey|provider`, until `until`. */
  const listed = new Map<string, { until: number; models: readonly ModelInfo[] }>()
  /** The credit left behind each key, by `ownerKey|provider`, until `until`. */
  const credits = new Map<string, { until: number; credit: KeyCredit }>()
  /** Every model a list described, by `provider/model`, for its size and prices. */
  const seen = new Map<string, ModelInfo>()

  const remember = (providerId: string, models: readonly ModelInfo[]) => {
    for (const model of models) seen.set(`${providerId}/${model.id}`, model)
  }
  /** What is known of a model: what a list said last, or what its provider's description says. */
  const described = (providerId: string, modelId: string): ModelInfo | undefined =>
    seen.get(`${providerId}/${modelId}`) ??
    offeredNow(providerId)?.provider.models.find((model) => model.id === modelId)

  /** The providers `owner` connected, by provider id. */
  async function connected(
    owner: Owner,
  ): Promise<Result<Map<string, SecretInfo>, ModelAccessFailure>> {
    if (!secrets) return ok(new Map())
    const found = await secrets.list(owner)
    if (!found.ok) return fail({ _tag: 'SecretsUnavailable', cause: found.failure })
    const byProvider = new Map<string, SecretInfo>()
    for (const info of found.value) {
      if (info.name.startsWith('model:')) byProvider.set(info.name.slice('model:'.length), info)
    }
    return ok(byProvider)
  }

  const sharedWith = async (payer: Owner) => (await options.sharedWith?.(payer)) ?? ok([])

  /** The material of `owner`'s secret for `providerId`, refreshed when its sign-in can. */
  const materialOf = (owner: Owner, providerId: string, signIn: ProviderSignIn | null) =>
    secrets
      ? secrets.material(
          { owner, name: modelSecretName(providerId) },
          ...(signIn?.refresh ? [signIn.refresh] : []),
        )
      : Promise.resolve(fail({ _tag: 'SecretNotFound', ref: { owner, name: '' } } as const))

  /** Whether `principal` may use the machine of identifier `machineId`, by that identifier only. */
  async function mayReachMachine(
    principal: Principal,
    machineId: string,
  ): Promise<Result<boolean, StorageUnavailable>> {
    if (!options.machineOf) return ok(false)
    const found = await options.machineOf(principal, machineId)
    if (!found.ok)
      return found.failure._tag === 'StorageUnavailable' ? fail(found.failure) : ok(false)
    // Another machine `principal` names so, such as one of their own, is not this one.
    return ok(found.value === machineId)
  }

  /**
   * How the requests of a model server travel: directly, or through its machine, which carries
   * the server's key, when it has one, only while its person may manage it (ADR 0054).
   */
  function serverFetch(
    server: ModelServer,
    principal: Principal,
    keyed: boolean,
  ): typeof fetch | null {
    if (server.machineId === null) return send
    return options.machineFetch
      ? withoutEcho(
          options.machineFetch(principal, server.machineId, keyed ? [serverKeyRef(server)] : []),
        )
      : null
  }

  /** The bank that pays for the agent, never for the house crab, whose words its person pays. */
  const bankFor = async (agent: Conversation) =>
    isHouse(agent) ? ok(null) : ((await options.bankOf?.(agent)) ?? ok(null))

  /** The key behind a bank, which pays for the models of its provider only. */
  async function fromBank(
    bank: PayingBank,
    offered: OfferedProvider,
  ): Promise<Result<Funded, ModelFailed>> {
    const { provider } = offered
    if (provider.id !== bank.provider) return fail(otherModel(bank))
    const owner: Owner = { kind: 'person', personId: bank.ownerId }
    const material = await materialOf(owner, provider.id, null)
    if (!material.ok && material.failure._tag !== 'SecretNotFound')
      return fail(useFailureMessage(provider.name, material.failure))
    const usage = material.ok && offered.apiKey ? usageOf(offered, material.value) : null
    // What it was made on may have become a sign-in since: a bank rests on an API key only.
    return usage === null || usage.way !== 'api-key' || usage.subscription
      ? fail(keyGone(bank))
      : ok({
          ...usage,
          owner,
          bankId: bank.id,
          ...(bank.asker === undefined ? {} : { asker: bank.asker }),
        })
  }
  const keyGone = (bank: PayingBank) =>
    new ModelFailed({
      message: `The ${knownNow(bank.provider)?.provider.name ?? bank.provider} key behind the bank ${bank.name} is gone.`,
      retryable: false,
      code: 'bank_key_gone',
    })
  const otherModel = (bank: PayingBank) =>
    new ModelFailed({
      message: `The bank ${bank.name} pays only for models of ${knownNow(bank.provider)?.provider.name ?? bank.provider}. Choose one of them.`,
      retryable: false,
      code: 'bank_other_model',
    })

  /** What `owner` pays for a model: what they said, else what is known of it; `null` for neither. */
  async function pricesFor(
    owner: Owner,
    model: string,
    known: ModelPrices | undefined,
  ): Promise<Result<ModelPrices | null, ModelFailed>> {
    const said = await store.prices(owner, model)
    return said.ok
      ? ok(said.value ?? known ?? null)
      : fail(new ModelFailed({ message: 'Wica could not read its storage.', retryable: true }))
  }

  /**
   * `stream`, which ends as soon as `still` says no: what pays was taken away, or no longer
   * belongs to it. The meter is inside, so what was already spent is counted.
   */
  function whilePaid(
    agent: Conversation,
    stream: ReturnType<ModelPort['stream']>,
    still: () => Promise<boolean | null>,
  ): ReturnType<ModelPort['stream']> {
    const allowed = options.whileAllowed
    if (allowed === undefined) return stream
    return Stream.unwrap(
      Effect.sync(() => {
        const over = new AbortController()
        const lost = Effect.promise(() =>
          allowed(
            agent.owner,
            still,
            undefined,
            () =>
              new Promise<void>((resolve) =>
                over.signal.addEventListener('abort', () => resolve(), { once: true }),
              ),
          ),
        ).pipe(
          Effect.flatMap(({ kind }) =>
            kind === 'lost'
              ? Effect.fail(
                  new ModelFailed({
                    message: SPENDING_STOPS.takenAway,
                    retryable: false,
                    code: 'access_ended',
                  }),
                )
              : Effect.never,
          ),
        )
        return stream.pipe(
          Stream.interruptWhen(lost),
          Stream.ensuring(Effect.sync(() => over.abort())),
        )
      }),
    )
  }

  /**
   * The credential that pays the agent's next call to `providerId`: its payer's, otherwise the
   * instance's, which the house crab's conversation never borrows. A payer whose access the agent
   * may no longer use stops the call rather than fall back on the instance's.
   */
  async function fund(
    agent: Conversation,
    offered: OfferedProvider,
  ): Promise<Result<Funded, ModelFailed>> {
    const bank = await bankFor(agent)
    if (!bank.ok) return bank
    if (bank.value !== null) return fromBank(bank.value, offered)
    return fundAs(asAgent(agent), payerOf(agent), isHouse(agent), offered)
  }

  /** The same for a question not begun yet, which `principal` would have `payer` pay for. */
  async function fundNew(
    principal: Principal,
    organizationId: string | null,
    offered: OfferedProvider,
  ): Promise<Result<Funded, ModelFailed>> {
    if (organizationId === null) {
      const bank = (await options.bankForNew?.(principal.personId)) ?? ok(null)
      if (!bank.ok) return bank
      if (bank.value !== null) return fromBank(bank.value, offered)
    }
    return fundAs(principal, payerFor(principal, organizationId), false, offered)
  }

  /** The first access to a provider among those that would pay, as `principal` may use it. */
  async function fundAs(
    principal: Principal,
    payer: Owner,
    alone: boolean,
    offered: OfferedProvider,
  ): Promise<Result<Funded, ModelFailed>> {
    const { provider } = offered
    if (!secrets) return fail(new ModelFailed({ message: 'no secrets', retryable: false }))
    // What someone shared comes after what the payer connected, and before what everyone has.
    const shared = alone ? ok([]) : await sharedWith(payer)
    if (!shared.ok) return fail(useFailureMessage(provider.name, shared.failure))
    const sharers = shared.value.filter((it) => it.provider === provider.id).map((it) => it.owner)
    for (const owner of alone ? [payer] : [payer, ...sharers, INSTANCE]) {
      const ref: SecretRef = { owner, name: modelSecretName(provider.id) }
      const refused = await mayUse(authorization, principal, [
        ['model.use', modelResource(owner, provider.id)],
        [
          'secret.use',
          {
            ...secretResource(ref),
            sharedAs: { kind: 'model', id: modelAccessId(owner, provider.id) },
          },
        ],
      ])
      if (refused) return fail(refused)
      const material = await materialOf(owner, provider.id, offered.signIn)
      if (!material.ok && material.failure._tag === 'SecretNotFound') continue
      // A sign-in that this deployment cannot refresh is one of a way it no longer offers.
      const unoffered = !material.ok && material.failure._tag === 'RefreshUnavailable'
      if (!material.ok && !unoffered)
        return fail(useFailureMessage(provider.name, material.failure))
      const usage = material.ok ? usageOf(offered, material.value) : null
      if (usage === null)
        return fail(
          new ModelFailed({
            message: `The access to ${provider.name} does not work on this Wica: connect it again.`,
            retryable: false,
            code: 'access_unreadable',
          }),
        )
      return ok({ ...usage, owner, bankId: null })
    }
    return fail(
      new ModelFailed({
        message: `Nobody connected ${provider.name}: connect a key or sign in, or choose another model.`,
        retryable: false,
        code: 'no_access',
      }),
    )
  }

  /** The context of a call: its conversation, Wica's name, and what the credential adds. */
  const contextOf = (usage: Pick<Usage, 'context'>) => (request: ModelRequest) => ({
    conversationId: request.conversationId,
    ...(options.userAgent === undefined ? {} : { userAgent: options.userAgent }),
    ...usage.context,
  })

  /** The port of one call, or the failure the adapter gave instead of making it. */
  function callPort(
    provider: Provider,
    model: ModelInfo,
    usage: Pick<Usage, 'way' | 'credential' | 'context'>,
    fetchFn: typeof fetch,
    offered: OfferedProvider | null,
    line: Line,
    maxOutputTokens?: number,
  ): ModelPort | ModelFailed {
    const port = calledModel(line, {
      provider,
      way: usage.way,
      model,
      credential: usage.credential,
      fetch: fetchFn,
      context: contextOf(usage),
      conditionsMet: offered?.conditionsMet ?? [],
      ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
    })
    if ('_tag' in port)
      return new ModelFailed({
        message: `Wica cannot call ${provider.name}'s model ${model.id}: ${port._tag}.`,
        retryable: false,
      })
    return readable(port, model.api)
  }

  /** A provider's model, paid at each call by the access `fund` finds. */
  function paidModel(agent: Conversation, offered: OfferedProvider, modelId: string): ModelPort {
    const { provider } = offered
    const known = described(provider.id, modelId)
    const info: ModelInfo = known ?? {
      id: modelId,
      api: Object.keys(provider.endpoints)[0] as ModelInfo['api'],
      reasoningLevels: [],
    }
    const model = { ...info, contextSize: info.contextSize ?? UNSIZED_CONTEXT }
    return {
      contextSize: model.contextSize,
      reasoningLevels: model.reasoningLevels,
      stream: (request) =>
        Stream.unwrap(
          Effect.promise(async () => {
            const funded = await fund(agent, offered)
            if (!funded.ok) return Stream.fail(funded.failure)
            const { owner, bankId, subscription, asker, way } = funded.value
            const name = `${provider.id}/${modelId}`
            const prices = subscription ? ok(null) : await pricesFor(owner, name, info.prices)
            if (!prices.ok) return Stream.fail(prices.failure)
            const longPrompt = longPromptOf(name)
            const call = options.meter(
              {
                agent:
                  asker === undefined ? agent : { ...agent, askedBy: [asker], begunBy: [asker] },
                payer: owner,
                bankId,
                provider: provider.id,
                model: name,
                prices: prices.value,
                subscription,
                contextSize: model.contextSize,
                ...(info.maxOutput === undefined ? {} : { maxOutput: info.maxOutput }),
                ...(longPrompt === undefined ? {} : { longPrompt }),
                thinksApart: thinksApart(provider.id, known),
                retries: provider.ways.find(({ id }) => id === way)?.retries ?? RETRIES,
                pricedBy: PRICED_BY[owner.kind],
              },
              (line, longest) => {
                const port = callPort(provider, model, funded.value, send, offered, line, longest)
                return port instanceof ModelFailed ? failingModel(port) : port
              },
            )
            return whilePaid(agent, call(request), async () => {
              const still = await fund(agent, offered)
              if (!still.ok) return still.failure.retryable ? null : false
              return sameOwner(still.value.owner, owner) && still.value.bankId === bankId
            })
          }),
        ),
    }
  }

  /** The key of a server, when it has one; `null` when it asks for none. */
  async function serverKey(server: ModelServer): Promise<Result<string | null, ModelFailed>> {
    if (!secrets) return ok(null)
    const found = await secrets.material(serverKeyRef(server))
    if (!found.ok)
      return found.failure._tag === 'SecretNotFound'
        ? ok(null)
        : fail(useFailureMessage(server.name, found.failure))
    return found.value.kind === 'key' ? ok(found.value.key) : ok(null)
  }

  /** A model of a server its payer or the instance added, through its machine if it has one. */
  function serverModel(agent: Conversation, serverId: string, modelId: string): ModelPort {
    const known = described(serverId, modelId)
    const contextSize = known?.contextSize ?? UNSIZED_CONTEXT
    const name = `${serverId}/${modelId}`
    const run = async (): Promise<
      Result<{ readonly owner: Owner; readonly stream: ModelPort['stream'] }, ModelFailed>
    > => {
      const bank = await bankFor(agent)
      if (!bank.ok) return bank
      if (bank.value !== null) return fail(otherModel(bank.value))
      const found = await store.server(serverId)
      if (!found.ok)
        return fail(
          new ModelFailed({ message: 'Wica could not read its storage.', retryable: true }),
        )
      const server = found.value
      const payer = payerOf(agent)
      const lent = server?.owner.kind === 'instance' && !isHouse(agent)
      if (server === null || (!sameOwner(server.owner, payer) && !lent))
        return fail(
          new ModelFailed({
            message: `Wica knows no model named ${serverId}/${modelId}.`,
            retryable: false,
          }),
        )
      const owner = server.owner
      const refused = await mayUse(authorization, asAgent(agent), [
        ['model.use', modelResource(owner, server.id)],
      ])
      if (refused) return fail(refused)
      const key = await serverKey(server)
      if (!key.ok) return key
      const secret = key.value
      const fetchFn = serverFetch(server, asAgent(agent), secret !== null)
      if (fetchFn === null)
        return fail(new ModelFailed({ message: 'This Wica reaches no machine.', retryable: false }))
      const prices = await pricesFor(owner, name, known?.prices)
      if (!prices.ok) return prices
      const stream = options.meter(
        {
          agent,
          payer: owner,
          bankId: null,
          provider: server.id,
          model: name,
          prices: prices.value,
          subscription: false,
          contextSize,
          thinksApart: thinksApart(server.id, known),
          retries: RETRIES,
          pricedBy: PRICED_BY[owner.kind],
        },
        (line, longest) => {
          const port = callPort(
            serverProvider(server, secret !== null),
            {
              id: modelId,
              api: server.api,
              contextSize,
              reasoningLevels: known?.reasoningLevels ?? [],
            },
            {
              way: 'default',
              credential: async () => secret ?? '',
              context: {},
            },
            fetchFn,
            null,
            line,
            longest,
          )
          return port instanceof ModelFailed ? failingModel(port) : port
        },
      )
      return ok({ owner, stream })
    }
    return {
      contextSize,
      reasoningLevels: known?.reasoningLevels ?? [],
      stream: (request) =>
        Stream.unwrap(
          Effect.promise(run).pipe(
            Effect.map((made) =>
              made.ok
                ? whilePaid(agent, made.value.stream(request), async () => {
                    const still = await run()
                    if (!still.ok) return still.failure.retryable ? null : false
                    return sameOwner(still.value.owner, made.value.owner)
                  })
                : Stream.fail(made.failure),
            ),
          ),
        ),
    }
  }

  /**
   * A model of the Test provider, which costs nothing. It never answers in the place of a bank that
   * is gone, or that has lost its key: nobody would learn why the answers changed.
   */
  const testedModel = (agent: Conversation, model: ModelPort): ModelPort => ({
    contextSize: model.contextSize,
    reasoningLevels: model.reasoningLevels,
    stream: (request) =>
      Stream.unwrap(
        Effect.promise(async () => {
          const bank = await bankFor(agent)
          if (!bank.ok) return Stream.fail(bank.failure)
          return bank.value !== null && (await bankModels(bank.value)).length === 0
            ? Stream.fail(keyGone(bank.value))
            : model.stream(request)
        }),
      ),
  })

  /** The instance's own model, which the instance pays, never where a bank does. */
  function instanceModel(agent: Conversation, instance: InstanceModel, name: string): ModelPort {
    const { contextSize, reasoningLevels } = instance.port
    const metered = options.meter(
      {
        agent,
        payer: INSTANCE,
        bankId: null,
        provider: INSTANCE_PROVIDER,
        model: name,
        prices: instance.prices ?? null,
        subscription: false,
        contextSize,
        thinksApart: reasoningLevels.length > 0,
        retries: RETRIES,
        pricedBy: PRICED_BY.instance,
      },
      (line, longest) => instance.calling?.(line, longest) ?? instance.port,
    )
    return {
      contextSize,
      reasoningLevels,
      stream: (request) =>
        Stream.unwrap(
          Effect.promise(() => bankFor(agent)).pipe(
            Effect.map((bank) =>
              !bank.ok
                ? Stream.fail(bank.failure)
                : bank.value === null
                  ? metered(request)
                  : Stream.fail(otherModel(bank.value)),
            ),
          ),
        ),
    }
  }

  /** The models `owner`'s access reaches at `offered`, as its list gives them, kept a while. */
  async function providerModels(
    owner: Owner,
    offered: OfferedProvider,
  ): Promise<readonly ModelInfo[]> {
    const { provider } = offered
    const key = `${ownerKey(owner)}|${provider.id}`
    const kept = listed.get(key)
    if (kept && kept.until > now().getTime()) return kept.models
    const material = await materialOf(owner, provider.id, offered.signIn)
    const usage = material.ok ? usageOf(offered, material.value) : null
    let models = provider.models
    if (usage !== null && provider.modelList) {
      const got = await runCatalog(
        listModels({
          provider,
          way: usage.way,
          credential: usage.credential,
          fetch: send,
          conditionsMet: offered.conditionsMet,
        }),
      )
      // A model no list or description sized cannot be called: the harness needs its size.
      if (got.ok) models = got.value.filter((m) => m.contextSize !== undefined)
      if (models.length === 0) models = provider.models
    }
    remember(provider.id, models)
    listed.set(key, { until: now().getTime() + LIST_KEPT_MS, models })
    return models
  }

  /** The models a server lists, through its machine for `principal`; none when it does not answer. */
  async function serverModels(
    server: ModelServer,
    principal: Principal,
  ): Promise<
    Result<readonly ModelInfo[], { readonly _tag: 'Unreachable'; readonly reason: string }>
  > {
    // The list is kept per server, so whoever may not reach the server's machine is turned away
    // before it is read.
    if (server.machineId !== null) {
      const reached = await mayReachMachine(principal, server.machineId)
      if (!reached.ok)
        return fail({ _tag: 'Unreachable', reason: 'Wica could not read its storage.' })
      if (!reached.value)
        return fail({
          _tag: 'Unreachable',
          reason: 'This server is behind a machine you may not use.',
        })
    }
    const key = `server|${server.id}`
    const kept = listed.get(key)
    if (kept && kept.until > now().getTime()) return ok(kept.models)
    const secret = await serverKey(server)
    if (!secret.ok) return fail({ _tag: 'Unreachable', reason: secret.failure.message })
    const keyValue = secret.value
    const fetchFn = serverFetch(server, principal, keyValue !== null)
    if (fetchFn === null)
      return fail({ _tag: 'Unreachable', reason: 'This Wica reaches no machine.' })
    const got = await runCatalog(
      listModels({
        provider: serverProvider(server, keyValue !== null),
        way: 'default',
        credential: async () => keyValue ?? '',
        fetch: fetchFn,
      }),
    )
    if (!got.ok)
      return fail({ _tag: 'Unreachable', reason: catalogReason(server.name, got.failure) })
    const models = await sizeServerModels(fetchFn, server.baseUrl, keyValue, got.value)
    remember(server.id, models)
    listed.set(key, { until: now().getTime() + SERVER_LIST_KEPT_MS, models })
    return ok(models)
  }

  async function modelList(
    payer: Owner | null,
    principal: Principal,
  ): Promise<Result<readonly ListedModel[], ModelAccessFailure>> {
    const own = payer ? await connected(payer) : ok(new Map<string, SecretInfo>())
    if (!own.ok) return own
    const shared = payer ? await connected(INSTANCE) : ok(new Map<string, SecretInfo>())
    if (!shared.ok) return shared
    const others = payer ? await sharedWith(payer) : ok([])
    if (!others.ok) return others
    const level: ModelAccessLevel = payer?.kind ?? 'person'
    const paid: ListedModel[] = []
    for (const offered of options.providers()) {
      const id = offered.provider.id
      const sharer = others.value.find((it) => it.provider === id)?.owner
      const [owner, access]: [Owner, ModelAccessLevel] | [null, null] =
        payer && own.value.has(id)
          ? [payer, level]
          : sharer !== undefined
            ? [sharer, 'shared']
            : shared.value.has(id)
              ? [INSTANCE, 'instance']
              : [null, null]
      if (owner === null) continue
      for (const model of await providerModels(owner, offered))
        paid.push({ owner, view: modelView(offered.provider, offered.logo, model, access) })
    }
    const reached: [ModelServer, ModelAccessLevel][] = []
    for (const owner of payer === null
      ? []
      : payer.kind === 'instance'
        ? [payer]
        : [payer, INSTANCE]) {
      const servers = await store.servers(owner)
      if (!servers.ok) return servers
      for (const server of servers.value)
        reached.push([server, owner === payer ? level : 'instance'])
    }
    for (const { serverId } of others.value) {
      const server = serverId === null ? ok(null) : await store.server(serverId)
      if (!server.ok) return server
      if (server.value !== null) reached.push([server.value, 'shared'])
    }
    for (const [server, access] of reached) {
      const models = await serverModels(server, principal)
      // A server that does not answer now, or a machine offline, offers no model for now.
      if (!models.ok) continue
      for (const model of models.value) {
        const view = modelView({ id: server.id, name: server.name }, null, model, access)
        paid.push({
          owner: server.owner,
          view: chosenBy(
            {
              ...view,
              provider: chosenBy(view.provider, nameOfServer(server)),
            },
            nameOfServer(server),
          ),
        })
      }
    }
    const ofWica = (view: ModelView): ListedModel => ({ owner: INSTANCE, view })
    const instance = instanceNow()
    return ok([
      ...(instance ? [ofWica(instanceView(instance))] : []),
      ...paid,
      ...testModelViews().map(ofWica),
    ])
  }

  /** Writes a sign-in's credential, if the person may still manage the owner's access. */
  async function keep(
    owner: Owner,
    providerId: string,
    material: SecretMaterial,
  ): Promise<Result<SecretInfo, ModelAccessFailure>> {
    if (!secrets) return fail({ _tag: 'NoSecrets' })
    const written = await secrets.write({ owner, name: modelSecretName(providerId) }, material)
    if (!written.ok) return fail({ _tag: 'SecretsUnavailable', cause: written.failure })
    listed.delete(`${ownerKey(owner)}|${providerId}`)
    const known = await store.connect(connectedAs(owner, providerId))
    return known.ok ? ok(written.value) : known
  }

  /** The models of `payer`'s access and the instance's that `principal` may use. */
  async function usableModels(
    payer: Owner | null,
    principal: Principal,
  ): Promise<Result<readonly ModelView[], ModelAccessFailure>> {
    const found = await modelList(payer, principal)
    if (!found.ok) return found
    // The caller sees only the models it may use, as its agents would be let call them. The
    // authorization decides by access, so one answer serves every model of that access.
    const decisions = new Map<string, boolean>()
    const usable: ModelView[] = []
    for (const { owner, view: model } of found.value) {
      const key = `${ownerKey(owner)}|${providerOf(model.id)}`
      let allowed = decisions.get(key)
      if (allowed === undefined) {
        const decided = await authorization.may(
          principal,
          'model.use',
          modelResource(owner, providerOf(model.id)),
        )
        if (!decided.ok) return fail({ _tag: 'StorageUnavailable', cause: decided.failure })
        allowed = decided.value
        decisions.set(key, allowed)
      }
      if (allowed) usable.push(model)
    }
    // A provider's preferred model comes first, so it is the one taken when nobody chose.
    const preferred = new Set(options.providers().flatMap((p) => p.preferredModel ?? []))
    return ok(usable.toSorted((a, b) => Number(preferred.has(b.id)) - Number(preferred.has(a.id))))
  }

  /**
   * The model used when the person names none (ADR 0065): `own`, the Wicamarade's, then the
   * payer's level, the instance's, a model the payer's access reaches, and the Test provider.
   * `usable` lists the models reached, and is read only when no level set one.
   */
  async function choose(
    own: ModelChoice | null,
    payer: Owner | null,
    usable: () => Promise<Result<readonly ModelView[], ModelAccessFailure>>,
  ): Promise<Result<ChosenModel, ModelAccessFailure>> {
    let payerLevel: ModelLevels['payer'] = null
    let instanceLevel: ModelLevels['instance'] = null
    if (own === null) {
      if (payer !== null && payer.kind !== 'instance') {
        const set = await store.defaultModel(payer)
        if (!set.ok) return set
        payerLevel = { kind: payer.kind, choice: set.value }
      }
      const set = await store.defaultModel(INSTANCE)
      if (!set.ok) return set
      instanceLevel = set.value
    }
    const nearest = nearestLevel({
      wicamarade: own,
      payer: payerLevel,
      instance: instanceLevel,
    })
    if (nearest !== null) return ok(nearest)
    const models = await usable()
    if (!models.ok) return models
    return ok(
      reachableModel(models.value, payer === null || payer.kind === 'instance' ? null : payer.kind),
    )
  }

  /**
   * The model of a conversation that takes only what its payer pays for, the house crab's: the one
   * it names, else the payer's level, when the payer's own access reaches it, else the first model
   * that access reaches.
   */
  async function chooseOwn(
    agent: Pick<Conversation, 'id' | 'owner' | 'organizationId' | 'model' | 'reasoning' | 'place'>,
  ): Promise<Result<ChosenModel, ModelAccessFailure>> {
    const payer = payerOf(agent)
    const found = await usableModels(payer, asAgent(agent as Conversation))
    if (!found.ok) return found
    const own = found.value.filter((model) => model.access === payer.kind)
    const named = agent.model === null ? null : { model: agent.model, reasoning: agent.reasoning }
    const set = named === null ? await store.defaultModel(payer) : ok(named)
    if (!set.ok) return set
    const choice = set.value
    if (choice !== null && own.some((model) => model.id === choice.model))
      return ok({ ...choice, level: named === null ? payer.kind : 'wicamarade' })
    const first = own[0]
    return first === undefined
      ? fail({ _tag: 'NoModelOfTheirOwn' })
      : ok({ model: first.id, reasoning: null, level: 'reachable' })
  }

  /**
   * The models a bank pays for, for whoever spends from it: those the key behind it reaches. None is
   * there once the key is gone, and the call then says so.
   */
  async function bankModels(bank: PayingBank): Promise<readonly ModelView[]> {
    const offered = offeredNow(bank.provider)
    if (offered === undefined) return []
    const views = (await providerModels({ kind: 'person', personId: bank.ownerId }, offered)).map(
      (model) => modelView(offered.provider, offered.logo, model, 'shared'),
    )
    const first = offered.preferredModel
    return views.toSorted((a, b) => Number(b.id === first) - Number(a.id === first))
  }

  /** The model of a conversation a bank pays for: the one named when the bank pays for it. */
  async function chooseInBank(
    bank: PayingBank,
    named: ModelChoice | null,
    payer: Owner | null,
  ): Promise<Result<ChosenModel, ModelAccessFailure>> {
    const models = await bankModels(bank)
    const pays = (choice: ModelChoice | null) =>
      choice !== null && models.some(({ id }) => id === choice.model)
    if (named !== null && pays(named)) return ok({ ...named, level: 'wicamarade' })
    const set = payer === null ? ok(null) : await store.defaultModel(payer)
    if (!set.ok) return set
    if (set.value !== null && pays(set.value)) return ok({ ...set.value, level: 'person' })
    const [first] = models
    return ok(
      first === undefined
        ? { ...(named ?? { model: TEST_DEFAULT, reasoning: null }), level: 'reachable' }
        : { model: first.id, reasoning: null, level: 'reachable' },
    )
  }

  /** The payer, or `null` for a guest, who has no access of their own. */
  const ownPayer = async (personId: string, payer: Owner) => {
    const guest = await authorization.isGuest(personId)
    return guest.ok
      ? ok(guest.value ? null : payer)
      : fail({ _tag: 'StorageUnavailable', cause: guest.failure } as const)
  }

  return {
    async models({ principal, organizationId, everyone, agent }) {
      const bank =
        agent !== undefined
          ? await bankFor(agent)
          : everyone || organizationId !== undefined
            ? ok(null)
            : ((await options.bankForNew?.(principal.personId)) ?? ok(null))
      // A bank that is gone pays for no model, and what the conversation asks says so.
      if (!bank.ok)
        return bank.failure.retryable
          ? fail({ _tag: 'StorageUnavailable', cause: bank.failure })
          : ok({
              default: TEST_DEFAULT,
              defaultReasoning: null,
              defaultLevel: 'reachable',
              models: [],
            })
      if (bank.value !== null) {
        const chosen = await chooseInBank(bank.value, null, {
          kind: 'person',
          personId: principal.personId,
        })
        if (!chosen.ok) return chosen
        return ok({
          default: chosen.value.model,
          defaultReasoning: chosen.value.reasoning,
          defaultLevel: chosen.value.level,
          models: await bankModels(bank.value),
          bank: chosenBy(
            { id: bank.value.id, name: bank.value.name },
            { owner: bank.value.ownerId },
          ),
        })
      }
      const paying = everyone
        ? ok(INSTANCE)
        : await ownPayer(principal.personId, payerFor(principal, organizationId))
      if (!paying.ok) return paying
      const payer = paying.value
      const usable = await usableModels(payer, principal)
      if (!usable.ok) return usable
      const chosen = await choose(null, payer, async () => usable)
      if (!chosen.ok) return chosen
      return ok({
        default: chosen.value.model,
        defaultReasoning: chosen.value.reasoning,
        defaultLevel: chosen.value.level,
        models: usable.value,
      })
    },

    async reached({ principal, organizationId }) {
      const paying = await ownPayer(principal.personId, payerFor(principal, organizationId))
      if (!paying.ok) return paying
      const found = await modelList(paying.value, principal)
      if (!found.ok) return found
      const accesses = new Map<string, ReachedAccess>()
      for (const { owner, view } of found.value) {
        const { id, name } = view.provider
        accesses.set(modelAccessId(owner, id), { owner, provider: { id, name } })
      }
      return ok([...accesses.values()])
    },

    async chosen(agent) {
      if (isHouse(agent)) return chooseOwn(agent)
      const paying = await ownPayer(agent.owner, payerOf(agent))
      if (!paying.ok) return paying
      const payer = paying.value
      const own = agent.model === null ? null : { model: agent.model, reasoning: agent.reasoning }
      const bank = await bankFor(agent as Conversation)
      if (!bank.ok)
        return bank.failure.retryable
          ? fail({ _tag: 'StorageUnavailable', cause: bank.failure })
          : ok({ ...(own ?? { model: TEST_DEFAULT, reasoning: null }), level: 'reachable' })
      if (bank.value !== null) return chooseInBank(bank.value, own, payer)
      const found = await choose(own, payer, () =>
        usableModels(payer, asAgent(agent as Conversation)),
      )
      // Words written in advance cannot learn what a person wants (ADR 0074).
      return isNewcomer(agent) && found.ok && providerOf(found.value.model) === TEST_PROVIDER
        ? fail({ _tag: 'NoRealModel' })
        : found
    },

    async keyOf(of, providerId) {
      const none = fail(
        new ModelFailed({ message: 'nobody connected it', retryable: false, code: 'no_access' }),
      )
      const offered = offeredNow(providerId)
      if (offered === undefined || offered === null) return none
      const funded =
        'agent' in of
          ? await fund(of.agent, offered)
          : await fundNew(asPerson(of.personId), of.organizationId, offered)
      if (!funded.ok) return funded
      const { way, subscription, credential, owner, bankId, asker } = funded.value
      if (way !== 'api-key' || subscription) return none
      const secret = await credential()
      return ok({
        owner,
        bankId,
        ...(asker === undefined ? {} : { asker }),
        key: typeof secret === 'string' ? secret : secret.secret,
      })
    },

    async creditOf(owner, provider) {
      const none: KeyCredit = { left: null, of: null }
      const offered = offeredNow(provider)
      if (offered?.credit === undefined) return ok(none)
      const key = `${ownerKey(owner)}|${provider}`
      const kept = credits.get(key)
      if (kept && kept.until > now().getTime()) return ok(kept.credit)
      const material = await materialOf(owner, provider, null)
      const usage = material.ok ? usageOf(offered, material.value) : null
      if (usage === null || usage.way !== 'api-key' || usage.subscription) return ok(none)
      const secret = await usage.credential()
      const credit = await offered.credit(typeof secret === 'string' ? secret : secret.secret, send)
      credits.set(key, { until: now().getTime() + CREDIT_KEPT_MS, credit })
      return ok(credit)
    },

    setPrices: (owner, model, prices) => store.setPrices(owner, model, prices),

    defaultModel: (owner) => store.defaultModel(owner),

    setDefaultModel: (owner, choice) => store.setDefaultModel(owner, choice),

    async reaches(agent, model) {
      const paying = await ownPayer(agent.owner, payerOf(agent))
      if (!paying.ok) return paying
      const payer = paying.value
      const bank = await bankFor(agent as Conversation)
      if (!bank.ok) return fail({ _tag: 'StorageUnavailable', cause: bank.failure })
      if (bank.value !== null)
        return ok((await bankModels(bank.value)).some(({ id }) => id === model))
      const found = await modelList(payer, asAgent(agent as Conversation))
      if (!found.ok) return found
      // The house crab's conversation takes no model its payer does not pay for.
      const own = ({ view: m }: ListedModel) => !isHouse(agent) || m.access === payer?.kind
      return ok(found.value.some((m) => m.view.id === model && own(m)))
    },

    async access(owner) {
      const found = await connected(owner)
      if (!found.ok) return found
      const servers = await store.servers(owner)
      if (!servers.ok) return servers
      const inUse = new Set([
        ...options.providers().map((p) => p.provider.id),
        ...servers.value.map((s) => s.id),
      ])
      return ok({
        notice: TERMS_NOTICE,
        withdrawn: [...found.value]
          .filter(([id]) => !inUse.has(id))
          .map(([id, { createdAt }]) => {
            const known = knownNow(id)
            return {
              id,
              name: known?.provider.name ?? id,
              logo: known?.logo ?? null,
              since: createdAt.toISOString(),
            }
          }),
        providers: [
          ...(instanceNow() ? [always(INSTANCE_PROVIDER, 'Wica')] : []),
          ...options.providers().map((p) => accessView(p, found.value.get(p.provider.id))),
          always(TEST_PROVIDER, 'Test'),
        ],
        servers: servers.value.map((s) => serverView(s, found.value.has(s.id))),
      })
    },

    async connectKey(owner, providerId, key, env) {
      const offered = offeredNow(providerId)
      if (!offered?.apiKey) return fail({ _tag: 'UnknownProvider', provider: providerId })
      // No provider Wica offers takes a value besides its key.
      const [setting] = Object.keys(env ?? {})
      if (setting !== undefined)
        return fail({ _tag: 'RefusedSetting', provider: providerId, name: setting })
      if (!secrets) return fail({ _tag: 'NoSecrets' })
      // One call to the provider first, so a wrong key is refused while the person is there.
      const checked = await runCatalog(
        checkCredential({
          provider: offered.provider,
          way: 'api-key',
          credential: async () => key,
          fetch: send,
          conditionsMet: offered.conditionsMet,
        }),
      )
      // A provider that only rate-limits the call knew the key; a list that only the key could
      // make malformed refuses it, as Google answers 400 for a key it does not know.
      const failure = checked.ok ? null : checked.failure
      const status = failure !== null && 'status' in failure ? failure.status : undefined
      if (failure !== null && status !== 429) {
        if (failure._tag === 'CredentialRefused' || status === 400)
          return fail({
            _tag: 'KeyRefused',
            provider: providerId,
            reason: keyRefused(offered.provider.name, status),
          })
        if (failure._tag === 'WayRefused' || failure._tag === 'NotOffered')
          return fail({ _tag: 'UnknownProvider', provider: providerId })
        return fail({
          _tag: 'ProviderUnreachable',
          provider: providerId,
          reason: catalogReason(offered.provider.name, failure),
        })
      }
      const written = await keep(owner, providerId, { kind: 'key', key })
      if (!written.ok) return written
      return ok({ provider: accessView(offered, written.value), notice: TERMS_NOTICE })
    },

    async disconnect(owner, providerId) {
      if (!secrets) return fail({ _tag: 'NoSecrets' })
      // Whoever gave a key takes it back, whether Wica still offers its provider or not.
      const offered = offeredNow(providerId) ?? knownNow(providerId)
      if (!offered) {
        const [kept, servers] = [await connected(owner), await store.servers(owner)]
        if (!kept.ok) return kept
        if (!servers.ok) return servers
        if (!kept.value.has(providerId) || servers.value.some((s) => s.id === providerId))
          return fail({ _tag: 'UnknownProvider', provider: providerId })
      }
      // A sign-in ends at the provider too, as far as it can; the secret goes whatever happens.
      const signIn = offered?.signIn
      if (signIn?.revoke) {
        const material = await secrets.material({ owner, name: modelSecretName(providerId) })
        if (material.ok && wayOf(material.value) === signIn.way)
          await signIn.revoke(material.value).catch(nothing)
      }
      // The secret goes first: what runs on it is told once the connection is gone, and asks then.
      const removed = await secrets.remove({ owner, name: modelSecretName(providerId) })
      listed.delete(`${ownerKey(owner)}|${providerId}`)
      credits.delete(`${ownerKey(owner)}|${providerId}`)
      if (!removed.ok) return fail({ _tag: 'SecretsUnavailable', cause: removed.failure })
      return store.disconnect(owner, providerId)
    },

    async signIn(owner, providerId, personId, signal, mayManage, redirectUrl) {
      const found = offeredNow(providerId)
      if (!found?.signIn) return fail({ _tag: 'UnknownProvider', provider: providerId })
      const offered: OfferedProvider = found
      const flow: ProviderSignIn = found.signIn
      if (!secrets) return fail({ _tag: 'NoSecrets' })
      const reader = secrets
      // The state the provider sends back is `<name>.<secret>`, and the sign-in is kept under
      // `<name>.<hash of the secret>`: only the real state finds it, so a forged one is refused
      // before it can take the place of the provider's answer.
      const name = options.newId()
      const secret = randomToken()
      const id = await signInIdOf(name, secret)
      const started = now()
      const expiresAt = new Date(started.getTime() + signInMs)
      const opened = await store.openSignIn({
        id,
        owner,
        provider: providerId,
        personId,
        createdAt: started,
        expiresAt,
      })
      if (!opened.ok) return opened
      // Some providers, as ChatGPT, name the installation that signs in, the same at every sign-in.
      const installation = await store.installationId(crypto.randomUUID())
      if (!installation.ok) {
        await store.closeSignIn(id)
        return installation
      }
      const installationId = installation.value
      const cut = AbortSignal.any([signal, AbortSignal.timeout(signInMs)])
      const state = `${name}.${secret}`

      async function* events(): AsyncIterable<ModelSignInEvent> {
        const queue: ModelSignInEvent[] = [{ type: 'started', signInId: id, notice: TERMS_NOTICE }]
        let wake: () => void = nothing
        const push = (event: ModelSignInEvent) => {
          queue.push(event)
          wake()
        }
        /** What the browser came back with, whose state is this sign-in's. */
        const callbackOf = async (): Promise<URLSearchParams> => {
          while (!cut.aborted && now() < expiresAt) {
            const answer = await store.takeAnswer(id)
            if (answer.ok && answer.value !== null) {
              const query = new URLSearchParams(answer.value)
              if (query.get('state') === state) return query
              // Someone else's answer under this name: wait for the provider's.
              const asked = await store.ask(id)
              if (!asked.ok)
                throw new SignInStopped('storage-unavailable', 'Wica could not keep the sign-in.')
              continue
            }
            await sleep(ANSWER_POLL_MS)
          }
          if (signal.aborted) throw new SignInStopped('cancelled', 'The sign-in was cancelled.')
          throw new SignInStopped('expired', 'The sign-in ended: nothing came back in time.')
        }
        const run = (async () => {
          const existing = await reader.material({ owner, name: modelSecretName(providerId) })
          const begun = await flow.start({
            owner,
            redirectUrl,
            state,
            existing: existing.ok ? existing.value : null,
            installationId,
          })
          if (!begun.ok) throw new SignInStopped('refused', begun.failure.reason)
          const asked = await store.ask(id)
          if (!asked.ok)
            throw new SignInStopped('storage-unavailable', 'Wica could not keep the sign-in.')
          push({ type: 'open', url: begun.value.url })
          const finished = await begun.value.finish(await callbackOf())
          if (!finished.ok) throw new SignInStopped('refused', finished.failure.reason)
          if (!(await mayManage().catch(() => false)))
            throw new SignInStopped('forbidden', 'You may no longer connect access at this level.')
          const written = await keep(owner, providerId, finished.value)
          if (!written.ok)
            throw new SignInStopped('storage-unavailable', 'Wica could not keep the sign-in.')
          const first = flow.subscription
            ? await store.markWarned(owner, providerId, now())
            : ok(false)
          return {
            type: 'done',
            provider: accessView(offered, written.value),
            notice: TERMS_NOTICE,
            warning: first.ok && first.value ? SUBSCRIPTION_WARNING : null,
          } satisfies ModelSignInEvent
        })()
          .catch((error: unknown): ModelSignInEvent =>
            error instanceof SignInStopped
              ? { type: 'failed', code: error.code, reason: error.message }
              : {
                  type: 'failed',
                  // The provider could not be reached, or answered what Wica cannot follow.
                  code: signal.aborted ? 'cancelled' : cut.aborted ? 'expired' : 'refused',
                  reason: `${offered.provider.name} could not be reached, or answered what Wica cannot follow.`,
                },
          )
          .then(async (last) => {
            // Kept before the window hears it, so that the page the browser came back to, which
            // may be served by another process, says the same.
            const end: ModelSignInEnd =
              last.type === 'failed'
                ? { type: 'failed', code: last.code, reason: last.reason }
                : { type: 'done' }
            await store.endSignIn(id, JSON.stringify(end))
            push(last)
          })
        try {
          for (;;) {
            const event = queue.shift()
            if (event === undefined) {
              await new Promise<void>((resolve) => (wake = resolve))
              continue
            }
            yield event
            if (event.type === 'done' || event.type === 'failed') return
          }
        } finally {
          // The sign-in stays, with how it ended, until it expires.
          await run
        }
      }
      return ok(events())
    },

    async answer(signInId, personId, answer) {
      const replied = await store.reply(signInId, personId, answer, now())
      if (!replied.ok) return replied
      return replied.value ? ok(undefined) : fail({ _tag: 'UnknownSignIn', signInId })
    },

    async callback(query) {
      const state = query.get('state') ?? ''
      const dot = state.lastIndexOf('.')
      const unknown = fail({ _tag: 'UnknownSignIn', signInId: '' } as const)
      if (dot <= 0 || dot === state.length - 1) return unknown
      // A state whose secret is not the sign-in's names no sign-in, and is never stored.
      const id = await signInIdOf(state.slice(0, dot), state.slice(dot + 1))
      const found = await store.signIn(id, now())
      if (!found.ok) return found
      if (found.value === null) return unknown
      // The browser may not carry the person's session, as on a loopback address: the state,
      // which only the provider was given, proves the sign-in.
      const replied = await store.reply(id, found.value.personId, query.toString(), now())
      if (!replied.ok) return replied
      return replied.value ? ok(undefined) : unknown
    },

    async signInBack(state, waitMs) {
      const dot = state.lastIndexOf('.')
      const unknown = fail({ _tag: 'UnknownSignIn', signInId: '' } as const)
      if (dot <= 0 || dot === state.length - 1) return unknown
      const id = await signInIdOf(state.slice(0, dot), state.slice(dot + 1))
      const found = await store.signIn(id, now())
      if (!found.ok) return found
      if (found.value === null) return unknown
      const offered = offeredNow(found.value.provider)
      const provider = {
        id: found.value.provider,
        name: offered?.provider.name ?? found.value.provider,
      }
      const until = Date.now() + waitMs
      for (;;) {
        const ended = await store.signInEnd(id, now())
        if (!ended.ok) return ended
        if (ended.value !== null)
          return ok({ provider, end: JSON.parse(ended.value) as ModelSignInEnd })
        if (Date.now() >= until) return ok({ provider, end: null })
        await sleep(END_POLL_MS)
      }
    },

    async addServer(owner, body, principal) {
      const baseUrl = serverBase(body.baseUrl)
      const problem = serverAddressProblem(baseUrl)
      if (problem !== null) return fail({ _tag: 'InvalidServer', reason: problem })
      if (body.key !== undefined && !secrets) return fail({ _tag: 'NoSecrets' })
      const id = `${SERVER_PREFIX}${options.newId().replaceAll('-', '').slice(0, 12)}`
      const keyed = body.key !== undefined
      // The machine is found once, among those the person who adds the server may use, and kept
      // by its identifier: every later call reaches that machine and no other one named so. A key
      // goes through it only when the machine's person may manage the owner's secrets (ADR 0054).
      let machineId: string | null = null
      if (body.machine !== undefined) {
        if (!options.machineFetch || !options.machineOf)
          return fail({ _tag: 'InvalidServer', reason: 'This Wica reaches no machine.' })
        const carried = keyed ? [serverKeyRef({ id, owner })] : []
        const found = await options.machineOf(principal, body.machine, carried)
        if (!found.ok)
          return found.failure._tag === 'SecretWithheld'
            ? fail({
                _tag: 'SecretWithheld',
                reason: secretWithheldReason(found.failure.machine),
              })
            : fail(found.failure)
        if (found.value === null)
          return fail({
            _tag: 'InvalidServer',
            reason: `You have no machine ${body.machine} that you may use.`,
          })
        machineId = found.value
      }
      const server: ModelServer = {
        id,
        owner,
        name: body.name.trim(),
        baseUrl,
        api: body.api,
        machineId,
        createdAt: now(),
      }
      // Wica lists its models first, through the machine as the person who adds it: a server
      // that does not answer, or a machine the person may not use, is not kept.
      const fetchFn = serverFetch(server, principal, keyed)
      if (fetchFn === null)
        return fail({ _tag: 'InvalidServer', reason: 'This Wica reaches no machine.' })
      const listedNow = await runCatalog(
        listModels({
          provider: serverProvider(server, body.key !== undefined),
          way: 'default',
          credential: async () => body.key ?? '',
          fetch: fetchFn,
        }),
      )
      if (!listedNow.ok) {
        const failure = listedNow.failure
        return failure._tag === 'CredentialRefused'
          ? fail({
              _tag: 'KeyRefused',
              provider: server.id,
              reason: keyRefused(server.name, failure.status),
            })
          : fail({
              _tag: 'ProviderUnreachable',
              provider: server.id,
              reason: catalogReason(server.name, failure),
            })
      }
      if (body.key !== undefined && secrets) {
        const written = await secrets.write(
          { owner, name: modelSecretName(server.id) },
          { kind: 'key', key: body.key },
        )
        if (!written.ok) return fail({ _tag: 'SecretsUnavailable', cause: written.failure })
      }
      const kept = await store.putServer(server)
      const put = kept.ok ? await store.connect(connectedAs(owner, server.id, server.id)) : kept
      if (!put.ok) {
        if (kept.ok) await store.removeServer(owner, server.id)
        // The key goes with the server it was for.
        if (body.key !== undefined)
          await secrets?.remove({ owner, name: modelSecretName(server.id) })
        return put
      }
      remember(
        server.id,
        await sizeServerModels(fetchFn, server.baseUrl, body.key ?? null, listedNow.value),
      )
      return ok(serverView(server, body.key !== undefined))
    },

    async removeServer(owner, id) {
      const removed = await store.removeServer(owner, id)
      if (!removed.ok) return removed
      if (!removed.value) return fail({ _tag: 'UnknownServer', server: id })
      listed.delete(`server|${id}`)
      if (secrets) {
        const forgotten = await secrets.remove({ owner, name: modelSecretName(id) })
        if (!forgotten.ok) return fail({ _tag: 'SecretsUnavailable', cause: forgotten.failure })
      }
      return ok(undefined)
    },

    modelOf(agent) {
      const name = agent.model ?? defaultName()
      const instance = instanceNow()
      const split = splitName(name)
      const gate = (port: ModelPort) =>
        authorizedModel(port, authorization, agent, [
          ['model.use', modelResource(INSTANCE, providerOf(name))],
        ])
      if (split === null) return refusingModel(`Wica knows no model named ${name}.`)
      // Whoever sets Wica up with the house crab pays for the model it talks through.
      if (
        isHouse(agent) &&
        (split.provider === INSTANCE_PROVIDER || split.provider === TEST_PROVIDER)
      )
        return refusingModel(NOT_LENT)
      if (split.provider === INSTANCE_PROVIDER && instance && split.model === instance.id)
        return gate(instanceModel(agent, instance, name))
      if (split.provider === TEST_PROVIDER && isTestModel(split.model))
        return gate(testedModel(agent, testModel(split.model, options.testModels)))
      if (split.provider.startsWith(SERVER_PREFIX))
        return serverModel(agent, split.provider, split.model)
      const offered = offeredNow(split.provider)
      if (offered === undefined)
        return refusingModel(
          `This Wica offers no model named ${name}. Choose another one for this Wicamarade.`,
        )
      if (!secrets) return refusingModel(`This server keeps no secrets, so it cannot call ${name}.`)
      return paidModel(agent, offered, split.model)
    },
  }
}

/** The name a sign-in is kept under: its own name and the hash of the secret of its state. */
const signInIdOf = async (name: string, secret: string) => `${name}.${await challengeOf(secret)}`

/** Ends a sign-in for a reason of Wica's own, with the code the person's interface reads. */
class SignInStopped extends Error {
  readonly code: ModelSignInFailure
  constructor(code: ModelSignInFailure, message: string) {
    super(message)
    this.code = code
  }
}
