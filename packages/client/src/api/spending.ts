// What was spent on models and what others may spend, as the API and its programs say it (ADR 0088,
// 0089). Amounts are in US dollars, and the key of a bank is in none of these.

import type { PersonView } from './people.ts'

/** What some calls add up to. A subscription and an unknown price are never in `spent`. */
export type SpentView = {
  /** Money really spent. */
  readonly spent: number
  readonly tokens: number
  readonly calls: number
  /** Calls whose price nobody knows. */
  readonly unknown: number
  /** Calls counted at an estimate, because nobody said what they used. */
  readonly estimates: number
  /** Of the voice, which has no token (ADR 0103); left out for none. */
  readonly seconds?: number
  readonly characters?: number
}

/** One day in the time zone asked for, as `2026-12-29`; a day without a call is left out. */
export type SpentDayView = SpentView & { readonly day: string }

export type SpentOnView = SpentView & { readonly days: readonly SpentDayView[] }

/** What a key was used for: a Wicamarade of the person, or a kind of work. */
export type SpentUse =
  | 'wicamarade'
  | 'question'
  | 'house'
  | 'newcomer'
  | 'trial'
  | 'voice'
  /** Wicamarades that no longer exist. */
  | 'erased'
  /** What others asked with their own, through a bank or an access they were given. */
  | 'others'

/** One key, or one subscription, with what it was used for. */
export type KeySpendingView = SpentOnView & {
  /** `<provider>`, or `<provider>:subscription`. */
  readonly id: string
  readonly provider: { readonly id: string; readonly name: string; readonly logo: string | null }
  readonly subscription: boolean
  /** Whether it is still connected. */
  readonly connected: boolean
  readonly models: readonly (SpentOnView & { readonly model: string })[]
  readonly uses: readonly (SpentOnView & {
    /** The Wicamarade, or the kind of work. */
    readonly id: string
    readonly use: SpentUse
    readonly name: string | null
  })[]
  /** Whom it was spent for, when there are several; someone erased has no identifier. */
  readonly people: readonly (SpentOnView & {
    readonly id: string | null
    readonly name: string | null
  })[]
}

/** A limit that holds for what the person spends, set by whoever the key belongs to. */
export type SpendingLimitView = {
  /** Whose limit: this Wica's, an organization's, or a bank's. */
  readonly kind: 'instance' | 'organization' | 'bank'
  readonly id: string | null
  readonly name: string
  /** Whether it is the part of the person, rather than what everyone may spend together. */
  readonly own: boolean
  readonly spent: number
  readonly limit: number
  /** An ISO 8601 date: when it starts again; `null` for a bank, whose owner adds credit. */
  readonly again: string | null
}

/**
 * What the keys of a person, of an organization or of this Wica spent. `spent` and `unknown` are of
 * the month under way whatever the days asked for, which the keys count.
 */
export type OwnSpendingView = {
  /** An ISO 8601 date: when the month began in the time zone asked for. */
  readonly since: string
  readonly spent: number
  readonly unknown: number
  /** The first and the last of the days the keys count. */
  readonly from: string
  readonly to: string
  readonly keys: readonly KeySpendingView[]
  /** What was counted before each call was kept, where keys were mixed; `null` for nothing. */
  readonly earlier: number | null
  readonly limits: readonly SpendingLimitView[]
}

/** The credit left behind a key; `null` where its provider does not tell it to such a key. */
export type KeyCreditView = {
  readonly left: number | null
  /** Whether it is what this key may still spend, or what the whole account has. */
  readonly of: 'key' | 'account' | null
}

/** Someone who waits for credit on a bank, and what one click would add. */
export type CreditAskView = {
  readonly person: string
  readonly since: string
  /** What to put in the bank for them to go on; 0 when it has enough. */
  readonly credit: number
  /** What to add to their own limit; 0 when it is not what stops them. */
  readonly more: number
}

/** A bank as the one whose key pays sees it. */
export type BankView = {
  readonly id: string
  readonly name: string
  readonly provider: { readonly id: string; readonly name: string; readonly logo: string | null }
  /** Whether the key it is on is still there. */
  readonly works: boolean
  /** Everything put in it, what was spent of it, and what is left. */
  readonly amount: number
  readonly spent: number
  readonly left: number
  /** What replies under way may take of what is left. */
  readonly held: number
  readonly perPerson: number | null
  /** What was put in it last. */
  readonly step: number
  readonly since: string
  readonly asks: readonly CreditAskView[]
}

/** A bank someone lets the person spend from. */
export type LentBankView = {
  readonly id: string
  readonly name: string
  readonly owner: string
  readonly provider: { readonly id: string; readonly name: string; readonly logo: string | null }
  /** What the person may still spend of it. */
  readonly left: number
  /** They wait for credit. */
  readonly asked: boolean
}

export type BanksView = {
  readonly banks: readonly BankView[]
  readonly lent: readonly LentBankView[]
  /** The keys of the person a bank can be on. */
  readonly keys: readonly {
    readonly id: string
    readonly name: string
    readonly logo: string | null
  }[]
  /** The people named here. */
  readonly people: readonly PersonView[]
}

/** A bank with who spent from it; what they wrote is never said. */
export type BankPageView = BankView & {
  readonly spenders: readonly {
    /** `null` for someone who was erased. */
    readonly person: string | null
    readonly spent: number
    readonly calls: number
    /** What was added to the limit of each person for this one. */
    readonly extra: number
  }[]
  readonly people: readonly PersonView[]
}

/** What pays for a Wicamarade or a question of the person. */
export type PayerView = {
  /** `null` for the key of the person. */
  readonly bank: { readonly id: string; readonly name: string; readonly left: number } | null
  /** A bank was chosen, and is gone: nothing pays until another choice. */
  readonly gone: boolean
}

export type NewBankBody = {
  readonly name: string
  readonly provider: string
  readonly amount: number
  readonly perPerson?: number | null
}

/** Why a call was refused before it left, as a conversation keeps it; a page adds what to do. */
export const SPENDING_STOPS = {
  quota: 'The spending limit of this month is reached.',
  bankEmpty: 'The bank that pays for this is empty.',
  bankLow: 'The bank that pays for this has too little left to go on.',
  bankBusy: 'Other replies hold what is left in the bank until they end.',
  quotaBusy: 'Other replies hold what is left of the spending limit until they end.',
  bankLimit: 'You spent what the bank lets each person spend.',
  bankClosed: 'The bank that paid for this is closed.',
  takenAway: 'What paid for this was taken away while it was written.',
} as const
