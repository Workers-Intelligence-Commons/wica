// The one place where a model of a provider is made ready to be called (ADR 0088). It takes the line
// the meter opened for the call, so no call leaves without a row that waits for it: a rule on the
// dependencies keeps every other file from the adapter, and from opening a line. The search by
// meaning has its own place, `platform/search.ts`.

import type { ModelPort } from '@workers-intelligence-commons/harness'
import {
  multiProviderModel,
  type MultiProviderModelOptions,
  type ModelRefused,
} from '@workers-intelligence-commons/multi-provider'
import type { Line } from './line.ts'

export type CalledModelOptions = Omit<MultiProviderModelOptions, 'fetch' | 'retries'> & {
  readonly fetch: typeof fetch
}

/** The model of one call. The meter makes a call again itself, each time with a row of its own. */
export const calledModel = (line: Line, options: CalledModelOptions): ModelPort | ModelRefused =>
  multiProviderModel({ ...options, fetch: line.through(options.fetch), retries: 0 })
