// The models module (ADR 0022): the providers of pi-ai, the instance's own model and the Test
// provider; the access a person, an organization and the instance connect to them, as secrets of
// their owner (ADR 0013); and the model each agent calls, paid by its payer's access, otherwise
// the instance's, decided again at each call.

import type { AuthEvent, AuthPrompt, OAuthAuth, Provider } from '@earendil-works/pi-ai'
import {
  ModelFailed,
  type ModelPort,
  type ReasoningLevel,
  modelFromPromise,
} from '@workers-intelligence-commons/harness'
import { piModel, type PiCredential } from '@workers-intelligence-commons/model-pi'
import type {
  ModelAccessLevel,
  ModelConnectionView,
  ModelSignInEvent,
  ModelSignInFailure,
  ModelSignInPrompt,
  ModelView,
  ProviderAccessView,
} from '@workers-intelligence-commons/wica-client/api'
import { getSupportedThinkingLevels } from '@earendil-works/pi-ai'
import { Effect, Stream } from 'effect'
import type { Conversation } from '../agents/port.ts'
import { type Action, asAgent, type Authorization, type Resource } from '../authz/port.ts'
import { fail, ok, type Result } from '../result.ts'
import {
  type Owner,
  type Refresh,
  RefreshRefused,
  type SecretInfo,
  type SecretRef,
  type Secrets,
  secretResource,
  type UseFailure,
} from '../secrets/port.ts'
import {
  FREE,
  INSTANCE_PROVIDER,
  type InstanceModel,
  type ModelAccess,
  type ModelAccessFailure,
  type ModelAccessStore,
  type ModelPrices,
  modelSecretName,
  ownerKey,
  SUBSCRIPTION_WARNING,
  TERMS_NOTICE,
  TEST_PROVIDER,
} from './port.ts'
import {
  checkKey,
  oauthCredential,
  oauthMaterial,
  piCredential,
  piModelView,
  providerSettings,
  providerView,
  refusedSetting,
  takesFetch,
} from './pi.ts'
import { isTestModel, testModel, type TestModelOptions, testModelViews } from './test-provider.ts'

export type ModelAccessOptions = {
  readonly store: ModelAccessStore
  /** Absent, nobody connects access and only the instance's model and the Test provider run. */
  readonly secrets?: Pick<Secrets, 'write' | 'remove' | 'list' | 'material'>
  /** Asked before each call whether the agent may use the model and the access that pays it. */
  readonly authorization: Pick<Authorization, 'may'>
  /** The providers people connect: pi-ai's built-in ones, by default in the composition. */
  readonly providers: readonly Provider[]
  /** Absent, an agent that names no model calls the Test provider. */
  readonly instanceModel?: InstanceModel
  /** What the instance's own model costs; nothing when absent. */
  readonly instancePrices?: ModelPrices
  readonly now: () => Date
  readonly newId: () => string
  readonly testModels?: TestModelOptions
  /** Waits between two looks at the answer of a sign-in's prompt. */
  readonly sleep?: (ms: number) => Promise<void>
  /** How long a sign-in may wait for the person; ten minutes by default. */
  readonly signInMs?: number
  /** Sends the requests of the providers' calls; the global `fetch` when absent. */
  readonly fetch?: typeof fetch
}

const TEST_DEFAULT = `${TEST_PROVIDER}/replies`
/** How long a provider may take to refresh a token. */
const REFRESH_TIMEOUT_MS = 15_000
const ANSWER_POLL_MS = 1000
/** The sign-in methods made for a server that is not on the person's computer. */
const REMOTE_METHODS = new Set(['copy_code', 'device_code', 'device-code'])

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
    ? { kind: 'person', id: agent.owner }
    : { kind: 'organization', id: agent.organizationId }
}

/** A model reached through `owner`'s access, as the authorization sees it. */
export function modelResource(owner: Owner, id: string): Resource {
  const placement =
    owner.kind === 'person'
      ? ({
          owner: { kind: 'person', personId: owner.id },
          visibility: { level: 'private' },
        } as const)
      : owner.kind === 'organization'
        ? ({
            owner: { kind: 'organization', organizationId: owner.id },
            visibility: { level: 'organization', organizationId: owner.id },
          } as const)
        : ({ owner: { kind: 'instance' }, visibility: { level: 'instance' } } as const)
  return { kind: 'model', id, placement }
}

const INSTANCE: Owner = { kind: 'instance' }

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
 * The model, asking the authorization before each call whether the agent may still do every one
 * of `checks`. A refusal fails the call with `ModelFailed` coded `forbidden`, before the provider
 * is called and anything is charged.
 */
