// The meter (ADR 0088): the one way a call that is paid for is made. It writes the row of the call at
// the most it can cost, makes the call, then says in the row what the call cost. Where a limit or a
// bank applies, a call that could cost more than what is left is shortened, or is not made.

import { SPENDING_STOPS } from '@workers-intelligence-commons/wica-client/api'
import {
  ModelFailed,
  type ModelRequest,
  type ModelUsage,
} from '@workers-intelligence-commons/harness'
import { Effect, Stream } from 'effect'
import type { Conversation } from '../agents/port.ts'
import type { Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import { type HeardLine, openLine, refuses } from './line.ts'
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
/** What a reply may hold beyond what came of it: the last words were on their way. */
const ON_THEIR_WAY = 500
/**
 * How many times a call looks again while only the places of other calls leave it no room, after a
 * wait that doubles from the first to the longest: about twelve seconds in all.
 */
const LOOKS = 16
const LOOK_AGAIN_MS = 100
const LOOK_AGAIN_MOST_MS = 1_000
/** The first wait before a call the provider refused for now is made again, doubled at each next one. */
const RETRY_MS = 500
/** Of how many conversations the size of the last request is kept, the last ones used. */
const READS_KEPT = 200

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

/** What a provider counted for the last request of a conversation, and what was in it. */
type LastRead = {
  readonly model: string
  /** What comes before the view, and how the view begins. */
  readonly head: string
  readonly count: number
  readonly last: string
  readonly tokens: number
}

const idOf = (entry: ModelRequest['view'][number] | undefined): string | null =>
  entry === undefined ? null : entry.kind === 'summary' ? entry.text : entry.id
const headOf = ({ instructions, tools, view }: ModelRequest) =>
  JSON.stringify([instructions, tools, idOf(view[0])])

/** The same, told from the last request when this one only adds to it: closer, and never less. */
export function mostReadAfter(
  request: ModelRequest,
  contextSize: number,
  model: string,
  before: LastRead | undefined,
): number {
  const most = mostRead(request, contextSize)
  if (
    before === undefined ||
    before.model !== model ||
    idOf(request.view[before.count - 1]) !== before.last ||
    before.head !== headOf(request)
  )
    return most
  const added = { ...request, instructions: '', tools: [], view: request.view.slice(before.count) }
  return Math.min(most, before.tokens + mostRead(added, contextSize))
}

/**
 * What the bank and the person's part of it still have, and what calls under way hold of each;
 * `null` when the bank is gone.
 */
export type BankRoom = {
  readonly left: number
  readonly own: number
  readonly held: number
  readonly heldByThem: number
} | null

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
    now: Date,
  ) => Promise<Result<BankRoom, StorageUnavailable>>
  /** Told that a bank had no room for a call, so that its owner is asked for credit. */
  readonly bankSpent?: (bankId: string, of: SpentFor, agent: Conversation) => Promise<unknown>
  readonly now: () => Date
  readonly newId: () => string
  /** Waits between two looks. */
  readonly sleep?: (ms: number) => Promise<unknown>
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
  /** The longest reply that is paid for; absent when nothing limits it. */
  readonly longest?: number
}

const no = (failure: ModelFailed) => ({ ok: false, failure }) as const

