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
