// The contract of the models module (ADR 0022, 0050): which providers of models exist, how a
// person, an organization and the instance connect their access to them, the model servers they
// add (ADR 0049), which models that access reaches, and the model each agent calls with whose
// access. The credentials themselves are secrets of their owner (ADR 0013); this module keeps only
// the sign-ins in progress, the warnings given and the model servers.

import type { ModelFailed } from '@workers-intelligence-commons/harness'
import type {
  ModelAccessView,
  ModelChoiceLevel,
  ModelProviderView,
  ModelConnectedView,
  ModelServerApi,
  ModelServerBody,
  ModelServerView,
  ModelSignInBack,
  ModelSignInEvent,
  ModelsView,
} from '@workers-intelligence-commons/wica-client/api'
import type { ModelPort, ReasoningLevel } from '@workers-intelligence-commons/harness'
import type {
  ConditionId,
  Credential,
  Provider,
} from '@workers-intelligence-commons/multi-provider'
import type { Conversation } from '../agents/port.ts'
import type { Refresh, SecretMaterial } from '../secrets/port.ts'
import type { Principal } from '../auth/port.ts'
import type { Line } from '../spending/port.ts'
import type { Result } from '../result.ts'
import type { Owner } from '../orgs/port.ts'

/** What a voice is for: a conversation, or a question its person has not sent yet. */
export type VoiceOf =
  | { readonly agent: Conversation }
  | { readonly personId: string; readonly organizationId: string | null }

/** The key that pays for a call to a provider, and through which bank. */
export type VoiceKey = {
  readonly owner: Owner
  readonly bankId: string | null
  /** Who a bank pays for, when it is whoever asked. */
  readonly asker?: string
  readonly key: string
}

/** The secret that holds an owner's credential for a provider. */
export const modelSecretName = (provider: string) => `model:${provider}`

/** The provider of the instance's own model, such as one served by WIC Serving. */
export const INSTANCE_PROVIDER = 'wica'

/** The instance's own model, which its administrators set. */
export type InstanceModel = {
  /** Its identifier at its server; the agents name it `wica/<id>`. */
  readonly id: string
  readonly port: ModelPort
  /**
   * The same model, whose request goes through `line`, and which writes at most so many tokens when
   * a number is given; absent, it is called as it is.
   */
  readonly calling?: (line: Line, maxOutputTokens?: number) => ModelPort
  /** The longest prompt and reply are those of its port; what it costs, when someone said it. */
  readonly prices?: ModelPrices
}

/** The provider whose replies are written in advance: always on, for anyone, at no cost. */
export const TEST_PROVIDER = 'test'

/**
 * Shown wherever someone connects a provider, at every level: Wica restricts no level itself,
 * because the terms differ between providers and between their offers.
 */
export const TERMS_NOTICE =
  "Check that your use respects the provider's terms before you connect it. Some providers " +
  'forbid using a subscription from another application, or sharing it with other people, and ' +
  'can suspend an account that does.'

/** Shown the first time an owner signs in to a subscription. */
export const SUBSCRIPTION_WARNING =
  'You just connected a subscription. The terms of some providers forbid using it from another ' +
  'application and can lead to the suspension of the account. The sign-in opens your account at ' +
  'this provider: Wica keeps it encrypted, uses it only for the agents it pays for, and you can ' +
  'disconnect it at any time.'

/** The provider refused the sign-in, or answered what Wica cannot follow; nothing is kept. */
export type SignInRefused = { readonly _tag: 'SignInRefused'; readonly reason: string }

export const refused = (reason: string): { ok: false; failure: SignInRefused } => ({
  ok: false,
  failure: { _tag: 'SignInRefused', reason },
})

export type SignInContext = {
  readonly owner: Owner
  /** Where the provider sends the browser back, Wica's callback route. */
  readonly redirectUrl: string
  /** The value the provider sends back unchanged, which names this sign-in. */
  readonly state: string
  /** What the owner holds for the provider already, which a sign-in may reuse. */
  readonly existing: SecretMaterial | null
  /** This installation of Wica, the same at every sign-in. */
  readonly installationId: string
}

export type SignInStarted = {
  /** The provider's page where the person signs in. */
  readonly url: string
  /** Turns what the browser came back with into the credential to keep. */
  readonly finish: (query: URLSearchParams) => Promise<Result<SecretMaterial, SignInRefused>>
}

