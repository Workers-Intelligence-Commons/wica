// A model server as the multi-provider adapter reaches it (ADR 0049, 0050): a provider that Wica
// describes from what its owner gave, speaking Chat Completions or Responses, whose models come
// from its own list at `/models`, sized from llama.cpp's `/props` when it serves one. Asking either
// does not wake a model that llama.cpp unloaded.

import type { ModelInfo, Provider } from '@workers-intelligence-commons/multi-provider'
import { genericProvider } from './catalog.ts'
import type { ModelServer } from './port.ts'

/**
 * The context size of a model whose server does not say it, a power of two near what current
 * open models take. The harness compacts a conversation before it reaches the size it is given.
 */
export const SERVER_CONTEXT_SIZE = 262_144

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isInteger(n) && n > 0

/**
 * A server's list in the shape OpenAI gives, `{ data: [{ id }] }`. vLLM gives the context it
 * serves in `max_model_len`, other servers in `context_length`, and llama.cpp only the context
 * the model was trained on, in `meta.n_ctx_train`, which `servedContext` replaces when it can.
 * A model whose size the list does not give keeps none here.
 */
export const readServerList =
  (api: ModelServer['api']) =>
  (body: unknown): ModelInfo[] => {
    const data = isRecord(body) && Array.isArray(body.data) ? body.data : []
    return data.flatMap((m) => {
      if (!isRecord(m) || typeof m.id !== 'string') return []
      const meta = isRecord(m.meta) ? m.meta : {}
      const given = [m.max_model_len, m.context_length, meta.n_ctx_train].find(positive)
      return [
        {
          id: m.id,
          api,
          ...(given === undefined ? {} : { contextSize: given }),
          // A server does not say which levels a model takes; Wica sends none.
          reasoningLevels: [],
        },
      ]
    })
  }

/**
 * The context llama.cpp serves a request with, from its `/props`, which may be smaller than the
 * model's training context, or `null` when the server gives none. Reading it does not wake a
 * model that llama.cpp unloaded.
 */
export async function servedContext(
  send: typeof fetch,
  baseUrl: string,
  key: string | null,
): Promise<number | null> {
  const root = baseUrl.replace(/\/v1\/?$/u, '')
  try {
    const answer = await send(`${root}/props`, {
      headers: {
        accept: 'application/json',
        ...(key === null ? {} : { authorization: `Bearer ${key}` }),
      },
    })
    if (!answer.ok) return null
    const body: unknown = await answer.json()
    const settings = isRecord(body) ? body.default_generation_settings : undefined
    const nCtx = isRecord(settings) ? settings.n_ctx : undefined
    return positive(nCtx) ? nCtx : null
  } catch {
    return null
  }
}

/**
 * Each model of a server with its size: the context llama.cpp serves, when the server serves
 * one model and says it, then the size the list gives, then `SERVER_CONTEXT_SIZE`.
 */
export const sizedServerModels = (
  models: readonly ModelInfo[],
  served: number | null,
): ModelInfo[] =>
  models.map((m) => ({
    ...m,
    contextSize: (models.length === 1 ? served : null) ?? m.contextSize ?? SERVER_CONTEXT_SIZE,
  }))

/** The provider of a server: its one way takes the key as a bearer token, when it has one. */
export function serverProvider(server: ModelServer, key: boolean): Provider {
  const provider = genericProvider({
    id: server.id,
    name: server.name,
    baseUrl: server.baseUrl,
    api: server.api,
    ...(key ? { credential: { type: 'bearer' } } : {}),
  })
  return {
    ...provider,
    modelList: { url: `${server.baseUrl}/models`, read: readServerList(server.api) },
  }
}

/** Why an address cannot be a model server's, or `null` when it can. */
export function serverAddressProblem(baseUrl: string): string | null {
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    return 'This is not an address.'
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:')
    return 'The address starts with http:// or https://.'
  if (url.username !== '' || url.password !== '')
    return 'Give the key in its own field, not in the address.'
  if (url.search !== '' || url.hash !== '') return 'The address ends before any ? or #.'
  return null
}

/** The address without a trailing slash, as the adapter joins its paths to it. */
export const serverBase = (baseUrl: string): string => baseUrl.trim().replace(/\/+$/, '')

/** The models a server listed, each with its size, asking llama.cpp's `/props` for one model. */
export async function sizeServerModels(
  send: typeof fetch,
  baseUrl: string,
  key: string | null,
  models: readonly ModelInfo[],
): Promise<ModelInfo[]> {
  const served = models.length === 1 ? await servedContext(send, baseUrl, key) : null
  return sizedServerModels(models, served)
}
