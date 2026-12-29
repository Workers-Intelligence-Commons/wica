// Wica's default model: one served over the Open Responses API, such as WIC Serving, with the
// operator's key, which the multi-provider adapter calls as a provider of its own (ADR 0050).
// Every agent that names no model of its own calls it, as `wica/<model>`.

import { platformFetch } from './fetch.ts'
import type { ModelPort, ReasoningLevel } from '@workers-intelligence-commons/harness'
import { genericProvider } from '../models/catalog.ts'
import { withoutEcho } from '../secrets/port.ts'
import { calledModel, type Line } from '../spending/port.ts'
import { readable } from '../models/readable.ts'
import { INSTANCE_PROVIDER, type InstanceModel, type ModelPrices } from '../models/port.ts'

export type DefaultModelOptions = {
  /** The base address of the API, for example `https://serving.example.org/v1`. */
  readonly baseUrl: string
  readonly model: string
  /** Sent as a bearer token; absent, requests carry no credential. */
  readonly apiKey?: string
  readonly contextSize?: number
  readonly reasoningLevels?: readonly ReasoningLevel[]
  /** What its tokens cost; nobody knows when absent. */
  readonly prices?: ModelPrices
  /** Sends the requests; the global `fetch` when absent. */
  readonly fetch?: typeof fetch
}

/** The port tells what the model is; a call without the line of the meter is refused (ADR 0088). */
const UNPAID: Line = {
  through: () =>
    (async () => {
      throw new Error('a call of the default model has no row in the ledger')
    }) as unknown as typeof fetch,
}

export function defaultModel(options: DefaultModelOptions): InstanceModel {
  const { apiKey } = options
  const provider = genericProvider({
    id: INSTANCE_PROVIDER,
    name: 'Wica',
    baseUrl: options.baseUrl,
    api: 'responses',
    ...(apiKey ? { credential: { type: 'bearer' } } : {}),
  })
  const send = withoutEcho(options.fetch ?? platformFetch)
  const portOf = (line: Line, maxOutputTokens?: number): ModelPort => {
    const made = calledModel(line, {
      provider,
      way: 'default',
      model: {
        id: options.model,
        api: 'responses',
        contextSize: options.contextSize ?? 128_000,
        reasoningLevels: options.reasoningLevels ?? ['off', 'low', 'medium', 'high'],
      },
      credential: () => apiKey ?? '',
      fetch: send,
      ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
    })
    if ('_tag' in made) throw new Error(`the default model cannot be called: ${made._tag}`)
    return readable(made, 'responses')
  }
  return {
    id: options.model,
    port: portOf(UNPAID),
    calling: portOf,
    ...(options.prices ? { prices: options.prices } : {}),
  }
}
