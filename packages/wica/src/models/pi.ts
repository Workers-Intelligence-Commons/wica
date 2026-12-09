// pi-ai's providers as Wica shows and calls them: their logo and models, the credential each
// call hands pi-ai, derived from the secret its owner connected, and the check of a new key.

import {
  type Api,
  type AuthContext,
  getSupportedThinkingLevels,
  type Model,
  type OAuthCredential,
  type Provider,
} from '@earendil-works/pi-ai'
import {
  type ModelRequest,
  REASONING_LEVELS,
  type ReasoningLevel,
} from '@workers-intelligence-commons/harness'
import { type PiCredential, piModel } from '@workers-intelligence-commons/model-pi'
import { Effect, Stream } from 'effect'
import type {
  ModelAccessLevel,
  ModelProviderView,
  ModelView,
  ProviderSettingView,
} from '@workers-intelligence-commons/wica-client/api'
import type { OAuthMaterial, SecretMaterial } from '../secrets/port.ts'

/**
 * The logo of each pi-ai provider in LobeHub's icon set, as the model picker of the first
 * interface drew them; regional and plan variants share their family's.
 */
const LOGOS: Readonly<Record<string, string>> = {
  'amazon-bedrock': 'bedrock',
  'ant-ling': 'ling',
  anthropic: 'anthropic',
  azure: 'azure',
  baseten: 'baseten',
  cerebras: 'cerebras',
  'cloudflare-ai-gateway': 'cloudflare',
  'cloudflare-workers-ai': 'workersai',
  deepseek: 'deepseek',
  fireworks: 'fireworks',
  'github-copilot': 'githubcopilot',
  google: 'google',
  'google-vertex': 'vertexai',
  groq: 'groq',
  huggingface: 'huggingface',
  'kimi-coding': 'kimi',
  meta: 'meta',
  minimax: 'minimax',
  'minimax-cn': 'minimax',
  mistral: 'mistral',
  moonshotai: 'moonshot',
  'moonshotai-cn': 'moonshot',
  nvidia: 'nvidia',
  openai: 'openai',
  'openai-codex': 'codex',
  opencode: 'opencode',
  'opencode-go': 'opencode',
  openrouter: 'openrouter',
  'qwen-token-plan': 'qwen',
  'qwen-token-plan-cn': 'qwen',
  'qwen-token-plan-individual': 'qwen',
  'qwen-token-plan-individual-cn': 'qwen',
  together: 'together',
  'vercel-ai-gateway': 'vercel',
  xai: 'xai',
  xiaomi: 'xiaomimimo',
  'xiaomi-token-plan-ams': 'xiaomimimo',
  'xiaomi-token-plan-cn': 'xiaomimimo',
  'xiaomi-token-plan-sgp': 'xiaomimimo',
  zai: 'zai',
  'zai-coding-cn': 'zai',
}

/**
 * The pi-ai providers whose sign-in offers a method that works from a server that is not on the
 * person's computer: a code the person pastes back (Anthropic), or a device code (the others).
 * Read from pi-ai 1.8's sign-ins; ChatGPT's sign-in of `openai` and OpenRouter's wait for the
 * browser on a port of the machine that runs them, which Wica's server cannot offer (ADR 0022).
 */
const REMOTE_SIGN_INS: ReadonlySet<string> = new Set([
  'anthropic',
  'github-copilot',
  'kimi-coding',
  'meta',
  'openai-codex',
  'radius',
  'xai',
])

/** `providers` without the sign-ins that only work on the person's own computer (ADR 0022). */
export function remoteSignInsOnly(providers: readonly Provider[]): Provider[] {
  return providers.map((provider) => {
    if (!provider.auth.oauth || REMOTE_SIGN_INS.has(provider.id)) return provider
    const { oauth: _local, ...auth } = provider.auth
    return { ...provider, auth }
  })
}

export const providerView = (provider: Pick<Provider, 'id' | 'name'>): ModelProviderView => ({
  id: provider.id,
  name: provider.name,
  logo: LOGOS[provider.id] ?? null,
})

