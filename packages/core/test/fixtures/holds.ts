import { type ModelPort } from '@workers-intelligence-commons/harness'
import { Stream } from 'effect'

/** A message whose answer begins, then never goes on, as with a provider that still writes. */
export const HOLDS = 'The model stays on its first words here.'

/** What had come of that answer. */
export const BEGUN = 'Half an answer'

/** `model`, whose answer to `HOLDS` stays unfinished until someone stops it. */
export const holding = (model: ModelPort): ModelPort => ({
  ...model,
  stream: (request) => {
    const last = request.view.findLast((it) => it.kind === 'message' || it.kind === 'agent_message')
    return JSON.stringify(last ?? '').includes(HOLDS)
      ? Stream.concat(Stream.make({ type: 'text_delta', text: BEGUN }), Stream.never)
      : model.stream(request)
  },
})