/** Writes the rows of calls, and holds each to the limits and the bank it is paid through. */
export function createLedger(deps: MeterDeps) {
  const { store, now, newId } = deps

  const sleep = deps.sleep ?? ((ms: number) => new Promise((done) => setTimeout(done, ms)))
  /** What the last request of each conversation was, the last one used at the end. */
  const reads = new Map<string, LastRead>()

  /**
   * What may still be spent, at the narrowest of the limits and the bank: at this instant, and once
   * the calls under way gave back what they do not use, with why there is no more.
   */
  async function roomFor(
    guards: readonly Guard[],
    bankId: string | null,
    personId: string | null,
    at: Date,
  ): Promise<
    Result<
      {
        readonly free: number
        readonly later: number
        readonly why: ModelFailed
        readonly bank: boolean
      },
      ModelFailed
    >
  > {
    const taken = await store.taken(guards, at)
    if (!taken.ok) return no(unread())
    let free = Number.POSITIVE_INFINITY
    let later = Number.POSITIVE_INFINITY
    for (const [i, { limit }] of guards.entries()) {
      const { spent, held } = taken.value[i] ?? { spent: 0, held: 0 }
      free = Math.min(free, limit - spent - held)
      later = Math.min(later, limit - spent)
    }
    const quota = refusal('quota_exceeded', SPENDING_STOPS.quota)
    if (bankId === null) return { ok: true, value: { free, later, why: quota, bank: false } }
    const bank = await deps.bankRoom(bankId, personId, at)
    if (!bank.ok) return no(unread())
    if (bank.value === null) return no(refusal('bank_closed', SPENDING_STOPS.bankClosed))
    const { left, own, held, heldByThem } = bank.value
    const why =
      later <= own
        ? quota
        : own < left
          ? refusal('bank_limit', SPENDING_STOPS.bankLimit)
          : refusal('bank_empty', left > 0 ? SPENDING_STOPS.bankLow : SPENDING_STOPS.bankEmpty)
    return {
      ok: true,
      value: {
        free: Math.min(free, left - held, own - heldByThem),
        later: Math.min(later, own),
        why,
        bank: why !== quota,
      },
    }
  }

  /**
   * Takes the place of a call: `read` and `token` are what it can cost with no reply and with each
   * token of one, and `longest` the most tokens the reply can have.
   */
  async function take(
    call: Pick<PaidCall, 'payer' | 'bankId' | 'provider' | 'model' | 'pricedBy'>,
    spent: SpentFor,
    kind: Held['kind'],
    price: { readonly read: number; readonly token: number; readonly longest: number },
    options: {
      /** Told when it is the bank that has no room. */
      readonly bankSpent?: () => Promise<unknown>
      /** Nobody waits for the call any more. */
      readonly signal?: AbortSignal
    } = {},
  ): Promise<Result<Place, ModelFailed>> {
    const { payer, bankId, provider, model } = call
    for (let looks = 0; looks < LOOKS && options.signal?.aborted !== true; looks++) {
      if (looks > 0) await sleep(Math.min(LOOK_AGAIN_MOST_MS, LOOK_AGAIN_MS * 2 ** (looks - 1)))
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
      const most = limited ? Math.min(price.longest, LONGEST_REPLY) : price.longest
      let longest = most
      if (limited) {
        const room = await roomFor(guards.value, bankId, spent.personId, at)
        if (!room.ok) return room
        // A limit of nothing lets a call that costs nothing through.
        const replyWith = (amount: number) =>
          amount < price.read
            ? -1
            : Math.min(
                most,
                price.token === 0 ? most : Math.floor((amount - price.read) / price.token),
              )
        const enough = Math.min(USEFUL_REPLY, most)
        if (replyWith(room.value.later) < enough) {
          if (room.value.bank) await options.bankSpent?.()
          return no(room.value.why)
        }
        longest = replyWith(room.value.free)
        if (longest < enough) continue
      }
      const amount = kind === 'amount' ? Math.ceil(price.read + longest * price.token) : 0
      const id = newId()
      const held = await store.hold(
        { ...spent, id, at, payer, bankId, provider, model, kind, amount },
        guards.value,
      )
      if (held.ok) {
        // Whoever asked left while the row was written: nothing is sent, and nothing would say so.
        if (options.signal?.aborted) await store.release(id)
        return { ok: true, value: { id, ...(limited ? { longest } : {}) } }
      }
      if (held.failure._tag !== 'NoRoom') return no(unread())
    }
    return no(
      bankId === null
        ? refusal('quota_busy', SPENDING_STOPS.quotaBusy, true)
        : refusal('bank_busy', SPENDING_STOPS.bankBusy, true),
    )
  }

  const meter: Meter = (call, port) => {
    const kind = call.subscription ? 'subscription' : call.prices === null ? 'unknown' : 'amount'
    const cap = call.maxOutput ?? LONGEST_REPLY

    /** One call, with its own row. */
    const once = (request: ModelRequest, line: HeardLine) =>
      Stream.unwrap(
        Effect.promise(async (signal) => {
          const { conversationId } = request
          const most = mostReadAfter(
            request,
            call.contextSize,
            call.model,
            reads.get(conversationId),
          )
          const prices = pricesAt(call, most)
          const price = {
            read: cost(most, Math.max(prices.input, prices.cacheWrite)),
            token: cost(1, prices.output),
            longest: cap,
          }
          const spent = await deps.spentFor(call.agent, call.payer, call.bankId)
          if (!spent.ok) return Stream.fail(unread())
          const { bankId } = call
          const place = await take(call, spent.value, kind, price, {
            signal,
            ...(bankId === null
              ? {}
              : {
                  bankSpent: async () => deps.bankSpent?.(bankId, spent.value, call.agent),
                }),
          })
          if (!place.ok) return Stream.fail(place.failure)
          const { id, longest } = place.value
          let usage: ModelUsage | null = null
          let received = 0
          let began = false
          let failure: unknown
          const settled = (): Promise<unknown> => {
            if (usage !== null) {
              const { input, cacheRead, cacheWrite } = usage
              const last = idOf(request.view.at(-1))
              reads.delete(conversationId)
              if (last !== null)
                reads.set(conversationId, {
                  model: call.model,
                  head: headOf(request),
                  count: request.view.length,
                  last,
                  tokens: input + cacheRead + cacheWrite,
                })
              for (const oldest of [...reads.keys()].slice(0, -READS_KEPT)) reads.delete(oldest)
              return store.settle(id, {
                amount: kind === 'amount' ? costOf(call, usage) : 0,
                tokens: usage,
              })
            }
            // The provider refused the call, or never had it: it charges nothing.
            const status = failure instanceof ModelFailed ? failure.status : undefined
            if (line.used() ? !line.taken() : !began && status !== undefined && refuses(status))
              return store.release(id)
            // Nobody said what it cost. A reply that was read as text to its last word holds no more
            // tokens than bytes; any other may be as long as it was let be.
            const read = line.used() && received > 0 && !line.hides() && call.thinksApart !== true
            const output = Math.min(longest ?? cap, read ? received + ON_THEIR_WAY : cap)
            return store.settle(id, {
              amount: kind === 'amount' ? Math.ceil(price.read + output * price.token) : 0,
              tokens: { ...NO_TOKENS, input: most, output },
              estimate: true,
            })
          }
          return port(line, longest)
            .stream(request)
            .pipe(
              Stream.tap((event) =>
                Effect.sync(() => {
                  began = true
                  if (event.type === 'usage') usage = event.usage
                  else if (event.type !== 'part') received += bytes.encode(event.text).length
                }),
              ),
              Stream.tapError((failed) => Effect.sync(() => void (failure = failed))),
              // A row that cannot be settled stays held, then is read as an estimate.
              Stream.ensuring(Effect.promise(() => settled().catch(() => undefined))),
            )
        }),
      )

    /** The call, made again while the provider refuses it for now, each time with a row of its own. */
    const tried = (request: ModelRequest, tries: number): ReturnType<ReturnType<Meter>> =>
      Stream.suspend(() => {
        const line = openLine()
        return once(request, line).pipe(
          Stream.catchTag('ModelFailed', (failure) => {
            const again =
              failure.retryable &&
              line.used() &&
              !line.answered() &&
              // One that may have been made is not paid for twice.
              (!line.taken() || kind !== 'amount') &&
              tries < (call.retries ?? 0)
            return again
              ? Stream.unwrap(
                  Effect.as(
                    Effect.promise(() => sleep(RETRY_MS * 2 ** tries)),
                    tried(request, tries + 1),
                  ),
                )
              : Stream.fail(failure)
          }),
        )
      })
    return (request) => tried(request, 0)
  }
  return { meter, take, store }
}
export type Ledger = ReturnType<typeof createLedger>