/** The reasoning levels of a pi-ai model, in the harness's words; none for one that does not reason. */
export function piLevels(model: Model<Api>): ReasoningLevel[] {
  if (!model.reasoning) return []
  return getSupportedThinkingLevels(model).filter((level): level is ReasoningLevel =>
    (REASONING_LEVELS as readonly string[]).includes(level),
  )
}

export const piModelView = (
  provider: Provider,
  model: Model<Api>,
  access: ModelAccessLevel,
): ModelView => ({
  id: `${provider.id}/${model.id}`,
  name: model.name,
  provider: providerView(provider),
  reasoningLevels: piLevels(model),
  contextSize: model.contextWindow,
  access,
})

/** No ambient credential: neither an environment variable nor a file of the server. */
export const noAmbientAuth: AuthContext = {
  env: async () => undefined,
  fileExists: async () => false,
}

/** A pi-ai OAuth credential as a secret's material, and back. */
export function oauthMaterial(credential: OAuthCredential): OAuthMaterial {
  const { type: _type, access, refresh, expires, ...extra } = credential
  return {
    kind: 'oauth',
    accessToken: access,
    refreshToken: refresh,
    expiresAt: Number.isFinite(expires) ? new Date(expires) : null,
    ...(Object.keys(extra).length > 0 ? { extra } : {}),
  }
}

export function oauthCredential(material: OAuthMaterial): OAuthCredential {
  return {
    ...material.extra,
    type: 'oauth',
    access: material.accessToken,
    refresh: material.refreshToken ?? '',
    expires: material.expiresAt?.getTime() ?? Number.MAX_SAFE_INTEGER,
  }
}

/**
 * What a call hands pi-ai for the provider: the key, or what the sign-in gives a request, such as
 * a token and an account's address. `null` when the provider cannot use this material.
 */
export async function piCredential(
  provider: Provider,
  material: SecretMaterial,
  signal: AbortSignal,
): Promise<PiCredential | null> {
  if (material.kind === 'oauth') {
    const oauth = provider.auth.oauth
    return oauth ? oauth.toAuth(oauthCredential(material)) : null
  }
  const apiKey = provider.auth.apiKey
  if (!apiKey) return null
  // A key stored before its settings were checked is not used with a setting it may not carry.
  if (material.env && refusedSetting(provider.id, material.env) !== null) return null
  const resolved = await apiKey.resolve({
    ctx: noAmbientAuth,
    credential: {
      type: 'api_key',
      key: material.key,
      ...(material.env ? { env: { ...material.env } } : {}),
    },
    signal,
  })
  if (resolved === undefined) return null
  return { ...resolved.auth, ...(resolved.env ? { env: resolved.env } : {}) }
}

/** A name, such as a region, a project or an account id, that can only fill a part of an address. */
const IDENTIFIER = /^[A-Za-z0-9._-]{1,200}$/
/** A secret written as one word, such as an AWS secret key. */
const WORD = /^[\x21-\x7e]{1,10000}$/
/** A list of `model=deployment` pairs. */
const PAIRS = /^[A-Za-z0-9._=,:-]{1,2000}$/

const isHttpsUrl = (value: string): boolean => {
  try {
    return new URL(value).protocol === 'https:'
  } catch {
    return false
  }
}

/**
 * A provider setting a key may carry: the form its value must have, and how the window that asks
 * for it names it. An alias, which pi-ai reads in place of another name, is accepted and not
 * asked for.
 */
type Setting = {
  readonly valid: (value: string) => boolean
  readonly label: string
  readonly required?: true
  readonly secret?: true
  readonly alias?: true
}

/**
 * The provider settings a key may carry, by provider: the names pi-ai reads for that provider,
 * each with the form its value must have. Every other name is refused: a profile, a file or a
 * container address would make the provider read the server's own credentials, and a free
 * address would make Wica send requests wherever the person says. The one address allowed, an
 * Azure deployment's, must be https, and on deployments that reach a private network it goes
 * through the `fetch` Wica gives model calls.
 */
