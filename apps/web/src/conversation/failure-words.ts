// What a person reads when a model call failed (the wica-interface skill, "Words"). Providers
// write their errors for programmers, as a status and a body of JSON ("429 {"type":"error",…}"),
// and the harness has its own ("the model adapter crashed"). The conversation says in one plain
// sentence what happened and what the person can do; the provider's own words stay one click
// away, for whoever wants them.

export type FailureWords = {
  /** One sentence in daily words: what happened, and what to do. */
  readonly text: string
  /** The error as the provider or the harness wrote it, `null` when it says nothing more. */
  readonly detail: string | null
}

/** Each kind of failure: how to recognise it in the error, and what to say. */
const KINDS: readonly { readonly match: RegExp; readonly text: string }[] = [
  {
    match:
      /\b40[13]\b|authentication|unauthori[sz]ed|invalid[ _-]?(?:x-)?api[ _-]?key|incorrect api key|api key not valid|permission[ _-]denied/iu,
    text: 'The provider refused the key. Check it in Settings, under Models.',
  },
  {
    match:
      /context[ _-]?length|context window|maximum context|prompt is too long|too many tokens/iu,
    text: 'The conversation is now too long for this model. Start a new conversation, or pick a model that reads more.',
  },
  {
    match:
      /\b429\b|rate[ _-]?limit|too many requests|quota|insufficient[ _-]credit|credit balance/iu,
    text: 'The provider asks to slow down, or the credit ran out. Wait a moment, then resume.',
  },
  {
    match:
      /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|connection error|network error|timed? ?out|socket hang up/iu,
    text: 'Wica could not reach the provider. Check the connection, then resume.',
  },
  {
    match: /\b5\d\d\b|overloaded|unavailable|internal server error|bad gateway/iu,
    text: 'The provider is busy or down for now. Resume in a moment.',
  },
  {
    match: /\b404\b|model[ _-]not[ _-]found|does not exist|unknown model/iu,
    text: 'The provider does not offer this model any more. Pick another one in the composer.',
  },
  {
    match: /content[ _-]?filter|safety|blocked|refus/iu,
    text: 'The provider refused to answer this message.',
  },
  {
    match: /adapter crashed/iu,
    text: 'Something went wrong inside Wica. Resume to try again.',
  },
]

const FALLBACK = 'The model could not answer. Resume to try again.'

/** What the conversation says about the model failure `error`, as the journal keeps it. */
export function failureWords(error: string): FailureWords {
  const raw = error.trim()
  const kind = KINDS.find((k) => k.match.test(raw))
  return { text: kind?.text ?? FALLBACK, detail: raw === '' ? null : raw }
}
