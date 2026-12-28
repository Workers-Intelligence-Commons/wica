// Wica's default model: one served over the Open Responses API, such as WIC Serving, with the
// operator's key, which the multi-provider adapter calls as a provider of its own (ADR 0050).
// Every agent that names no model of its own calls it, as `wica/<model>`.

import { platformFetch } from './fetch.ts'
import type { ReasoningLevel } from '@workers-intelligence-commons/harness'
import { genericProvider, multiProviderModel } from '@workers-intelligence-commons/multi-provider'
import { INSTANCE_PROVIDER, type InstanceModel } from '../models/port.ts'

export type DefaultModelOptions = {
  /** The base address of the API, for example `https://serving.example.org/v1`. */
  readonly baseUrl: string
  readonly model: string
  /** Sent as a bearer token; absent, requests carry no credential. */
  readonly apiKey?: string
  readonly contextSize?: number
  readonly reasoningLevels?: readonly ReasoningLevel[]
  /** Sends the requests; the global `fetch` when absent. */
  readonly fetch?: typeof fetch
}

export function defaultModel(options: DefaultModelOptions): InstanceModel {
  const { apiKey } = options
  const made = multiProviderModel({
    provider: genericProvider({
      id: INSTANCE_PROVIDER,
      name: 'Wica',
      baseUrl: options.baseUrl,
      api: 'responses',
      ...(apiKey ? { credential: { type: 'bearer' } } : {}),
    }),
    way: 'default',
    model: {
      id: options.model,
      api: 'responses',
      contextSize: options.contextSize ?? 128_000,
      reasoningLevels: options.reasoningLevels ?? ['off', 'low', 'medium', 'high'],
    },
    credential: () => apiKey ?? '',
    fetch: options.fetch ?? platformFetch,
  })
  if ('_tag' in made) throw new Error(`the default model cannot be called: ${made._tag}`)
  return { id: options.model, port: made }
}
