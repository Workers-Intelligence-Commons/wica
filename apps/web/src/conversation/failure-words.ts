// What a person reads when a model call failed (the wica-interface skill, "Words"). Providers
// write their errors for programmers, as a status and a body of JSON ("429 {"type":"error",…}"),
// and the harness has its own ("the model adapter crashed"). The conversation says in one plain
// sentence what happened and what the person can do; the provider's own words stay one click
// away, for whoever wants them.

import { SPENDING_STOPS } from '@workers-intelligence-commons/wica-client/api'

/**
 * The one action that fixes a failure: fixing the key in Settings, giving a model its price, credit
 * someone adds, choosing what else pays, resuming once the provider is back, or nothing Wica can
 * offer, such as a conversation too long for its model.
 */
export type FailureFix = 'settings' | 'price' | 'credit' | 'payer' | 'resume' | 'none'

export type FailureWords = {
  /** One sentence in daily words: what happened. */
  readonly text: string
  /** One sentence in daily words: what the person can do now. */
  readonly todo: string
  readonly fix: FailureFix
  /** The error as the provider or the harness wrote it, `null` when it says nothing more. */
  readonly detail: string | null
}

type Kind = {
  readonly match: RegExp
  readonly text: (provider: string) => string
  readonly todo: string
  readonly fix: FailureFix
}

/** Each kind of failure: how to recognise it in the error, and what to say. */
const KINDS: readonly Kind[] = [
  {
    match:
      /\b40[13]\b|authentication|unauthori[sz]ed|invalid[ _-]?(?:x-)?api[ _-]?key|incorrect api key|api key not valid|permission[ _-]denied/iu,
    text: (provider) => `${provider} refused the key.`,
    todo: 'Fix the key in Settings, then resume.',
    fix: 'settings',
  },
  {
    match:
      /context[ _-]?length|context window|maximum context|prompt is too long|too many tokens/iu,
    text: () => 'The conversation is now too long for this model.',
    todo: 'Start a new conversation, or pick a model that reads more.',
    fix: 'none',
  },
  {
    match:
      /\b429\b|rate[ _-]?limit|too many requests|quota|insufficient[ _-]credit|credit balance/iu,
    text: (provider) => `${provider} asks to slow down, or the credit ran out.`,
    todo: 'Wait a moment, then resume.',
    fix: 'resume',
  },
  {
    match:
      /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|connection error|network error|timed? ?out|socket hang up/iu,
    text: (provider) =>
      `Wica could not reach ${provider === THE_PROVIDER ? 'the provider' : provider}.`,
    todo: 'Check the connection, then resume.',
    fix: 'resume',
  },
  {
    match: /\b5\d\d\b|overloaded|unavailable|internal server error|bad gateway/iu,
    text: (provider) => `${provider} is busy or down for now.`,
    todo: 'Resume in a moment.',
    fix: 'resume',
  },
  {
    match: /\b404\b|model[ _-]not[ _-]found|does not exist|unknown model/iu,
    text: (provider) => `${provider} does not offer this model any more.`,
    todo: 'Pick another model in the composer.',
    fix: 'none',
  },
  {
    match: /content[ _-]?filter|safety|blocked|refus/iu,
    text: (provider) => `${provider} refused to answer this message.`,
    todo: 'Write it another way.',
    fix: 'none',
  },
  {
    match: /adapter crashed/iu,
    text: () => 'Something went wrong inside Wica.',
    todo: 'Resume to try again.',
    fix: 'resume',
  },
]

const THE_PROVIDER = 'The provider'

/** The day the limits of a month start again, which they do for everyone at once. */
const nextMonth = (now = new Date()) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
  })

/** A call Wica refused before it left, because of what it may spend (ADR 0088, 0089). */
function spendingWords(raw: string, payer?: string): Omit<FailureWords, 'detail'> | null {
  switch (raw) {
    case SPENDING_STOPS.quota:
      return {
        text: raw,
        todo: `It starts again on ${nextMonth()}. ${payer ?? 'Whoever set it'} can raise it before, then resume.`,
        fix: 'credit',
      }
    case SPENDING_STOPS.bankEmpty:
    case SPENDING_STOPS.bankLow:
    case SPENDING_STOPS.bankLimit:
      return {
        text: raw,
        todo: `${payer ?? 'Whoever keeps it'} was asked for more, and this goes on by itself once they add some.`,
        fix: 'credit',
      }
    case SPENDING_STOPS.bankBusy:
    case SPENDING_STOPS.quotaBusy:
      return { text: raw, todo: 'Resume in a moment.', fix: 'resume' }
    case SPENDING_STOPS.bankClosed:
    case SPENDING_STOPS.takenAway:
      return {
        text: raw,
        todo: `Choose what pays now, or ask ${payer ?? 'whoever kept it'}.`,
        fix: 'payer',
      }
  }
  // These already say what happened and who can act on it.
  if (raw.startsWith('Nobody told Wica what ')) return { text: raw, todo: '', fix: 'price' }
  if (/^The bank .* pays only for models of /u.test(raw))
    return { text: raw, todo: '', fix: 'resume' }
  if (/ key behind the bank .* is gone\.$/u.test(raw))
    return {
      text: raw,
      todo: 'It pays again once whoever keeps it connects the key, then resume.',
      fix: 'resume',
    }
  return null
}

/**
 * What the conversation says about the model failure `error`, as the journal keeps it.
 * `provider` is the name of the model's provider, such as "Anthropic", when the page knows it, and
 * `payer` whoever can add credit or raise the limit, such as "@ada".
 */
export function failureWords(error: string, provider?: string, payer?: string): FailureWords {
  const raw = error.trim()
  const stopped = spendingWords(raw, payer)
  if (stopped !== null) return { ...stopped, detail: null }
  const kind = KINDS.find((k) => k.match.test(raw))
  const detail = raw === '' ? null : raw
  if (kind === undefined)
    return {
      text: 'The model could not answer.',
      todo: 'Resume to try again.',
      fix: 'resume',
      detail,
    }
  return { text: kind.text(provider ?? THE_PROVIDER), todo: kind.todo, fix: kind.fix, detail }
}
