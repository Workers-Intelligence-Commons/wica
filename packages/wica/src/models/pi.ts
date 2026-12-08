// pi-ai's providers as Wica shows and calls them: their logo and models, and the credential each
// call hands pi-ai, derived from the secret its owner connected.

import {
  type Api,
  type AuthContext,
  getSupportedThinkingLevels,
  type Model,
  type OAuthCredential,
  type Provider,
} from '@earendil-works/pi-ai'
import { REASONING_LEVELS, type ReasoningLevel } from '@workers-intelligence-commons/harness'
import type { PiCredential } from '@workers-intelligence-commons/model-pi'
import type {
  ModelAccessLevel,
  ModelProviderView,
  ModelView,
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
 * The provider settings a key may carry, by provider: the names pi-ai reads for that provider,
 * each with the form its value must have. Every other name is refused: a profile, a file or a
 * container address would make the provider read the server's own credentials, and a free
 * address would make Wica send requests wherever the person says. The one address allowed, an
 * Azure deployment's, must be https, and on deployments that reach a private network it goes
 * through the `fetch` Wica gives model calls.
 */
const SETTINGS: Readonly<Record<string, Readonly<Record<string, (value: string) => boolean>>>> = {
  azure: {
    AZURE_OPENAI_RESOURCE_NAME: (v) => IDENTIFIER.test(v),
    AZURE_OPENAI_API_VERSION: (v) => IDENTIFIER.test(v),
    AZURE_OPENAI_DEPLOYMENT_NAME_MAP: (v) => PAIRS.test(v),
    AZURE_OPENAI_BASE_URL: isHttpsUrl,
  },
  'amazon-bedrock': {
    AWS_REGION: (v) => IDENTIFIER.test(v),
    AWS_DEFAULT_REGION: (v) => IDENTIFIER.test(v),
    AWS_ACCESS_KEY_ID: (v) => IDENTIFIER.test(v),
    AWS_SECRET_ACCESS_KEY: (v) => WORD.test(v),
    AWS_SESSION_TOKEN: (v) => WORD.test(v),
  },
  'google-vertex': {
    GOOGLE_CLOUD_PROJECT: (v) => IDENTIFIER.test(v),
    GCLOUD_PROJECT: (v) => IDENTIFIER.test(v),
    GOOGLE_CLOUD_LOCATION: (v) => IDENTIFIER.test(v),
  },
  'cloudflare-ai-gateway': {
    CLOUDFLARE_ACCOUNT_ID: (v) => IDENTIFIER.test(v),
    CLOUDFLARE_GATEWAY_ID: (v) => IDENTIFIER.test(v),
  },
  'cloudflare-workers-ai': {
    CLOUDFLARE_ACCOUNT_ID: (v) => IDENTIFIER.test(v),
  },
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
    const valid = Object.hasOwn(allowed, name) ? allowed[name] : undefined
    if (!valid?.(value)) return name
  }
  return null
}

/**
 * Whether the provider's API sends through the `fetch` Wica gives model calls. Bedrock's cannot;
 * its address comes from a region, which `refusedSetting` keeps to a name.
 */
export const takesFetch = (model: Model<Api>): boolean => model.api !== 'bedrock-converse-stream'
