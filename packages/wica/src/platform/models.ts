// Wica's default model: one served over the Open Responses API, such as WIC Serving, with the
// operator's key. Every agent that names no model of its own calls it, as `wica/<model>`.

import type { ReasoningLevel } from '@workers-intelligence-commons/harness'
import { openResponsesModel } from '@workers-intelligence-commons/model-compat'
import type { InstanceModel } from '../models/port.ts'

export type DefaultModelOptions = {
  /** The base address of the API, for example `https://serving.example.org/v1`. */
  readonly baseUrl: string
  readonly model: string
  /** Sent as a bearer token; absent, requests carry no credential. */
  readonly apiKey?: string
  readonly contextSize?: number
  readonly reasoningLevels?: readonly ReasoningLevel[]
}

export function defaultModel(options: DefaultModelOptions): InstanceModel {
  const { apiKey } = options
  const port = openResponsesModel({
    baseUrl: options.baseUrl,
    model: options.model,
    contextSize: options.contextSize ?? 128_000,
    reasoningLevels: options.reasoningLevels ?? ['off', 'low', 'medium', 'high'],
    // Some runtimes give `fetch` extra members; the adapter only calls it.
    fetch: ((input: string | URL | Request, init?: RequestInit) => {
      const headers = new Headers(init?.headers)
      if (apiKey) headers.set('authorization', `Bearer ${apiKey}`)
      return fetch(input, { ...init, headers })
    }) as typeof fetch,
  })
  return { id: options.model, port }
}