const SETTINGS: Readonly<Record<string, Readonly<Record<string, Setting>>>> = {
  azure: {
    AZURE_OPENAI_RESOURCE_NAME: { valid: (v) => IDENTIFIER.test(v), label: 'Azure resource name' },
    AZURE_OPENAI_API_VERSION: { valid: (v) => IDENTIFIER.test(v), label: 'Azure API version' },
    AZURE_OPENAI_DEPLOYMENT_NAME_MAP: {
      valid: (v) => PAIRS.test(v),
      label: 'Azure deployments, as model=deployment pairs separated by commas',
    },
    AZURE_OPENAI_BASE_URL: { valid: isHttpsUrl, label: 'Azure address, starting with https://' },
  },
  'amazon-bedrock': {
    AWS_REGION: { valid: (v) => IDENTIFIER.test(v), label: 'AWS region', required: true },
    AWS_DEFAULT_REGION: { valid: (v) => IDENTIFIER.test(v), label: 'AWS region', alias: true },
    AWS_ACCESS_KEY_ID: { valid: (v) => IDENTIFIER.test(v), label: 'AWS access key ID' },
    AWS_SECRET_ACCESS_KEY: {
      valid: (v) => WORD.test(v),
      label: 'AWS secret access key',
      secret: true,
    },
    AWS_SESSION_TOKEN: { valid: (v) => WORD.test(v), label: 'AWS session token', secret: true },
  },
  'google-vertex': {
    GOOGLE_CLOUD_PROJECT: { valid: (v) => IDENTIFIER.test(v), label: 'Google Cloud project' },
    GCLOUD_PROJECT: {
      valid: (v) => IDENTIFIER.test(v),
      label: 'Google Cloud project',
      alias: true,
    },
    GOOGLE_CLOUD_LOCATION: { valid: (v) => IDENTIFIER.test(v), label: 'Google Cloud location' },
  },
  'cloudflare-ai-gateway': {
    CLOUDFLARE_ACCOUNT_ID: {
      valid: (v) => IDENTIFIER.test(v),
      label: 'Cloudflare account ID',
      required: true,
    },
    CLOUDFLARE_GATEWAY_ID: {
      valid: (v) => IDENTIFIER.test(v),
      label: 'AI Gateway ID',
      required: true,
    },
  },
  'cloudflare-workers-ai': {
    CLOUDFLARE_ACCOUNT_ID: {
      valid: (v) => IDENTIFIER.test(v),
      label: 'Cloudflare account ID',
      required: true,
    },
  },
}

/** The values a key for the provider may carry besides itself, as a window asks for them. */
export function providerSettings(providerId: string): ProviderSettingView[] {
  return Object.entries(SETTINGS[providerId] ?? {})
    .filter(([, setting]) => setting.alias !== true)
    .map(([name, setting]) => ({
      name,
      label: setting.label,
      required: setting.required === true,
      secret: setting.secret === true,
    }))
}

/**
 * The first provider setting of `env` a key for the provider may not carry, or `null` when it
 * may carry them all.
 */
export function refusedSetting(
  providerId: string,
  env: Readonly<Record<string, string>>,
): string | null {
  const allowed = SETTINGS[providerId] ?? {}
  for (const [name, value] of Object.entries(env)) {
    const setting = Object.hasOwn(allowed, name) ? allowed[name] : undefined
    if (!setting?.valid(value)) return name
  }
  return null
}

/**
 * Whether the provider's API sends through the `fetch` Wica gives model calls. Bedrock's cannot;
 * its address comes from a region, which `refusedSetting` keeps to a name.
 */
export const takesFetch = (model: Model<Api>): boolean => model.api !== 'bedrock-converse-stream'