/**
 * A provider's sign-in that Wica runs itself, with the client it registered with that provider (ADR
 * 0050): it sends the person to the provider's page, turns what the browser comes back with into a
 * credential, and says how each call uses that credential. Wica keeps the credential as the
 * owner's secret and never presents itself as another client.
 */
export type ProviderSignIn = {
  /** What the interface calls it, such as "Sign in with ChatGPT". */
  readonly name: string
  /** Whether it connects a subscription the person pays for. */
  readonly subscription: boolean
  /** The way of the provider, in the multi-provider adapter, that its credential calls through. */
  readonly way: string
  start(context: SignInContext): Promise<Result<SignInStarted, SignInRefused>>
  /** Refreshes a credential that expires; absent when it does not. */
  readonly refresh?: Refresh
  /** What a model call sends, read from the secret at each call. */
  credential(material: SecretMaterial): Promise<Credential | string>
  /** What a model call adds to its context, such as the profile that linked billing charges. */
  context?(material: SecretMaterial): Readonly<Record<string, string>>
  /** Ends the credential at the provider when its owner disconnects it, as far as it can. */
  revoke?(material: SecretMaterial): Promise<void>
}

/** A provider as Wica offers it to the people who connect their access. */
export type OfferedProvider = {
  readonly provider: Provider
  /** Its logo in LobeHub's icon set, which the interface draws. */
  readonly logo: string | null
  /** The way people prefer, when the provider has a sign-in Wica runs. */
  readonly signIn: ProviderSignIn | null
  /** Whether it takes an API key, the last way. */
  readonly apiKey: boolean
  /** Its API key opens a subscription, whose calls cost nothing more. */
  readonly subscription?: true
  /** What it tells an ordinary key of the credit left; absent, it tells nothing of it. */
  readonly credit?: (key: string, send: typeof fetch) => Promise<KeyCredit>
  /** The conditions of its ways that an administrator declared this instance meets (ADR 0050). */
  readonly conditionsMet: readonly ConditionId[]
  /** The model Wica takes first among those the provider reaches, when nobody chose one. */
  readonly preferredModel?: string
}

/** A sign-in to a provider between its start and its end, which may wait for the person. */
export type PendingModelSignIn = {
  readonly id: string
  /** Whose access it connects. */
  readonly owner: Owner
  readonly provider: string
  /** The person who started it, the only one who may answer it. */
  readonly personId: string
  readonly createdAt: Date
  readonly expiresAt: Date
}

/**
 * A model server an owner added (ADR 0049). Its models are named `<id>/<model>`, and its key, if
 * it asks for one, is the owner's secret `model:<id>`.
 */
export type ModelServer = {
  /** `server-` and a random part, unique on this Wica. */
  readonly id: string
  /** Whose access it is. */
  readonly owner: Owner
  readonly name: string
  /** The base address of its API, without a trailing slash. */
  readonly baseUrl: string
  readonly api: ModelServerApi
  /** The machine that forwards its requests (ADR 0047), or `null` to reach it directly. */
  readonly machineId: string | null
  readonly createdAt: Date
}

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/**
 * A model used by default, with its thinking level (ADR 0065): `reasoning` is `null` to leave the
 * level to the provider.
 */
export type ModelChoice = {
  /** `<provider>/<model>`, as the models module names it. */
  readonly model: string
  readonly reasoning: ReasoningLevel | null
}

export type { ModelChoiceLevel }

/** The model a conversation uses, and the level that chose it (ADR 0065). */
export type ChosenModel = ModelChoice & { readonly level: ModelChoiceLevel }

/** An access an owner connected to a provider, or to its own server, which `serverId` then names. */
export type ModelConnection = {
  readonly id: string
  readonly owner: Owner
  readonly provider: string
  readonly serverId: string | null
}

/**
 * Storage of the sign-ins in progress and of the subscription warnings given. A sign-in's prompt
 * and answer go through it because the person's answer may reach another process than the one
 * that runs the sign-in. On failure nothing has changed.
 */
