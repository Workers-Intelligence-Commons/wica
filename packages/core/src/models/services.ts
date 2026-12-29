// Access to models as services (ADR 0022, 0049, 0056): the models the caller's access reaches, and at
// each level, the person's, an organization's and the instance's, the providers connected with a key
// or a sign-in and the model servers added. A key goes in and never comes back (ADR 0013).

import {
  apiPaths,
  type ModelServerBody,
  type ModelSignInEvent,
} from '@workers-intelligence-commons/wica-client/api'
import type { Conversation } from '../agents/port.ts'
import { isInterface } from '../auth/port.ts'
import { type Authorization, ownerResource, rightsOf } from '../authz/port.ts'
import { type OrgStore, type Owner, ownerOf } from '../orgs/port.ts'
import {
  NOTHING,
  idOf,
  type Input,
  isRecord,
  object,
  oneOf,
  givesOthers,
  OWNER_INPUT,
  Refusal,
  type SecretField,
  type Service,
  type ServiceCall,
  text,
  Waiting,
} from '../services/port.ts'
import { REASONING_LEVELS } from '@workers-intelligence-commons/harness'
import type { DefaultModelView } from '@workers-intelligence-commons/wica-client/api'
import { reasoningOf } from './choice.ts'
import {
  type ModelAccess,
  type ModelAccessFailure,
  type ModelChoice,
  type ModelsAudience,
  NO_REAL_MODEL,
  NOT_LENT,
} from './port.ts'

export type ModelServicesOptions = {
  readonly authorization: Authorization
  readonly access: ModelAccess
  readonly orgs: Pick<OrgStore, 'viewer'>
  /** The Wicamarade or the question a call names, once its caller manages it. */
  readonly managed: (call: ServiceCall, id: string) => Promise<Conversation | Refusal>
  /** Told once the person connected `owner` to `provider`, so that the calls that wait go on. */
  readonly connected: (person: string, owner: Owner, provider: string) => Promise<void>
}

const KEY_MAX = 10_000
const ANSWER_MAX = 10_000
const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= max

const NAME_MAX = 100
const URL_MAX = 2000

function readServer(value: unknown): ModelServerBody | null {
  if (!isRecord(value) || !isText(value.name, NAME_MAX) || !isText(value.baseUrl, URL_MAX))
    return null
  if (value.api !== 'chat-completions' && value.api !== 'responses') return null
  if (value.machine !== undefined && !isText(value.machine, NAME_MAX)) return null
  if (value.key !== undefined && !isText(value.key, KEY_MAX)) return null
  return {
    name: value.name.trim(),
    baseUrl: value.baseUrl.trim(),
    api: value.api,
    ...(value.machine === undefined ? {} : { machine: value.machine.trim() }),
    ...(value.key === undefined ? {} : { key: value.key.trim() }),
  }
}

const refusal = (failure: ModelAccessFailure) => {
  switch (failure._tag) {
    case 'RefusedSetting':
      return new Refusal(
        'InvalidRequest',
        `This provider takes no setting ${failure.name} of this form.`,
      )
    case 'KeyRefused':
      return new Refusal('KeyRefused', failure.reason)
    case 'ProviderUnreachable':
      return new Refusal('ProviderUnreachable', failure.reason)
    case 'UnknownProvider':
      return new Refusal('UnknownProvider')
    case 'UnknownSignIn':
      return new Refusal('UnknownSignIn')
    case 'UnknownServer':
      return new Refusal('UnknownServer')
    case 'InvalidServer':
      return new Refusal('InvalidRequest', failure.reason)
    case 'SecretWithheld':
      return new Refusal('SecretWithheld', failure.reason)
    case 'NoSecrets':
      return new Refusal('NotOffered', 'This server keeps no secrets.')
    case 'NoModelOfTheirOwn':
      return new Refusal('NotOffered', NOT_LENT)
    case 'NoRealModel':
      return new Refusal('NotOffered', NO_REAL_MODEL)
    case 'StorageUnavailable':
    case 'SecretsUnavailable':
      return new Refusal('StorageUnavailable')
  }
}

const PROVIDER = text('The provider, from list_model_access, such as anthropic.')