/** What the provider said of a key Wica checked with one call. */
export type KeyCheck =
  /**
   * The provider took the key. `warning` says, in the provider's words, why the model the check
   * called could not answer, as on a provider where an account reaches only the models it enabled.
   */
  | { readonly kind: 'accepted'; readonly warning?: string }
  /** The provider refused the key or a setting it carries: its own words, for the person. */
  | { readonly kind: 'refused'; readonly reason: string }
  /** The provider could not be reached, or failed on its side: the key is neither good nor bad. */
  | { readonly kind: 'unreachable'; readonly reason: string }

const price = (model: Model<Api>) => model.cost.input + model.cost.output

/** The model a check calls: the cheapest the provider lists, so the check costs the least. */
function cheapest(provider: Provider): Model<Api> | undefined {
  return provider
    .getModels()
    .reduce<Model<Api> | undefined>(
      (best, model) => (best === undefined || price(model) < price(best) ? model : best),
      undefined,
    )
}

/** How many tokens the check's answer may take: enough for any provider to accept the request. */
const CHECK_TOKENS = 16
/** How long the check waits for the provider. */
const CHECK_TIMEOUT_MS = 30_000

/** Words with which a provider's refusal names the model the check called, not the key. */
const ABOUT_THE_MODEL = /\b(model|deployment)s?\b/i
/** Words with which a provider's refusal names the credential. */
const ABOUT_THE_KEY = /key|token|credential|signature|auth|unauthori[sz]ed|permission/i

/**
 * Whether a refusal of the check's call refuses the key. A 401 always does. A 400 or 403 does
 * unless it names the model, since on some providers an account reaches only the models it
 * enabled or deployed (Bedrock answers 403 for a model not turned on); a 404 or another refusal
 * does only when it names the credential and not the model (Azure answers 404 for a deployment
 * it does not have).
 */
function refusesKey(status: number, message: string): boolean {
  if (status === 401) return true
  if (ABOUT_THE_MODEL.test(message)) return false
  if (status === 400 || status === 403) return true
  return ABOUT_THE_KEY.test(message)
}

/**
 * Checks `credential` with one short call to the provider's cheapest model, through `fetch` when
 * the provider's API takes one. A refusal of the request (an HTTP status from 400 to 499, except
 * 429, which a provider sends to a key it knows) refuses the key, unless it is about the model
 * (`refusesKey`); a provider out of reach, or failing on its side, checks nothing.
 */
export async function checkKey(
  provider: Provider,
  credential: PiCredential,
  fetch?: typeof globalThis.fetch,
): Promise<KeyCheck> {
  const model = cheapest(provider)
  if (model === undefined) return { kind: 'accepted' }
  const port = piModel({
    provider,
    model,
    credential: () => credential,
    ...(fetch && takesFetch(model) ? { fetch } : {}),
    // One call: a retry would be a second.
    request: { maxTokens: CHECK_TOKENS, maxRetries: 0 },
  })
  const request: ModelRequest = {
    conversationId: 'key-check',
    instructions: '',
    tools: [],
    view: [
      {
        id: 'key-check',
        at: new Date().toISOString(),
        kind: 'message',
        parts: [{ type: 'text', text: 'Hi' }],
      },
    ],
    toolSearch: false,
  }
  const answer = await Effect.runPromise(
    Effect.result(Stream.runDrain(port.stream(request)).pipe(Effect.timeout(CHECK_TIMEOUT_MS))),
  )
  if (answer._tag === 'Success') return { kind: 'accepted' }
  const failure = answer.failure
  // A response cut short still came from a provider that took the key.
  if (failure._tag === 'ModelCutShort') return { kind: 'accepted' }
  if (failure._tag === 'ModelFailed' && failure.status !== undefined) {
    if (failure.status === 429) return { kind: 'accepted' }
    if (failure.status >= 400 && failure.status < 500)
      return refusesKey(failure.status, failure.message)
        ? { kind: 'refused', reason: failure.message }
        : { kind: 'accepted', warning: failure.message }
  }
  return {
    kind: 'unreachable',
    reason:
      failure._tag === 'ModelFailed' ? failure.message : `${provider.name} did not answer in time.`,
  }
}