export interface ModelAccessStore {
  /** Records that `owner` connected its access to `provider`, so that it can be shared and given. */
  connect(connection: ModelConnection): Promise<Result<void, StorageUnavailable>>
  /** Forgets it, with who it was shared with. */
  disconnect(owner: Owner, provider: string): Promise<Result<void, StorageUnavailable>>
  /** Those of the connected accesses that `ids` name, by identifier. */
  connections(
    ids: readonly string[],
  ): Promise<Result<readonly ModelConnection[], StorageUnavailable>>
  /**
   * Keeps a sign-in, with no prompt, until it is closed or expires, and forgets those that expired
   * before it was created.
   */
  openSignIn(signIn: PendingModelSignIn): Promise<Result<void, StorageUnavailable>>
  /** The sign-in, or `null` when there is none, or it expired before `now`. */
  signIn(id: string, now: Date): Promise<Result<PendingModelSignIn | null, StorageUnavailable>>
  /** Starts waiting for an answer, and drops any answer given to an earlier prompt. */
  ask(id: string): Promise<Result<void, StorageUnavailable>>
  /**
   * Keeps `personId`'s answer while the sign-in waits for one and has not expired at `now`. `false`
   * when there is no such sign-in, someone else started it, or it waits for no answer.
   */
  reply(
    id: string,
    personId: string,
    answer: string,
    now: Date,
  ): Promise<Result<boolean, StorageUnavailable>>
  /** Removes and returns the answer, as one step, so one answer is taken once; `null` for none yet. */
  takeAnswer(id: string): Promise<Result<string | null, StorageUnavailable>>
  /**
   * Keeps how the sign-in ended, as the module writes it, so that the page the browser comes back
   * to can say it from any process. The sign-in then waits for no answer, and stays until it
   * expires.
   */
  endSignIn(id: string, end: string): Promise<Result<void, StorageUnavailable>>
  /** How the sign-in ended, or `null` while it runs, when there is none, or it expired before `now`. */
  signInEnd(id: string, now: Date): Promise<Result<string | null, StorageUnavailable>>
  closeSignIn(id: string): Promise<Result<void, StorageUnavailable>>
  /** Records that the owner was warned about the provider's subscription: `true` the first time. */
  markWarned(owner: Owner, provider: string, at: Date): Promise<Result<boolean, StorageUnavailable>>
  /**
   * The identifier of this installation of Wica, which some providers ask of a sign-in, as the
   * ChatGPT subscription does. The first call keeps `candidate`; every later call returns it.
   */
  installationId(candidate: string): Promise<Result<string, StorageUnavailable>>
  /** What `owner` said a model costs, by its name; `null` when they said nothing (ADR 0088). */
  prices(owner: Owner, model: string): Promise<Result<ModelPrices | null, StorageUnavailable>>
  setPrices(
    owner: Owner,
    model: string,
    prices: ModelPrices | null,
  ): Promise<Result<void, StorageUnavailable>>
  /** Keeps a model server, replacing the one with the same identifier. */
  putServer(server: ModelServer): Promise<Result<void, StorageUnavailable>>
  /** The server with this identifier, or `null`. */
  server(id: string): Promise<Result<ModelServer | null, StorageUnavailable>>
  /** The servers of the owner `owner`, oldest first. */
  servers(owner: Owner): Promise<Result<readonly ModelServer[], StorageUnavailable>>
  /** Removes the owner's server: `false` when the owner has no server with this identifier. */
  removeServer(owner: Owner, id: string): Promise<Result<boolean, StorageUnavailable>>
  /** The model `owner` set as its default (ADR 0065), or `null` when it set none. */
  defaultModel(owner: Owner): Promise<Result<ModelChoice | null, StorageUnavailable>>
  /** Sets the model `owner` uses by default, replacing its earlier one; `null` sets none. */
  setDefaultModel(
    owner: Owner,
    choice: ModelChoice | null,
  ): Promise<Result<void, StorageUnavailable>>
  /**
   * Forgets the sign-ins the person started, and the warnings given to, the servers added by and
   * the default model of the owner `owner`, as when the person deletes their account (ADR 0027).
   */
  forget(personId: string, owner: Owner): Promise<Result<void, StorageUnavailable>>
}

/** No provider has this identifier, or it offers no such way to connect. */
export type UnknownProvider = { readonly _tag: 'UnknownProvider'; readonly provider: string }
/** No sign-in the person started waits for an answer under this identifier. */
export type UnknownSignIn = { readonly _tag: 'UnknownSignIn'; readonly signInId: string }
/** The secrets could not be written or read: storage, or the master key. */
export type SecretsUnavailable = { readonly _tag: 'SecretsUnavailable'; readonly cause: unknown }
/** The server keeps no secrets, so no access can be connected. */
export type NoSecrets = { readonly _tag: 'NoSecrets' }
/** The owner has no model server with this identifier. */
export type UnknownServer = { readonly _tag: 'UnknownServer'; readonly server: string }
/** The model server's description cannot be used, such as an address that is not http or https. */
export type InvalidServer = { readonly _tag: 'InvalidServer'; readonly reason: string }
/**
 * The server's key would go through a machine whose person may not manage it (ADR 0054), so the
 * server was not added; `reason` names the machine, in words for the person.
 */
