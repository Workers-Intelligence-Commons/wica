// What a person reads when a model call failed (the wica-interface skill, "Words"). Providers
// write their errors for programmers, as a status and a body of JSON ("429 {"type":"error",…}"),
// and the harness has its own ("the model adapter crashed"). The conversation says in one plain
// sentence what happened and what the person can do; the provider's own words stay one click
// away, for whoever wants them.

import { SPENDING_STOPS } from '@workers-intelligence-commons/wica-client/api'
import { dates, upperFirst } from '../language/format.ts'
import { say } from '../language/i18n.ts'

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
  /** What the texts name it: `failures:model_…` says what happened, `failures:todo_…` what to do. */
  readonly says:
    | 'keyRefused'
    | 'tooLong'
    | 'slowDown'
    | 'unreached'
    | 'busy'
    | 'modelGone'
    | 'blocked'
    | 'crashed'
  readonly fix: FailureFix
}

/** Each kind of failure: how to recognise it in the error, and what to say. */
const KINDS: readonly Kind[] = [
  {
    match:
      /\b40[13]\b|authentication|unauthori[sz]ed|invalid[ _-]?(?:x-)?api[ _-]?key|incorrect api key|api key not valid|permission[ _-]denied/iu,
    says: 'keyRefused',
    fix: 'settings',
  },
  {
    match:
      /context[ _-]?length|context window|maximum context|prompt is too long|too many tokens/iu,
    says: 'tooLong',
    fix: 'none',
  },
  {
    match:
      /\b429\b|rate[ _-]?limit|too many requests|quota|insufficient[ _-]credit|credit balance/iu,
    says: 'slowDown',
    fix: 'resume',
  },
  {
    match:
      /fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|connection error|network error|timed? ?out|socket hang up/iu,
    says: 'unreached',
    fix: 'resume',
  },
  {
    match: /\b5\d\d\b|overloaded|unavailable|internal server error|bad gateway/iu,
    says: 'busy',
    fix: 'resume',
  },
  {
    match: /\b404\b|model[ _-]not[ _-]found|does not exist|unknown model/iu,
    says: 'modelGone',
    fix: 'none',
  },
  {
    match: /content[ _-]?filter|safety|blocked|refus/iu,
    says: 'blocked',
    fix: 'none',
  },
  {
    match: /adapter crashed/iu,
    says: 'crashed',
    fix: 'resume',
  },
]

/** The day the limits of a month start again, which they do for everyone at once. */
const nextMonth = (now = new Date()) =>
  dayOfMonth(new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)))
const dayOfMonth = dates({ day: 'numeric', month: 'long' })

/** A call Wica refused before it left, because of what it may spend (ADR 0088, 0089). */
function spendingWords(raw: string, payer?: string): Omit<FailureWords, 'detail'> | null {
  switch (raw) {
    case SPENDING_STOPS.quota:
      return {
        text: say('failures:stop_quota'),
        todo: say('failures:startsAgain', {
          day: nextMonth(),
          who: upperFirst(payer ?? say('failures:whoeverSetIt')),
        }),
        fix: 'credit',
      }
    case SPENDING_STOPS.bankEmpty:
    case SPENDING_STOPS.bankLow:
    case SPENDING_STOPS.bankLimit:
      return {
        text: stopWords(raw),
        todo: say('failures:wasAsked', {
          who: upperFirst(payer ?? say('failures:whoeverKeepsIt')),
        }),
        fix: 'credit',
      }
    case SPENDING_STOPS.bankBusy:
    case SPENDING_STOPS.quotaBusy:
      return { text: stopWords(raw), todo: say('failures:todo_busy'), fix: 'resume' }
    case SPENDING_STOPS.bankClosed:
    case SPENDING_STOPS.takenAway:
      return {
        text: stopWords(raw),
        todo:
          payer === undefined
            ? say('failures:chooseOrAskKeeper')
            : say('failures:chooseOrAsk', { who: payer }),
        fix: 'payer',
      }
  }
  // These already say what happened and who can act on it.
  const unpriced =
    /^Nobody told Wica what (.*) costs, so it cannot be held to a limit\. ?(.*)$/su.exec(raw)
  if (unpriced !== null)
    return {
      text: say('failures:unpriced', {
        model: unpriced[1]!,
        who: pricedBy(unpriced[2]!),
      }).trimEnd(),
      todo: '',
      fix: 'price',
    }
  const only = /^The bank (.*) pays only for models of (.*)\. Choose one of them\.$/su.exec(raw)
  if (only !== null)
    return {
      text: say('failures:bankOnlyFor', { bank: only[1]!, provider: only[2]! }),
      todo: '',
      fix: 'resume',
    }
  const gone = /^The (.*) key behind the bank (.*) is gone\.$/su.exec(raw)
  if (gone !== null)
    return {
      text: say('failures:bankKeyGone', { provider: gone[1]!, bank: gone[2]! }),
      todo: say('failures:paysAgain'),
      fix: 'resume',
    }
  return null
}

type Stop = keyof typeof SPENDING_STOPS
/** What a call Wica refused says, in the language shown. */
const stopWords = (raw: (typeof SPENDING_STOPS)[Stop]): string => {
  const stop = (Object.keys(SPENDING_STOPS) as Stop[]).find((name) => SPENDING_STOPS[name] === raw)
  return stop === undefined ? raw : say(`failures:stop_${stop}`)
}

/** Who can give the price of a model, as the refusal of its call says it. */
function pricedBy(said: string): string {
  // no translation: the words the refusal is written with.
  if (said.startsWith('Whoever it belongs to')) return say('failures:pricedByOwner')
  // no translation: the words the refusal is written with.
  if (said.startsWith('Whoever runs')) return say('failures:pricedByOrganization')
  // no translation: the words the refusal is written with.
  return said.startsWith('An administrator') ? say('failures:pricedByWica') : said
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
      text: say('failures:model_none'),
      todo: say('failures:todo_crashed'),
      fix: 'resume',
      detail,
    }
  return {
    text: say(`failures:model_${kind.says}`, {
      provider: provider ?? say('failures:theProvider'),
      within: provider ?? say('failures:theProviderWithin'),
    }),
    todo: say(`failures:todo_${kind.says}`),
    fix: kind.fix,
    detail,
  }
}