/** Whose access a call is about: the person's, unless it names another owner. */
const ownerIn = ({ person }: ServiceCall, { owner }: Input): Owner => {
  if (!isRecord(owner)) return { kind: 'person', personId: person }
  if (owner.kind === 'organization') return ownerOf('organization', idOf(owner.id))
  return owner.kind === 'instance' ? { kind: 'instance' } : { kind: 'person', personId: person }
}

/** Those who use the models `owner` reaches: for the instance, everyone on it. */
const audienceOf = ({ principal }: ServiceCall, owner: Owner): ModelsAudience => ({
  principal,
  ...(owner.kind === 'organization' ? { organizationId: owner.organizationId } : {}),
  ...(owner.kind === 'instance' ? { everyone: true as const } : {}),
})

export function modelServices(options: ModelServicesOptions): readonly Service[] {
  const { access } = options
  const { deny, may } = rightsOf(options.authorization, options.orgs)

  /** What a level uses by default: its own, the instance's, and what it leads to (ADR 0065). */
  const defaultView = async (
    call: ServiceCall,
    owner: Owner,
  ): Promise<DefaultModelView | Refusal> => {
    const own = await access.defaultModel(owner)
    if (!own.ok) return new Refusal('StorageUnavailable')
    const instance = await access.defaultModel({ kind: 'instance' })
    if (!instance.ok) return new Refusal('StorageUnavailable')
    const listed = await access.models(audienceOf(call, owner))
    if (!listed.ok) return refusal(listed.failure)
    const { default: model, defaultReasoning: reasoning, defaultLevel: level } = listed.value
    return {
      own: own.value,
      instance: instance.value,
      used: { model, reasoning, level },
    }
  }

  /** Access is managed by whoever manages the models of what the owner holds. */
  const manages = (call: ServiceCall, input: Input) =>
    deny(call.principal, 'model.manage', ownerResource(ownerIn(call, input)))

  const keyFields = async (call: ServiceCall, input: Input): Promise<readonly SecretField[]> => {
    const fallback = [{ name: 'key', label: 'API key' }]
    const listed = await access.access(ownerIn(call, input))
    const key = listed.ok
      ? listed.value.providers.find(({ id }) => id === input.provider)?.apiKey
      : undefined
    if (!key) return fallback
    return [
      { name: 'key', label: key.name },
      ...key.settings.map(({ name, label, required }): SecretField => ({
        name,
        label,
        ...(required ? {} : { optional: true }),
      })),
    ]
  }

  return [
    {
      name: 'list_models',
      kind: 'read',
      // What the caller reaches is decided model by model, and nothing reached is a refusal.
      right: async ({ principal }, { organization }) =>
        // A member spends the organization's access; anyone else sees none of it.
        typeof organization === 'string'
          ? deny(principal, 'agent.create', { kind: 'organization', id: organization })
          : null,
      description:
        'List the models the person can use, for their own work or for an organization they belong to. For a Wicamarade that a bank pays for, name it as `room`: it answers with the models of the bank.',
      input: object({
        organization: text('The organization; their own work when left out.'),
        room: text('A Wicamarade or a quick question of the person, by its id.'),
      }),
      async run(call, { organization, room }) {
        const agent = typeof room === 'string' ? await options.managed(call, room) : undefined
        if (agent instanceof Refusal) return agent
        // Whoever a room belongs to pays for it, so nobody else learns what does (ADR 0089).
        if (agent !== undefined && agent.owner !== call.person) return new Refusal('Forbidden')
        const listed = await access.models({
          ...audienceOf(
            call,
            typeof organization === 'string'
              ? { kind: 'organization', organizationId: organization }
              : { kind: 'person', personId: call.person },
          ),
          ...(agent === undefined ? {} : { agent: { ...agent, askedBy: [], begunBy: [] } }),
        })
        if (!listed.ok) return refusal(listed.failure)
        return listed.value.models.length === 0 ? new Refusal('Forbidden') : listed.value
      },
    },
    {
      name: 'list_everyones_models',
      kind: 'read',
      administers: true,
      right: ({ principal }) => deny(principal, 'instance.administer', { kind: 'instance' }),
      description:
        'List the models this Wica offers everyone, among which an administrator picks the one it uses by default.',
      input: NOTHING,
      async run(call) {
        const listed = await access.models(audienceOf(call, { kind: 'instance' }))
        return listed.ok ? listed.value : refusal(listed.failure)
      },
    },
    {
      name: 'read_default_model',
      kind: 'read',
      right: (call, input) =>
        deny(call.principal, 'model.use', ownerResource(ownerIn(call, input))),
      description:
        "Read the model and thinking level the person, or an organization, uses by default, and the instance's.",
      input: object({ owner: OWNER_INPUT }),
      run: (call, input) => defaultView(call, ownerIn(call, input)),
    },
    {
      name: 'set_default_model',
      kind: 'change',
      right: manages,
      description:
        "Set the model and thinking level the person, an organization, or this Wica (instance) uses by default: the Wicamarades that have no model of their own use it. Without model, they set none. Only an administrator of this Wica sets the instance's.",
      input: object({
        model: text(
          'The model, from list_models, or from list_everyones_models for this Wica, such as openrouter/qwen/qwen4-35b-a3b.',
        ),
        reasoning: oneOf(
          [...REASONING_LEVELS, 'default'],
          'How much the model thinks; default leaves it to the provider.',
        ),
        owner: OWNER_INPUT,
      }),
      async run(call, input) {
        const owner = ownerIn(call, input)
        const { model, reasoning } = input
        if (model !== undefined && !isText(model, NAME_MAX * 4))
          return new Refusal('InvalidRequest')
        if (reasoning !== undefined && reasoning !== 'default' && reasoningOf(reasoning) === null)
          return new Refusal('InvalidRequest')
        let choice: ModelChoice | null = null
        if (typeof model === 'string') {
          // The owner's own access, or the instance's, must reach the model.
          const listed = await access.models(audienceOf(call, owner))
          if (!listed.ok) return refusal(listed.failure)
          const found = listed.value.models.find((m) => m.id === model.trim())
          if (!found)
            return new Refusal('NotOffered', 'No access reaches this model: pick another one.')
          const level = reasoning === 'default' ? null : reasoningOf(reasoning)
          choice = {
            model: found.id,
            reasoning: level !== null && found.reasoningLevels.includes(level) ? level : null,
          }
        }
        const set = await access.setDefaultModel(owner, choice)
        if (!set.ok) return new Refusal('StorageUnavailable')
        return defaultView(call, owner)
      },
    },
    {
      name: 'list_model_access',
      kind: 'read',
      right: manages,
      description:
        'List the providers of models, such as Anthropic or OpenAI, with whether each is connected, and the model servers added.',
      input: object({ owner: OWNER_INPUT }),
      async run(call, input) {
        const listed = await access.access(ownerIn(call, input))
        return listed.ok ? listed.value : refusal(listed.failure)
      },
    },
    {
      name: 'connect_model_key',
      kind: 'change',
      gives: givesOthers,
      right: manages,
      description: 'Connect a provider of models with an API key, which the person gives in Wica.',
      input: object({ provider: PROVIDER, owner: OWNER_INPUT }, ['provider']),
      secrets: keyFields,
      async run(call, input) {
        const { key, ...settings } = call.secrets ?? {}
        const { provider, owner: _owner, ...others } = input
        // A value the provider has no setting for is refused by the provider's own check.
        const env = Object.entries({ ...others, ...settings }).filter(([, value]) => value !== '')
        if (!isText(key, KEY_MAX) || env.length > 20 || !env.every(([, v]) => isText(v, KEY_MAX)))
          return new Refusal('InvalidRequest')
        const connected = await access.connectKey(
          ownerIn(call, input),
          idOf(provider),
          key.trim(),
          env.length === 0 ? undefined : (Object.fromEntries(env) as Record<string, string>),
        )
        return connected.ok ? connected.value : refusal(connected.failure)
      },
    },
    {
      name: 'disconnect_model',
      kind: 'change',
      personal: true,
      right: manages,
      description: 'Disconnect a provider of models: Wica forgets its key or its sign-in.',
      input: object({ provider: PROVIDER, owner: OWNER_INPUT }, ['provider']),
      async run(call, input) {
        const removed = await access.disconnect(ownerIn(call, input), idOf(input.provider))
        return removed.ok ? null : refusal(removed.failure)
      },
    },
    {
      name: 'sign_in_to_model',
      kind: 'change',
      gives: givesOthers,
      right: manages,
      description:
        'Connect a provider of models with a sign-in, such as a subscription: the person signs in from a button, and you go on once they have.',
      input: object({ provider: PROVIDER, owner: OWNER_INPUT }, ['provider']),
      async run(call, input) {
        const { principal, person } = call
        const owner = ownerIn(call, input)
        const provider = idOf(input.provider)
        if (!isInterface(principal)) {
          const listed = await access.access(owner)
          if (!listed.ok) return refusal(listed.failure)
          const found = listed.value.providers.find(({ id }) => id === provider)
          if (!found) return new Refusal('UnknownProvider')
          if (!found.signIn)
            return new Refusal('NotOffered', 'This provider has no sign-in: use connect_model_key.')
          // Its sign-in ended while the call waited, or it was connected already.
          if (found.connection?.kind === 'sign-in') return { connected: found.name }
          return new Waiting({
            for: 'model-sign-in',
            provider,
            name: found.signIn.name,
            owner: { kind: owner.kind, id: idOf(isRecord(input.owner) ? input.owner.id : '') },
          })
        }
        const started = await access.signIn(
          owner,
          provider,
          person,
          call.request?.signal ?? new AbortController().signal,
          // The rights are read again before the credential is kept: they may change meanwhile.
          async () => (await may(principal, 'model.manage', ownerResource(owner))) === true,
          new URL(apiPaths.modelSignInCallback(), call.address).href,
        )
        if (!started.ok) return refusal(started.failure)
        return going(started.value, () => options.connected(person, owner, provider))
      },
    },
    {
      // A step of signing in: the store lets only the person who started it answer.
      name: 'answer_model_sign_in',
      kind: 'answer',
      right: 'model.manage',
      description: 'Answer what a sign-in to a provider of models asks, such as a code to paste.',
      input: object({ id: text('The sign-in.'), answer: text('The answer.') }, ['id', 'answer']),
      async run({ person }, { id, answer }) {
        if (!isText(answer, ANSWER_MAX)) return new Refusal('InvalidRequest')
        const answered = await access.answer(idOf(id), person, answer.trim())
        return answered.ok ? null : refusal(answered.failure)
      },
    },
    {
      name: 'add_model_server',
      kind: 'change',
      gives: givesOthers,
      right: manages,
      description:
        'Add a model server of the person, such as one that runs on their computer, reached by its address or through one of their machines.',
      input: object(
        {
          name: text('A short name.'),
          baseUrl: text('The address of its API, such as http://127.0.0.1:8080/v1.'),
          api: oneOf(['chat-completions', 'responses'], 'The API it speaks.'),
          machine: text('The machine that reaches it, by id or name; left out, Wica reaches it.'),
          owner: OWNER_INPUT,
        },
        ['name', 'baseUrl', 'api'],
      ),
      secrets: [{ name: 'key', label: 'Key, if it asks for one', optional: true }],
      async run(call, input) {
        const server = readServer({
          ...input,
          ...(call.secrets?.key ? { key: call.secrets.key } : {}),
        })
        if (server === null) return new Refusal('InvalidRequest')
        const added = await access.addServer(ownerIn(call, input), server, call.principal)
        return added.ok ? added.value : refusal(added.failure)
      },
    },
    {
      name: 'remove_model_server',
      kind: 'change',
      personal: true,
      right: manages,
      description: 'Remove a model server, with its key.',
      input: object({ server: text('Its id, from list_model_access.'), owner: OWNER_INPUT }, [
        'server',
      ]),
      async run(call, input) {
        const removed = await access.removeServer(ownerIn(call, input), idOf(input.server))
        return removed.ok ? null : refusal(removed.failure)
      },
    },
  ]
}

/** The events of a sign-in, with `done` called once it ended well. */
async function* going(
  events: AsyncIterable<ModelSignInEvent>,
  done: () => Promise<void>,
): AsyncIterable<ModelSignInEvent> {
  for await (const event of events) {
    if (event.type === 'done') await done()
    yield event
  }
}
