// How much the model thinks for a message that a program sent. The harness reads the level from the
// person's own messages only, so the one a program chose is read from the source its message keeps.

import {
  type Item,
  type ModelPort,
  REASONING_LEVELS,
  type ReasoningLevel,
} from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'
import { wakeSourceOf } from './wakes.ts'

const rank = (level: ReasoningLevel) => REASONING_LEVELS.indexOf(level)

/** The supported level closest to the chosen one, the lower one on a tie, as the harness does. */
function closest(chosen: ReasoningLevel, supported: readonly ReasoningLevel[]) {
  const distance = (level: ReasoningLevel) => Math.abs(rank(level) - rank(chosen))
  return supported.toSorted((a, b) => distance(a) - distance(b) || rank(a) - rank(b))[0]
}

/**
 * The program's message that came after the last one of the person, when there is one: the level
 * of its source holds until the next message, as the person's does.
 */
function programMessage(items: readonly Item[]) {
  const last = items.findLast(
    (item) =>
      item.kind === 'message' ||
      (item.kind === 'agent_message' && wakeSourceOf(item)?.kind === 'program'),
  )
  const source = last?.kind === 'agent_message' ? wakeSourceOf(last) : undefined
  return source?.kind === 'program' ? source : undefined
}

/** `model`, thinking as much as the last sender chose when that sender is a program. */
export function withSenderReasoning(
  model: ModelPort,
  journal: () => Promise<readonly Item[]>,
): ModelPort {
  return {
    ...model,
    stream: (request) =>
      Stream.unwrap(
        // A conversation that cannot be read leaves the level the harness chose.
        Effect.promise(() => journal().catch((): readonly Item[] => [])).pipe(
          Effect.map((items) => {
            const program = programMessage(items)
            if (program === undefined) return model.stream(request)
            const { reasoning: _person, ...rest } = request
            const level =
              program.reasoning === undefined
                ? undefined
                : closest(program.reasoning, model.reasoningLevels)
            return model.stream(level === undefined ? rest : { ...rest, reasoning: level })
          }),
        ),
      ),
  }
}

/**
 * `model`, thinking at `level` when the request names no level, as for a message that chose none:
 * the level that goes with the model the conversation uses (ADR 0065), mapped to the closest one
 * the model takes. `null` leaves the request as it is.
 */
export function withDefaultReasoning(model: ModelPort, level: ReasoningLevel | null): ModelPort {
  if (level === null || model.reasoningLevels.length === 0) return model
  const closestLevel = closest(level, model.reasoningLevels)
  return {
    ...model,
    stream: (request) =>
      model.stream(
        request.reasoning === undefined && closestLevel !== undefined
          ? { ...request, reasoning: closestLevel }
          : request,
      ),
  }
}