export function authorizedModel(
  model: ModelPort,
  authorization: Pick<Authorization, 'may'>,
  agent: Pick<Conversation, 'id' | 'owner'>,
  checks: readonly (readonly [Action, Resource])[],
): ModelPort {
  return {
    contextSize: model.contextSize,
    reasoningLevels: model.reasoningLevels,
    stream: (request) =>
      Stream.unwrap(
        Effect.promise(() => mayUse(authorization, agent, checks)).pipe(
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
  agent: Pick<Conversation, 'id' | 'owner'>,
  checks: readonly (readonly [Action, Resource])[],
): Promise<ModelFailed | null> {
  const principal = asAgent(agent)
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
function useFailureMessage(provider: Provider, failure: UseFailure): ModelFailed {
  switch (failure._tag) {
    case 'RefreshUnavailable':
    case 'RefreshFailed':
      return new ModelFailed({
        message: `The sign-in to ${provider.name} expired: sign in again.`,
        retryable: false,
        code: 'sign_in_expired',
      })
    case 'RefreshNotReached':
    case 'RefreshBusy':
    case 'StorageUnavailable':
    case 'MasterKeyUnavailable':
      return new ModelFailed({
        message: `Wica could not read the access to ${provider.name} for now.`,
        retryable: true,
        code: 'access_unavailable',
      })
    default:
      return new ModelFailed({
        message: `Wica could not use the access to ${provider.name}: connect it again.`,
        retryable: false,
        code: 'access_unreadable',
      })
  }
}

/** A pi-ai sign-in's prompt as the API shows it. */
function promptView(prompt: AuthPrompt): ModelSignInPrompt {
  if (prompt.type === 'select')
    return {
      kind: 'select',
      message: prompt.message,
      options: prompt.options.map((o) => ({
        id: o.id,
        label: o.label,
        ...(o.description === undefined ? {} : { description: o.description }),
      })),
    }
  return {
    kind: prompt.type === 'manual_code' ? 'code' : prompt.type,
    message: prompt.message,
    ...(prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder }),
  }
}

/** A pi-ai sign-in's event as the API shows it. */
function eventView(event: AuthEvent): ModelSignInEvent {
  switch (event.type) {
    case 'auth_url':
      return {
        type: 'open',
        url: event.url,
        ...(event.instructions === undefined ? {} : { instructions: event.instructions }),
      }
    case 'device_code':
      return {
        type: 'device-code',
        code: event.userCode,
        url: event.verificationUri,
        ...(event.expiresInSeconds === undefined
          ? {}
          : { expiresInSeconds: event.expiresInSeconds }),
      }
    case 'info':
      return {
        type: 'info',
        message: event.message,
        ...(event.links ? { links: event.links.map((l) => ({ ...l })) } : {}),
      }
    case 'progress':
      return { type: 'progress', message: event.message }
  }
}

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

/** How Wica refreshes a sign-in of `provider`, through the provider's own refresh. */
const refresher = (provider: Provider): Refresh | undefined => {
  const oauth = provider.auth.oauth
  if (!oauth) return undefined
  return async (current) => {
    const signal = AbortSignal.timeout(REFRESH_TIMEOUT_MS)
    try {
      return oauthMaterial(await oauth.refresh(oauthCredential(current), signal))
    } catch (error) {
      // pi-ai's refreshes throw plain errors. A timeout, or a network failure, which `fetch` throws
      // as a TypeError, leaves the sign-in to try again; any other error is the provider's refusal.
      if (signal.aborted || error instanceof TypeError) throw error
      throw new RefreshRefused(`${provider.name} refused the refresh`, { cause: error })
    }
  }
}

/** How one level reaches `provider`. */
function accessView(provider: Provider, info: SecretInfo | undefined): ProviderAccessView {
  const { apiKey, oauth } = provider.auth
  return {
    ...providerView(provider),
    apiKey: apiKey ? { name: apiKey.name, settings: providerSettings(provider.id) } : null,
    signIn: oauth ? { name: oauth.name, subscription: oauth.isSubscription === true } : null,
    connection: connectionOf(info),
  }
}

/** A provider that needs no connection, as Wica's own model and the Test provider. */
const always = (id: string, name: string): ProviderAccessView => ({
  id,
  name,
  logo: null,
  apiKey: null,
  signIn: null,
  connection: { kind: 'always' },
})

const nothing = () => {}

export function createModelAccess(options: ModelAccessOptions): ModelAccess {
  const { store, secrets, authorization, now } = options
  const sleep = options.sleep ?? defaultSleep
  const signInMs = options.signInMs ?? 10 * 60_000
  const providers = new Map(options.providers.map((p) => [p.id, p]))
  const instance = options.instanceModel
  const defaultName = instance ? `${INSTANCE_PROVIDER}/${instance.id}` : TEST_DEFAULT

  /** The providers `owner` connected, by provider id. */
  async function connected(
    owner: Owner,
  ): Promise<Result<Map<string, SecretInfo>, ModelAccessFailure>> {
    if (!secrets) return ok(new Map())
    const listed = await secrets.list(owner)
    if (!listed.ok) return fail({ _tag: 'SecretsUnavailable', cause: listed.failure })
    const found = new Map<string, SecretInfo>()
    for (const info of listed.value) {
      if (info.name.startsWith('model:')) found.set(info.name.slice('model:'.length), info)
    }
    return ok(found)
  }

  /**
   * The credential that pays the agent's next call to `provider`: its payer's, otherwise the
   * instance's. A payer whose access the agent may no longer use stops the call rather than fall
   * back on the instance's.
   */
  async function fund(agent: Conversation, provider: Provider, name: string) {
    if (!secrets) return fail(new ModelFailed({ message: 'no secrets', retryable: false }))
    for (const owner of [payerOf(agent), INSTANCE]) {
      const ref: SecretRef = { owner, name: modelSecretName(provider.id) }
      const refused = await mayUse(authorization, agent, [
        ['model.use', modelResource(owner, name)],
        ['secret.use', secretResource(ref)],
      ])
      if (refused) return fail(refused)
      const material = await secrets.material(ref, refresher(provider))
      if (!material.ok) {
        if (material.failure._tag === 'SecretNotFound') continue
        return fail(useFailureMessage(provider, material.failure))
      }
      let credential: PiCredential | null
      try {
        credential = await piCredential(
          provider,
          material.value,
          AbortSignal.timeout(REFRESH_TIMEOUT_MS),
        )
      } catch {
        credential = null
      }
      if (credential === null)
        return fail(
          new ModelFailed({
            message: `The access to ${provider.name} does not work: connect it again.`,
            retryable: false,
            code: 'access_unreadable',
          }),
        )
      return ok(credential)
    }
    return fail(
      new ModelFailed({
        message: `Nobody connected ${provider.name}: connect a key or sign in, or choose another model.`,
        retryable: false,
        code: 'no_access',
      }),
    )
  }

  /** A model of pi-ai, paid at each call by the access `fund` finds. */
  function paidModel(
    agent: Conversation,
    provider: Provider,
    name: string,
    modelId: string,
  ): ModelPort {
    const model = provider.getModels().find((m) => m.id === modelId)
    if (model === undefined) return refusingModel(`Wica knows no model named ${name}.`)
    return {
      contextSize: model.contextWindow,
      reasoningLevels: getSupportedThinkingLevels(model) as ReasoningLevel[],
      stream: (request) =>
        Stream.unwrap(
          Effect.promise(() => fund(agent, provider, name)).pipe(
            Effect.map((funded) =>
              funded.ok
                ? piModel({
                    provider,
                    model,
                    credential: () => funded.value,
                    ...(options.fetch && takesFetch(model) ? { fetch: options.fetch } : {}),
                  }).stream(request)
                : Stream.fail(funded.failure),
            ),
          ),
        ),
    }
  }

  async function modelList(
    payer: Owner | null,
  ): Promise<Result<readonly ModelView[], ModelAccessFailure>> {
    const own = payer ? await connected(payer) : ok(new Map<string, SecretInfo>())
    if (!own.ok) return own
    const shared = payer ? await connected(INSTANCE) : ok(new Map<string, SecretInfo>())
    if (!shared.ok) return shared
    const level: ModelAccessLevel = payer?.kind === 'organization' ? 'organization' : 'person'
    const paid: ModelView[] = []
    for (const provider of options.providers) {
      const access = own.value.has(provider.id)
        ? level
        : shared.value.has(provider.id)
          ? 'instance'
          : undefined
      if (access === undefined) continue
      for (const model of provider.getModels()) paid.push(piModelView(provider, model, access))
    }
    return ok([...(instance ? [instanceView(instance)] : []), ...paid, ...testModelViews()])
  }

  return {
    async models({ principal, organizationId }) {
      // A guest has no access of its own and uses none of the instance's secrets.
      const payer: Owner | null =
        principal.kind === 'guest'
          ? null
          : organizationId === undefined
            ? { kind: 'person', id: principal.personId }
            : { kind: 'organization', id: organizationId }
      const listed = await modelList(payer)
      if (!listed.ok) return listed
      // The caller sees only the models it may use, as its agents would be let call them.
      const usable: ModelView[] = []
      for (const model of listed.value) {
        const owner: Owner =
          model.access === 'person' || model.access === 'organization'
            ? (payer ?? INSTANCE)
            : INSTANCE
        const decided = await authorization.may(
          principal,
          'model.use',
          modelResource(owner, model.id),
        )
        if (!decided.ok) return fail({ _tag: 'StorageUnavailable', cause: decided.failure })
        if (decided.value) usable.push(model)
      }
      return ok({ default: defaultName, models: usable })
    },

    async reaches(agent, model) {
      const payer = agent.owner.startsWith('guest:') ? null : payerOf(agent)
      const listed = await modelList(payer)
      return listed.ok ? ok(listed.value.some((m) => m.id === model)) : listed
    },

    async access(owner) {
      const found = await connected(owner)
      if (!found.ok) return found
      return ok({
        notice: TERMS_NOTICE,
        providers: [
          ...(instance ? [always(INSTANCE_PROVIDER, 'Wica')] : []),
          ...options.providers.map((p) => accessView(p, found.value.get(p.id))),
          always(TEST_PROVIDER, 'Test'),
        ],
      })
    },

    async connectKey(owner, providerId, key, env) {
      const provider = providers.get(providerId)
      if (!provider?.auth.apiKey) return fail({ _tag: 'UnknownProvider', provider: providerId })
      const refused = env ? refusedSetting(providerId, env) : null
      if (refused !== null)
        return fail({ _tag: 'RefusedSetting', provider: providerId, name: refused })
      if (!secrets) return fail({ _tag: 'NoSecrets' })
      // One call to the provider first, so a wrong key is refused while the person is there.
      const material = { kind: 'key', key, ...(env ? { env } : {}) } as const
      const credential = await piCredential(
        provider,
        material,
        AbortSignal.timeout(REFRESH_TIMEOUT_MS),
      ).catch(() => null)
      if (credential === null)
        return fail({
          _tag: 'KeyRefused',
          provider: providerId,
          reason: `${provider.name} cannot use this key.`,
        })
      const checked = await checkKey(provider, credential, options.fetch)
      if (checked.kind === 'refused')
        return fail({ _tag: 'KeyRefused', provider: providerId, reason: checked.reason })
      if (checked.kind === 'unreachable')
        return fail({ _tag: 'ProviderUnreachable', provider: providerId, reason: checked.reason })
      const written = await secrets.write({ owner, name: modelSecretName(providerId) }, material)
      if (!written.ok) return fail({ _tag: 'SecretsUnavailable', cause: written.failure })
      return ok({
        provider: accessView(provider, written.value),
        notice: TERMS_NOTICE,
        ...(checked.warning === undefined ? {} : { warning: checked.warning }),
      })
    },

    async disconnect(owner, providerId) {
      if (!providers.has(providerId)) return fail({ _tag: 'UnknownProvider', provider: providerId })
      if (!secrets) return fail({ _tag: 'NoSecrets' })
      const removed = await secrets.remove({ owner, name: modelSecretName(providerId) })
      return removed.ok
        ? ok(undefined)
        : fail({ _tag: 'SecretsUnavailable', cause: removed.failure })
    },

    async signIn(owner, providerId, personId, signal, mayManage) {
      const found = providers.get(providerId)
      if (!found?.auth.oauth) return fail({ _tag: 'UnknownProvider', provider: providerId })
      const provider: Provider = found
      const oauth: OAuthAuth = found.auth.oauth
      if (!secrets) return fail({ _tag: 'NoSecrets' })
      const keep = secrets
      const id = options.newId()
      const started = now()
      const expiresAt = new Date(started.getTime() + signInMs)
      const opened = await store.openSignIn({
        id,
        ownerKey: ownerKey(owner),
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
      const deviceId = installation.value
      const flow = AbortSignal.any([signal, AbortSignal.timeout(signInMs)])

      async function* events(): AsyncIterable<ModelSignInEvent> {
        const queue: ModelSignInEvent[] = [{ type: 'started', signInId: id, notice: TERMS_NOTICE }]
        let wake: () => void = nothing
        const push = (event: ModelSignInEvent) => {
          queue.push(event)
          wake()
        }
        const answerOf = async (promptSignal: AbortSignal | undefined): Promise<string> => {
          const over = () => flow.aborted || promptSignal?.aborted === true || now() >= expiresAt
          while (!over()) {
            const answer = await store.takeAnswer(id)
            if (answer.ok && answer.value !== null) return answer.value
            await sleep(ANSWER_POLL_MS)
          }
          if (signal.aborted || promptSignal?.aborted === true)
            throw new SignInStopped('cancelled', 'The sign-in was cancelled.')
          throw new SignInStopped('expired', 'The sign-in ended: no answer was given.')
        }
        const login = (async () => {
          const credential = await oauth.login(
            {
              signal: flow,
              notify: (event) => push(eventView(event)),
              async prompt(prompt) {
                // Wica is not on the person's computer: a method that sends the browser back to
                // that computer would never reach it.
                if (prompt.type === 'select') {
                  const remote = prompt.options.find((o) => REMOTE_METHODS.has(o.id))
                  if (remote) return remote.id
                }
                const asked = await store.ask(id)
                if (!asked.ok)
                  throw new SignInStopped('storage-unavailable', 'Wica could not keep the sign-in.')
                push({ type: 'prompt', prompt: promptView(prompt) })
                return answerOf(prompt.signal)
              },
            },
            { agentName: 'Wica', getDeviceId: () => deviceId },
          )
          if (!(await mayManage().catch(() => false)))
            throw new SignInStopped('forbidden', 'You may no longer connect access at this level.')
          const written = await keep.write(
            { owner, name: modelSecretName(providerId) },
            oauthMaterial(credential),
          )
          if (!written.ok)
            throw new SignInStopped('storage-unavailable', 'Wica could not keep the sign-in.')
          const first =
            oauth.isSubscription === true
              ? await store.markWarned(ownerKey(owner), providerId, now())
              : ok(false)
          push({
            type: 'done',
            provider: accessView(provider, written.value),
            notice: TERMS_NOTICE,
            warning: first.ok && first.value ? SUBSCRIPTION_WARNING : null,
          })
        })().then(
          () => undefined,
          (error: unknown) =>
            push(
              error instanceof SignInStopped
                ? { type: 'failed', code: error.code, reason: error.message }
                : {
                    type: 'failed',
                    // The provider's own flow threw: it refused, unless it was stopped.
                    code: signal.aborted ? 'cancelled' : flow.aborted ? 'expired' : 'refused',
                    reason: error instanceof Error ? error.message : String(error),
                  },
            ),
        )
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
          await login
          await store.closeSignIn(id)
        }
      }
      return ok(events())
    },

    async answer(signInId, personId, answer) {
      const replied = await store.reply(signInId, personId, answer, now())
      if (!replied.ok) return replied
      return replied.value ? ok(undefined) : fail({ _tag: 'UnknownSignIn', signInId })
    },

    modelOf(agent) {
      const name = agent.model ?? defaultName
      const split = splitName(name)
      const gate = (port: ModelPort) =>
        authorizedModel(port, authorization, agent, [['model.use', modelResource(INSTANCE, name)]])
      if (split === null) return refusingModel(`Wica knows no model named ${name}.`)
      if (split.provider === INSTANCE_PROVIDER && instance && split.model === instance.id)
        return gate(instance.port)
      if (split.provider === TEST_PROVIDER && isTestModel(split.model))
        return gate(testModel(split.model, options.testModels))
      const provider = providers.get(split.provider)
      if (provider === undefined) return refusingModel(`Wica knows no model named ${name}.`)
      if (!secrets) return refusingModel(`This server keeps no secrets, so it cannot call ${name}.`)
      return paidModel(agent, provider, name, split.model)
    },

    pricesOf(agent) {
      const split = splitName(agent.model ?? defaultName)
      if (split === null) return FREE
      if (split.provider === INSTANCE_PROVIDER && instance && split.model === instance.id)
        return options.instancePrices ?? FREE
      const model = providers
        .get(split.provider)
        ?.getModels()
        .find((m) => m.id === split.model)
      // pi-ai gives its prices in US dollars per million tokens, as Wica counts them.
      if (model === undefined) return FREE
      const { input, output, cacheRead, cacheWrite } = model.cost
      return { input, output, cacheRead, cacheWrite }
    },
  }
}

/** Ends a sign-in for a reason of Wica's own, with the code the person's interface reads. */
class SignInStopped extends Error {
  readonly code: ModelSignInFailure
  constructor(code: ModelSignInFailure, message: string) {
    super(message)
    this.code = code
  }
}
