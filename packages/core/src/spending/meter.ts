// The meter (ADR 0088): the one way a call that is paid for is made. It writes the row of the call at
// the most it can cost, makes the call, then says in the row what the call cost. Where a limit or a
// bank applies, a call that could cost more than what is left is shortened, or is not made.

import {
  ModelFailed,
  type ModelRequest,
  type ModelUsage,
} from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'
import type { Conversation } from '../agents/port.ts'
import type { Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import {
  type Guard,
  type Held,
  type Meter,
  NANO,
  NO_TOKENS,
  type PaidCall,
  type SpendingStore,
  type SpentFor,
  type StorageUnavailable,
  type Tokens,
} from './port.ts'

/** The longest reply asked for where a limit applies, when the model's own is not known. */
const LONGEST_REPLY = 32_000
/** Under so many tokens a reply is cut before it says anything of use, so it is not asked for. */
export const USEFUL_REPLY = 2_000
/** What the formats of the providers add to a request, in tokens. */
const AROUND = 1_000
/** What a picture may count for beyond its size in bytes. */
const EACH_PICTURE = 20_000
/** How many times a call that found no room looks again: another may have given its place back. */
const TRIES = 4

const bytes = new TextEncoder()

/**
 * The most tokens a request can count for: a token is one byte at least. A document counts by its
 * pages, and what is only named by an address may be of any size, so either may fill the model.
 */
export function mostRead(request: ModelRequest, contextSize: number): number {
  const text = JSON.stringify([request.instructions, request.tools, request.view])
  const files = [...text.matchAll(/"uri":"(data:image\/)?/gu)]
  if (files.some(([, picture]) => picture === undefined)) return contextSize
  return Math.min(contextSize, bytes.encode(text).length + AROUND + files.length * EACH_PICTURE)
}

/** About how many tokens a text is, for a cost nobody will tell. */
const about = (length: number) => Math.ceil(length / 4)

/** What the bank and the person's part of it still have; `null` when the bank is gone. */
export type BankRoom = { readonly left: number; readonly own: number } | null

export type MeterDeps = {
  readonly store: SpendingStore
  /** Who and what a call of this agent is for. */
  readonly spentFor: (
    agent: Conversation,
    payer: Owner,
    bankId: string | null,
  ) => Promise<Result<SpentFor, StorageUnavailable>>
  /** The limits that hold for a call this payer pays. */
  readonly guards: (
    payer: Owner,
    of: SpentFor,
    at: Date,
  ) => Promise<Result<readonly Guard[], StorageUnavailable>>
  readonly bankRoom: (
    bankId: string,
    personId: string | null,
  ) => Promise<Result<BankRoom, StorageUnavailable>>
  /** Told that a bank had no room for a call, so that its owner is asked for credit. */
  readonly bankSpent?: (bankId: string, of: SpentFor, agent: Conversation) => Promise<unknown>
  readonly now: () => Date
  readonly newId: () => string
}

const refusal = (code: string, message: string, retryable = false) =>
  new ModelFailed({ message, retryable, code })
const unread = () =>
  refusal('quota_unavailable', 'Wica could not read what may still be spent.', true)

/** In billionths of a dollar: a price is in dollars for a million tokens. */
const cost = (tokens: number, price: number) => (tokens * price * NANO) / 1_000_000

/** The prices of a request of this size: some models cost more when a prompt is long. */
const pricesAt = ({ prices, longPrompt }: PaidCall, read: number): Tokens => {
  const base = prices ?? NO_TOKENS
  if (longPrompt === undefined || read <= longPrompt.over) return base
  const { times } = longPrompt
  return {
    input: base.input * times,
    output: base.output * times,
    cacheRead: base.cacheRead * times,
    cacheWrite: base.cacheWrite * times,
  }
}

const costOf = (call: PaidCall, usage: ModelUsage): number => {
  const prices = pricesAt(call, usage.input + usage.cacheRead + usage.cacheWrite)
  return Math.ceil(
    cost(usage.input, prices.input) +
      cost(usage.output, prices.output) +
      cost(usage.cacheRead, prices.cacheRead) +
      cost(usage.cacheWrite, prices.cacheWrite),
  )
}

type Place = {
  readonly id: string
  readonly held: number
  /** The longest reply that is paid for; absent when nothing limits it. */
  readonly longest?: number
}

const no = (failure: ModelFailed) => ({ ok: false, failure }) as const

/** Writes the rows of calls, and holds each to the limits and the bank it is paid through. */
export function createLedger(deps: MeterDeps) {
  const { store, now, newId } = deps

  /**
   * Takes the place of a call: `least` and `most` are what it can cost with no reply and with each
   * token of one, and `longest` the most tokens the reply can have.
   */
  async function take(
    call: Pick<PaidCall, 'payer' | 'bankId' | 'provider' | 'model' | 'pricedBy'>,
    spent: SpentFor,
    kind: Held['kind'],
    price: { readonly read: number; readonly token: number; readonly longest: number },
    /** Told when it is the bank that has no room. */
    bankSpent?: () => Promise<unknown>,
  ): Promise<Result<Place, ModelFailed>> {
    const { payer, bankId, provider, model } = call
    for (let tries = 0; tries < TRIES; tries++) {
      const at = now()
      const guards =
        kind === 'subscription'
          ? ({ ok: true, value: [] } as const)
          : await deps.guards(payer, spent, at)
      if (!guards.ok) return no(unread())
      const limited = guards.value.length > 0 || bankId !== null
      if (limited && kind === 'unknown')
        return no(
          refusal(
            'price_unknown',
            `Nobody told Wica what ${model} costs, so it cannot be held to a limit. ${call.pricedBy}`,
          ),
        )
      let longest = price.longest
      if (limited) {
        const taken = await store.taken(guards.value)
        if (!taken.ok) return no(unread())
        const left = guards.value.map(({ limit }, i) => limit - (taken.value[i] ?? 0))
        let short = Math.min(Number.POSITIVE_INFINITY, ...left)
        let why = refusal('quota_exceeded', 'The spending limit of this month is reached.')
        if (bankId !== null) {
          const bank = await deps.bankRoom(bankId, spent.personId)
          if (!bank.ok) return no(unread())
          if (bank.value === null)
            return no(refusal('bank_closed', 'The bank that paid for this is closed.'))
          if (bank.value.own < short) {
            short = bank.value.own
            why =
              bank.value.own < bank.value.left
                ? refusal('bank_limit', 'You spent what the bank lets each person spend.')
                : refusal('bank_empty', 'The bank that pays for this is empty.')
          }
        }
        const affordable =
          price.token === 0 ? longest : Math.floor((short - price.read) / price.token)
        longest = Math.min(longest, affordable)
        // A limit of nothing lets a call that costs nothing through.
        if (short < price.read || longest < Math.min(USEFUL_REPLY, price.longest)) {
          if (why.code !== 'quota_exceeded') await bankSpent?.()
          return no(why)
        }
      }
      const amount =
        kind === 'amount' ? Math.ceil(price.read + (limited ? longest * price.token : 0)) : 0
      const id = newId()
      const held = await store.hold(
        { ...spent, id, at, payer, bankId, provider, model, kind, amount },
        guards.value,
      )
      if (held.ok) return { ok: true, value: { id, held: amount, ...(limited ? { longest } : {}) } }
      if (held.failure._tag !== 'NoRoom') return no(unread())
    }
    return no(refusal('quota_busy', 'Other work is taking what is left to spend.', true))
  }

  const meter: Meter = (call, port) => (request) =>
    Stream.unwrap(
      Effect.promise(async () => {
        const kind = call.subscription
          ? 'subscription'
          : call.prices === null
            ? 'unknown'
            : 'amount'
        const most = mostRead(request, call.contextSize)
        const prices = pricesAt(call, most)
        const spent = await deps.spentFor(call.agent, call.payer, call.bankId)
        if (!spent.ok) return Stream.fail(unread())
        const place = await take(
          call,
          spent.value,
          kind,
          {
            read: cost(most, Math.max(prices.input, prices.cacheWrite)),
            token: cost(1, prices.output),
            longest: Math.min(call.maxOutput ?? LONGEST_REPLY, LONGEST_REPLY),
          },
          async () => {
            if (call.bankId !== null) await deps.bankSpent?.(call.bankId, spent.value, call.agent)
          },
        )
        if (!place.ok) return Stream.fail(place.failure)
        const { id, held, longest } = place.value
        const written = about(JSON.stringify(request.view).length)
        let usage: ModelUsage | null = null
        let received = 0
        let began = false
        let refused = false
        const settled = (): Promise<unknown> => {
          if (usage !== null)
            return store.settle(id, {
              amount: kind === 'amount' ? costOf(call, usage) : 0,
              tokens: usage,
            })
          // The provider refused the call, or could not be reached: it charges nothing.
          if (refused) return store.release(id)
          const tokens = { ...NO_TOKENS, input: written, output: about(received) }
          // Nobody said what it cost: where a limit applies it keeps its whole place.
          const amount = kind !== 'amount' ? 0 : longest === undefined ? costOf(call, tokens) : held
          return store.settle(id, { amount, tokens, estimate: true })
        }
        return port(longest)
          .stream(request)
          .pipe(
            Stream.tap((event) =>
              Effect.sync(() => {
                began = true
                if (event.type === 'usage') usage = event.usage
                else if (event.type !== 'part') received += event.text.length
              }),
            ),
            Stream.mapError((failure) => {
              refused = !began
              return failure
            }),
            // A row that cannot be settled stays held, then is read as an estimate.
            Stream.ensuring(Effect.promise(() => settled().catch(() => undefined))),
          )
      }),
    )
  return { meter, take, store }
}
export type Ledger = ReturnType<typeof createLedger>