export type ServerKeyWithheld = { readonly _tag: 'SecretWithheld'; readonly reason: string }
/**
 * The conversation takes only a model its payer pays for, such as the house crab's, and no access
 * of the payer reaches one.
 */
export type NoModelOfTheirOwn = { readonly _tag: 'NoModelOfTheirOwn' }
/** The conversation takes a model that answers what it is asked, and the Test provider's do not. */
export type NoRealModel = { readonly _tag: 'NoRealModel' }

/** Why the house crab's conversation has no model, as the person reads it. */
export const NOT_LENT =
  'Connect a provider of your own first: Wica lends no model to set things up.'

/** Why the conversation that makes a new agent has no model (ADR 0074), as the person reads it. */
export const NO_REAL_MODEL = 'No model can answer here yet. Connect a provider of models first.'

/** A key carried a provider setting the provider does not take, or a value of the wrong form. */
export type RefusedSetting = {
  readonly _tag: 'RefusedSetting'
  readonly provider: string
  readonly name: string
}

/** The provider refused the key when Wica called it once with it; nothing was kept. */
export type KeyRefused = {
  readonly _tag: 'KeyRefused'
  readonly provider: string
  /** Why, in the provider's words when it gave some. */
  readonly reason: string
}

/** The provider could not be reached, or failed on its side, so the key could not be checked. */
export type ProviderUnreachable = {
  readonly _tag: 'ProviderUnreachable'
  readonly provider: string
  readonly reason: string
}

export type ModelAccessFailure =
  | RefusedSetting
  | KeyRefused
  | ProviderUnreachable
  | StorageUnavailable
  | UnknownProvider
  | UnknownSignIn
  | SecretsUnavailable
  | NoSecrets
  | UnknownServer
  | InvalidServer
  | ServerKeyWithheld
  | NoModelOfTheirOwn
  | NoRealModel

/** Who asks for the models, and whose access an agent of theirs would spend. */
export type ModelsAudience = {
  readonly principal: Principal
  /** The organization the agent spends for; absent, the person's own access. */
  readonly organizationId?: string
  /** Everyone on this Wica: only what the instance's own access reaches. */
  readonly everyone?: true
  /** The conversation they are for, whose bank may pay (ADR 0089); a new one when absent. */
  readonly agent?: Conversation
}

/** An access to models someone reaches: whose it is, and its provider. */
export type ReachedAccess = {
  readonly owner: Owner
  readonly provider: Pick<ModelProviderView, 'id' | 'name'>
}

/**
 * The models module, as the API and the agents use it. Callers ask the authorization whether a
 * principal may manage an owner's access before they call `connectKey`, `disconnect` or `signIn`.
 */
