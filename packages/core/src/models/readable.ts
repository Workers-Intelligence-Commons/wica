// What a model reads of the files a request holds (ADR 0092). An API that does not take a kind of
// file would refuse the whole request, or receive its bytes as text, which costs what a long book
// costs and says nothing: such a file is told in words instead.

import type {
  ModelFailure,
  ModelPort,
  ModelRequest,
  Part,
} from '@workers-intelligence-commons/harness'
import type { ModelInfo } from '@workers-intelligence-commons/multi-provider'
import { Effect, Stream } from 'effect'

type FilePart = Extract<Part, { type: 'file' }>

/** The images every provider takes. */
const IMAGE = /^image\/(?:png|jpeg|gif|webp)$/u
/** The APIs that receive a PDF inside the request. */
const TAKE_PDF: readonly ModelInfo['api'][] = ['anthropic-messages', 'gemini']

const takes = (api: ModelInfo['api'], { mediaType }: FilePart) =>
  IMAGE.test(mediaType) ||
  (mediaType === 'application/pdf' && TAKE_PDF.includes(api)) ||
  (api === 'gemini' && /^(?:audio|video)\//u.test(mediaType))

/** What a provider answers to a request that holds something its model does not read. */
const REFUSED: readonly (number | undefined)[] = [400, 404, 415, 422]

const isGiven = (part: Part): part is FilePart =>
  part.type === 'file' && part.uri.startsWith('data:')

const unread = ({ mediaType }: FilePart): Part => ({
  type: 'text',
  text: `[A file of type ${mediaType} is here, which the model you run on cannot open. Say so when an answer needs it, rather than guessing what it holds.]`,
})

/** `request` with words in place of the files `leaves` names, and whether it still holds others. */
function told(request: ModelRequest, leaves: (part: FilePart) => boolean) {
  let given = false
  const of = (part: Part): Part => {
    if (!isGiven(part)) return part
    if (leaves(part)) return unread(part)
    given = true
    return part
  }
  const view = request.view.map((entry) =>
    'output' in entry
      ? { ...entry, output: entry.output.map(of) }
      : 'parts' in entry
        ? { ...entry, parts: entry.parts.map(of) }
        : entry,
  )
  return { request: { ...request, view }, given }
}

/**
 * `port`, given only the files its API takes. A model that reads no image refuses the request, and
 * would refuse every one after it, since the conversation keeps the image: the request then goes
 * once more, with words in its place.
 */
export function readable(port: ModelPort, api: ModelInfo['api']): ModelPort {
  return {
    ...port,
    stream: (asked) => {
      const { request, given } = told(asked, (part) => !takes(api, part))
      const first = port.stream(request)
      if (!given) return first
      let begun = false
      return first.pipe(
        Stream.tap(() => {
          begun = true
          return Effect.void
        }),
        Stream.catch((failure: ModelFailure) =>
          !begun && failure._tag === 'ModelFailed' && REFUSED.includes(failure.status)
            ? port.stream(told(asked, () => true).request)
            : Stream.fail(failure),
        ),
      )
    },
  }
}
