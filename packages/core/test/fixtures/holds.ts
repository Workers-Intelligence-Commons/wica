import { type ModelPort } from '@workers-intelligence-commons/harness'
import { Stream } from 'effect'

/**
 * A message, or what a call gives, whose answer begins, then never goes on, as with a provider that
 * still writes.
 */
export const HOLDS = 'The model stays on its first words here.'

/** What had come of that answer. */
export const BEGUN = 'Half an answer'

/** `model`, whose answer to `HOLDS` stays unfinished until someone stops it. */
export const holding = (model: ModelPort): ModelPort => ({
  ...model,
  stream: (request) => {
    const last = request.view.findLast(
      ({ kind }) =>
        kind === 'message' ||
        kind === 'agent_message' ||
        kind === 'tool_result' ||
        kind === 'tool_outcome',
    )
    return JSON.stringify(last ?? '').includes(HOLDS)
      ? Stream.concat(Stream.make({ type: 'text_delta', text: BEGUN }), Stream.never)
      : model.stream(request)
  },
})
