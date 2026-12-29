// The contract of the ledger of spending (ADR 0088): one row for each call that is paid for, written
// before the call at the most it can cost. Every total and every limit is a sum of these rows.

import type { ModelPort, ModelRequest } from '@workers-intelligence-commons/harness'
import type { Conversation } from '../agents/port.ts'
import type { Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import type { Line } from './line.ts'
export type { Line } from './line.ts'
export { calledModel } from './calls.ts'

/** Amounts are whole billionths of a dollar, so that a sum of any number of them is exact. */
export const NANO = 1_000_000_000
/** Dollars as the ledger counts them, never less than what they are. */
export const nano = (dollars: number): number => Math.ceil(dollars * NANO - 1e-6)
export const dollars = (amount: number): number => amount / NANO

/**
 * What a call was: an amount of money, tokens included in a subscription, which cost nothing more, or
 * a call whose price nobody knows, which is never said to cost nothing.
 */
export type SpendingKind = 'amount' | 'subscription' | 'unknown'

/** What a call was for, which stays once the room it was for is gone. */
export const USES = ['wicamarade', 'question', 'house', 'newcomer', 'trial', 'voice'] as const
export type Use = (typeof USES)[number]

export type Tokens = {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
}
export const NO_TOKENS: Tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }

/** Who and what a call is for, which whoever pays reads later. */
export type SpentFor = {
  /** The person it counts for, in what each one spent of a key. */
  readonly personId: string | null
  readonly askedBy: string | null
  readonly roomId: string | null
  /** The Wicamarade whose budget it takes from: the one that made it, up to the first (ADR 0057). */
  readonly budgetId: string | null
  readonly usedFor: Use
}

/** A call about to be made, at the most it can cost. */
export type Held = SpentFor & {
  readonly id: string
  readonly at: Date
  readonly payer: Owner
  readonly bankId: string | null
  readonly provider: string
  /** The model as the agents name it, `<provider>/<model>`. */
  readonly model: string
  readonly kind: SpendingKind
  readonly amount: number
}

/**
 * How long a call may hold its place. A row held longer is one whose process ended before it could
 * say what the call cost, and is read as an estimate.
 */
export const HELD_MS = 60 * 60_000

/** Rows of the ledger: those of a payer, and among them those of a person, a budget or a bank. */
export type Scope = {
  readonly payer?: Owner
  readonly personId?: string
  readonly budgetId?: string
  readonly bankId?: string
}

/** What a sum of the ledger may not pass. */
export type Guard = {
  readonly scope: Scope
  /** Only the rows from then on count; all of them when absent. */
  readonly since?: Date
  readonly limit: number
}

/** What some calls took: money that is spent, and the places of calls under way, which may cost less. */
export type Taken = { readonly spent: number; readonly held: number }

export type StorageUnavailable = { readonly _tag: 'StorageUnavailable'; readonly cause: unknown }

/** Rows summed together: what they share, and what they add up to. */
export type SpendingSum = Tokens & {
  readonly provider: string
  readonly model: string
  readonly kind: SpendingKind
  readonly usedFor: Use
  readonly personId: string | null
  readonly roomId: string | null
  /** The first day of the days asked for is 0. */
  readonly day: number
  readonly amount: number
  readonly calls: number
  /** How many of the calls are counted at an estimate. */
  readonly estimates: number
  /** What the voice is counted in (ADR 0103): seconds of recording and characters said. */
  readonly seconds: number
  readonly characters: number
}

/** The moments at which each day begins, as many as there are days, then the end of the last one. A day is of 24 hours, save where the clocks change. */
export type Days = readonly Date[]

export interface SpendingStore {
  /**
   * Writes the row if every guard has room for it, and if its bank, when it names one, is there and
   * has room for it, as one step: calls made at the same instant never pass a limit together.
   */
  hold(
    held: Held,
    guards: readonly Guard[],
  ): Promise<Result<void, StorageUnavailable | { readonly _tag: 'NoRoom' }>>
  /** Says what a held call cost. A row that is no longer held stays as it is. */
  settle(
    id: string,
    cost: {
      readonly amount: number
      readonly tokens: Tokens
      /** Of a call of the voice, which has no token (ADR 0103). */
      readonly seconds?: number
      readonly characters?: number
      readonly estimate?: true
    },
  ): Promise<Result<void, StorageUnavailable>>
  /** Forgets a held call that never reached its provider. */
  release(id: string): Promise<Result<void, StorageUnavailable>>
  /** The people whose calls are under way on the keys of this payer. */
  underWay(payer: Owner): Promise<Result<readonly string[], StorageUnavailable>>
  /** What each of the scopes adds up to: the guards count what was spent and what is held. */
  taken(
    scopes: readonly Omit<Guard, 'limit'>[],
    now: Date,
  ): Promise<Result<readonly Taken[], StorageUnavailable>>
  /** What was spent on each of the days, by what the rows share; calls under way are left out. */
  sums(
    scope: Scope,
    days: Days,
    now: Date,
  ): Promise<Result<readonly SpendingSum[], StorageUnavailable>>
  /** The totals kept before each call had a row, for a payer; `null` when there are none. */
  earlier(
    scope: Pick<Scope, 'payer' | 'personId'>,
  ): Promise<Result<number | null, StorageUnavailable>>
}

/** What a call to a model needs to be counted. */
export type PaidCall = {
  readonly agent: Conversation
  readonly payer: Owner
  readonly bankId: string | null
  readonly provider: string
  readonly model: string
  /** In dollars per million tokens; `null` when nobody gave them. */
  readonly prices: Tokens | null
  /** The prompts for which every price is multiplied, where the provider asks more for long ones. */
  readonly longPrompt?: { readonly over: number; readonly times: number }
  readonly subscription: boolean
  readonly contextSize: number
  /** The longest reply the model writes, when it is known. */
  readonly maxOutput?: number
  /** Whether the model may think without a word of it in its reply. */
  readonly thinksApart?: boolean
  /** How many times a call the provider refused for now is made again; none when absent. */
  readonly retries?: number
  /** Who can say the price of the model, for the person who is refused without it. */
  readonly pricedBy: string
}

/** The one way to call a model that is paid for: it writes the row, then makes the call. */
export type Meter = (
  call: PaidCall,
  /** The model, whose request goes through `line`, and which writes at most so many tokens when a number is given. */
  port: (line: Line, maxOutputTokens?: number) => ModelPort,
) => (request: ModelRequest) => ReturnType<ModelPort['stream']>
