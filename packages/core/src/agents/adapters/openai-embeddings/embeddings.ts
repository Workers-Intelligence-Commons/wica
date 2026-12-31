// Embeddings over the OpenAI-compatible `/embeddings` endpoint, which most providers and local
// servers (vLLM, Ollama, llama.cpp) serve. The agent's search_history uses them to search by
// meaning (ADR 0014).

import { fail, ok } from '../../../result.ts'
import type { Embeddings } from '../../port.ts'

export type OpenAiEmbeddingsOptions = {
  /** The base address of the API, for example `https://api.example.org/v1`. */
  readonly baseUrl: string
  readonly model: string
  /** Sent as a bearer token; absent, requests carry no credential. */
  readonly apiKey?: string
  readonly fetch?: typeof fetch
}

export function openAiEmbeddings(options: OpenAiEmbeddingsOptions): Embeddings {
  const send = options.fetch ?? fetch
  const url = `${options.baseUrl.replace(/\/+$/u, '')}/embeddings`
  return {
    source: `${url} ${options.model}`,
    async embed(texts) {
      if (texts.length === 0) return ok({ vectors: [], tokens: 0 })
      try {
        const response = await send(url, {
          method: 'POST',
          headers: {
            'content-type': 'application/json',
            ...(options.apiKey ? { authorization: `Bearer ${options.apiKey}` } : {}),
          },
          body: JSON.stringify({ model: options.model, input: texts }),
        })
        if (!response.ok) {
          await response.body?.cancel()
          return fail({ _tag: 'EmbeddingsUnavailable', cause: `status ${response.status}` })
        }
        const body = (await response.json()) as {
          data?: { index?: unknown; embedding?: unknown }[]
          usage?: { prompt_tokens?: unknown }
        }
        const data = body.data ?? []
        const vectors: number[][] = Array.from({ length: texts.length }, () => [])
        for (const [i, entry] of data.entries()) {
          const index = typeof entry.index === 'number' ? entry.index : i
          const embedding = entry.embedding
          if (
            !Array.isArray(embedding) ||
            !embedding.every((n) => typeof n === 'number') ||
            index < 0 ||
            index >= texts.length
          )
            return fail({ _tag: 'EmbeddingsUnavailable', cause: 'malformed answer' })
          vectors[index] = embedding
        }
        if (vectors.some((v) => v.length === 0))
          return fail({ _tag: 'EmbeddingsUnavailable', cause: 'missing vectors' })
        const tokens = body.usage?.prompt_tokens
        return ok({ vectors, tokens: typeof tokens === 'number' && tokens >= 0 ? tokens : null })
      } catch (cause) {
        return fail({ _tag: 'EmbeddingsUnavailable', cause })
      }
    },
  }
}