export interface ModelAccess {
  /**
   * The models the audience's access reaches, and the instance's, then the Test provider's: those
   * the principal may use, so an empty list means it may use none; and the model a Wicamarade of
   * the audience that names none uses (ADR 0065).
   */
  models(audience: ModelsAudience): Promise<Result<ModelsView, ModelAccessFailure>>
  /** The accesses those models come through, each once: what an agent can be given. */
  reached(audience: ModelsAudience): Promise<Result<readonly ReachedAccess[], ModelAccessFailure>>
  /**
   * The model the conversation uses, with its thinking level (ADR 0065): the one it names, else
   * the nearest level's, else a model its payer's access reaches, else the Test provider's. Read
   * again before each turn, so a change at any level holds from the next one. The house crab's
   * conversation takes only a model its payer's own access reaches, the person's or that of the
   * organization it works for, never the instance's, and fails with `NoModelOfTheirOwn` without one.
   * The conversation that makes a new agent (ADR 0074) fails with `NoRealModel` where only the Test
   * provider would answer.
   */
  chosen(
    agent: Pick<Conversation, 'id' | 'owner' | 'organizationId' | 'model' | 'reasoning' | 'place'>,
  ): Promise<Result<ChosenModel, ModelAccessFailure>>
  /**
   * The API key that pays for the voice of a conversation, or of a question not begun yet, at
   * `provider` (ADR 0103): the one that would pay for a model of it. A subscription gives none.
   */
  keyOf(of: VoiceOf, provider: string): Promise<Result<VoiceKey, ModelFailed>>
  /** The credit left behind the key of `owner`, where its provider tells it to such a key. */
  creditOf(owner: Owner, provider: string): Promise<Result<KeyCredit, StorageUnavailable>>
  /**
   * What `owner` says a model costs on their key, or nothing any more with `null`. Callers ask the
   * authorization first.
   */
  setPrices(
    owner: Owner,
    model: string,
    prices: ModelPrices | null,
  ): Promise<Result<void, StorageUnavailable>>
  /** The model a person, an organization or the instance set as its default, or `null`. */
  defaultModel(owner: Owner): Promise<Result<ModelChoice | null, StorageUnavailable>>
  /**
   * Sets the model `owner` uses by default, or none with `null`. Callers ask the authorization
   * first, and check that the owner's access reaches the model.
   */
  setDefaultModel(
    owner: Owner,
    choice: ModelChoice | null,
  ): Promise<Result<void, StorageUnavailable>>
  /**
   * Whether `model`, `<provider>/<model>`, is among those `models` gives the agent's payer; in the
   * house crab's conversation, among those the payer's own access reaches.
   */
  reaches(
    agent: Pick<Conversation, 'id' | 'owner' | 'organizationId' | 'place'>,
    model: string,
  ): Promise<Result<boolean, ModelAccessFailure>>
  /** Every provider, with how `owner` reaches it. */
  access(owner: Owner): Promise<Result<ModelAccessView, ModelAccessFailure>>
  /**
   * Checks an API key with one call to the provider, then stores it for the provider, replacing
   * what the owner had for it. A key the provider refuses, or cannot check, is not stored.
   */
  connectKey(
    owner: Owner,
    provider: string,
    key: string,
    env?: Readonly<Record<string, string>>,
  ): Promise<Result<ModelConnectedView, ModelAccessFailure>>
  /** Forgets the owner's credential for the provider; doing it twice leaves the same state. */
  disconnect(owner: Owner, provider: string): Promise<Result<void, ModelAccessFailure>>
  /**
   * Runs the provider's sign-in for `owner`, started by `personId`, until it ends, `signal`
   * aborts, or it expires. The provider sends the browser back to `redirectUrl`, whose route
   * gives what it received to `callback`. It fails before its first event when the provider
   * offers no sign-in. `mayManage` is asked again right before the credential is kept, since
   * rights may change while the person signs in; when it says no, the sign-in fails with
   * `forbidden` and keeps nothing.
   */
  signIn(
    owner: Owner,
    provider: string,
    personId: string,
    signal: AbortSignal,
    mayManage: () => Promise<boolean>,
    redirectUrl: string,
  ): Promise<Result<AsyncIterable<ModelSignInEvent>, ModelAccessFailure>>
  /** The person's answer to the prompt the sign-in shows. */
  answer(
    signInId: string,
    personId: string,
    answer: string,
  ): Promise<Result<void, ModelAccessFailure>>
  /**
   * What the provider's page sent the browser back with, its query: it goes to the sign-in its
   * `state` names, which checks all of it. `UnknownSignIn` when no sign-in waits under that name.
   */
  callback(query: URLSearchParams): Promise<Result<void, ModelAccessFailure>>
  /**
   * What became of the sign-in whose state is `state`, waiting up to `waitMs` for it to end. Only
   * the whole state finds it, so its answer needs no session. `UnknownSignIn` when no sign-in has
   * that state, or it expired.
   */
  signInBack(state: string, waitMs: number): Promise<Result<ModelSignInBack, ModelAccessFailure>>
  /**
   * Adds a model server to `owner`'s access (ADR 0049), once Wica listed its models, through the
   * machine the body names among those `principal` may use, kept by its identifier, or directly.
   * A server that does not answer is not kept, and the key it asks for becomes the owner's secret.
   */
  addServer(
    owner: Owner,
    server: ModelServerBody,
    principal: Principal,
  ): Promise<Result<ModelServerView, ModelAccessFailure>>
  /** Forgets one of `owner`'s model servers and its key. */
  removeServer(owner: Owner, id: string): Promise<Result<void, ModelAccessFailure>>
  /**
   * The model the agent calls: the one it names, with its payer's access, otherwise the
   * instance's, checked and read at each call; the instance's own model when it names none.
   */
  modelOf(agent: Conversation): ModelPort
}

/** The credit left behind a key, in US dollars, and whether it is the key's own or the account's. */
export type KeyCredit = {
  readonly left: number | null
  readonly of: 'key' | 'account' | null
}

/** What a million tokens of each kind cost, in US dollars. */
export type ModelPrices = {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
}

/** The prices of a model that costs nothing, such as the Test provider's. */
export const FREE: ModelPrices = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }
