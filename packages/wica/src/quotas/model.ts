import {
  AdapterCrashed,
  ModelFailed,
  type ModelPort,
  type ModelRequest,
  type ModelUsage,
  type ReasoningLevel,
} from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'
import type { Result } from '../result.ts'
import type { QuotaFailure, QuotaPath, Quotas, StorageUnavailable } from './port.ts'

/** What a model's tokens cost, per million tokens of each kind, in the unit the caps count. */
export type TokenPrices = {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
  /** Multiplies the cost of a request made at this reasoning level; 1 when absent. */
  readonly reasoning?: Partial<Record<ReasoningLevel, number>>
}

/** The cost of a response from the tokens its model reported. */
export const tokenCost =
  (prices: TokenPrices) =>
  (usage: ModelUsage, request: ModelRequest): number => {
    const factor =
      request.reasoning === undefined ? 1 : (prices.reasoning?.[request.reasoning] ?? 1)
    const tokens =
      usage.input * prices.input +
      usage.output * prices.output +
      usage.cacheRead * prices.cacheRead +
      usage.cacheWrite * prices.cacheWrite
    return (tokens * factor) / 1_000_000
  }

export type QuotaGuard = {
  readonly quotas: Quotas
  /** The node that pays for the conversation's calls, such as its agent. */
  readonly pathOf: (conversationId: string) => Promise<Result<QuotaPath, StorageUnavailable>>
  readonly cost: (usage: ModelUsage, request: ModelRequest) => number
  readonly now: () => Date
  /**
   * Receives the cost of a response that went through but could not be recorded. The response
   * still reaches the harness, whose journal keeps its usage.
   */
  readonly unrecorded: (failure: QuotaFailure, path: QuotaPath, amount: number) => void
}

/**
 * The model the harness receives on a server with quotas. Before each call it checks every level
 * above the conversation, and fails with `ModelFailed` coded `quota_exceeded` when one has no
 * room left. It then records the cost of the usage the model reports at every level.
 */
export function quotaModel(model: ModelPort, guard: QuotaGuard): ModelPort {
  return {
    contextSize: model.contextSize,
    reasoningLevels: model.reasoningLevels,
    stream: (request) =>
      Stream.unwrap(
        Effect.gen(function* () {
          const found = yield* Effect.tryPromise({
            try: () => guard.pathOf(request.conversationId),
            catch: (cause) => new AdapterCrashed({ port: 'model', cause }),
          })
          // Without the node that pays, the call does not pass.
          if (!found.ok) return Stream.fail(refusal(found.failure))
          const path = found.value
          const room = yield* Effect.promise(() => guard.quotas.check(path, guard.now()))
          if (!room.ok) return Stream.fail(refusal(room.failure))
          return model.stream(request).pipe(
            Stream.tap((event) =>
              event.type === 'usage'
                ? Effect.promise(async () => {
                    const amount = guard.cost(event.usage, request)
                    const recorded = await guard.quotas.record(path, amount, guard.now())
                    if (!recorded.ok) guard.unrecorded(recorded.failure, path, amount)
                  })
                : Effect.void,
            ),
          )
        }),
      ),
  }
}

function refusal(failure: QuotaFailure): ModelFailed | AdapterCrashed {
  switch (failure._tag) {
    case 'QuotaExceeded':
      return new ModelFailed({
        message: 'the usage quota is spent for this period',
        retryable: false,
        code: 'quota_exceeded',
      })
    // Without knowing the room left, the call does not pass.
    case 'StorageUnavailable':
      return new ModelFailed({
        message: 'the usage quota could not be checked',
        retryable: true,
        code: 'quota_unavailable',
      })
    // A path `pathOf` built wrong is a defect of Wica.
    default:
      return new AdapterCrashed({ port: 'model', cause: failure })
  }
}
