// The voice of a conversation (ADR 0103): whose key pays for it, the row its call takes in the
// ledger before it leaves, and the call. What a voice may be asked for is decided by the routes.

import type { Conversation } from '../agents/port.ts'
import type { ModelFailed } from '@workers-intelligence-commons/harness'
import type { WhileAllowed } from '../authz/port.ts'
import type { VoiceKey, VoiceOf } from '../models/port.ts'
import { fail, ok, type Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import {
  type Held,
  NANO,
  NO_TOKENS,
  type SpendingStore,
  type SpentFor,
  type StorageUnavailable,
} from '../spending/port.ts'
import type { Dictation, Reading, VoiceFailure, VoiceProvider } from './port.ts'

export type VoiceStop = {
  readonly _tag: 'NoVoice' | 'VoiceFailed'
  readonly reason?: string
}

/** What of the ledger a voice needs: a place taken before the call leaves, then what it cost. */
export type VoiceLedger = {
  readonly take: (
    call: Pick<Held, 'payer' | 'bankId' | 'provider' | 'model'> & { readonly pricedBy: string },
    spent: SpentFor,
    kind: Held['kind'],
    price: { readonly read: number; readonly token: number; readonly longest: number },
    options?: {
      /** Told when it is the bank that has no room. */
      readonly bankSpent?: () => Promise<unknown>
    },
  ) => Promise<Result<{ readonly id: string }, ModelFailed>>
  readonly store: Pick<SpendingStore, 'settle' | 'release'>
}

export type VoiceOptions = {
  readonly providers: readonly VoiceProvider[]
  readonly keyOf: (of: VoiceOf, provider: string) => Promise<Result<VoiceKey, ModelFailed>>
  readonly ledger: VoiceLedger
  readonly spentFor: (
    agent: Conversation,
    payer: Owner,
    bankId: string | null,
  ) => Promise<Result<SpentFor, StorageUnavailable>>
  /** Told that a bank had no room, so that its owner is asked for credit. */
  readonly bankSpent: (bankId: string, of: SpentFor, agent: Conversation) => Promise<unknown>
  /** Stops a call under way once its key was taken back. */
  readonly whileAllowed: WhileAllowed
}

/** How long a provider may take before its call is given up. */
const PATIENCE_MS = 120_000

const failed = (reason: string) => fail<VoiceStop>({ _tag: 'VoiceFailed', reason })

const words = (failure: VoiceFailure) =>
  failure._tag === 'Lost'
    ? 'The voice did not answer. Try again.'
    : failure.why === 'key'
      ? 'The provider of the voice refused the key. Whoever connected it can connect it again.'
      : failure.why === 'busy'
        ? 'The provider of the voice has too much to do now. Try again in a moment.'
        : 'The provider of the voice refused this. Try again, or write instead.'

type Part = 'dictation' | 'reading'

export function createVoice(options: VoiceOptions) {
  const { providers, keyOf, ledger } = options

  /** The first provider that has this part and that someone pays for. */
  async function reached<P extends Part>(of: VoiceOf, part: P) {
    for (const provider of providers) {
      const voice = provider[part]
      if (voice === null) continue
      const key = await keyOf(of, provider.id)
      if (key.ok) return { provider: provider.id, voice, paid: key.value }
    }
    return null
  }

  /** Makes one call, at a price known before it leaves. */
  async function call<P extends Part, A>(
    of: VoiceOf,
    part: P,
    unit: (voice: NonNullable<VoiceProvider[P]>) => {
      readonly cost: number
      readonly seconds: number
      readonly characters: number
    },
    make: (
      voice: NonNullable<VoiceProvider[P]>,
      key: string,
      signal: AbortSignal,
    ) => Promise<Result<A, VoiceFailure>>,
  ): Promise<Result<A, VoiceStop>> {
    const found = await reached(of, part)
    if (found === null) return fail({ _tag: 'NoVoice' })
    const { owner, bankId, asker, key } = found.paid
    const voice = found.voice as NonNullable<VoiceProvider[P]>
    const agent =
      'agent' in of
        ? asker === undefined
          ? of.agent
          : { ...of.agent, askedBy: [asker], begunBy: [asker] }
        : null
    const spent: Result<SpentFor, StorageUnavailable> =
      agent === null
        ? ok({
            personId: 'personId' in of ? of.personId : null,
            askedBy: 'personId' in of ? of.personId : null,
            roomId: null,
            budgetId: null,
            usedFor: 'voice',
          })
        : await options.spentFor(agent, owner, bankId)
    if (!spent.ok) return failed('Wica could not read what may still be spent.')
    const spentFor: SpentFor = { ...spent.value, usedFor: 'voice' }
    const { cost, seconds, characters } = unit(voice)
    const amount = Math.ceil(cost * NANO)
    const place = await ledger.take(
      {
        payer: owner,
        bankId,
        provider: found.provider,
        model: `${found.provider}/${(voice as Dictation | Reading).model}`,
        pricedBy: '',
      },
      spentFor,
      'amount',
      { read: amount, token: 0, longest: 0 },
      {
        bankSpent: async () => {
          if (bankId !== null && agent !== null) await options.bankSpent(bankId, spentFor, agent)
        },
      },
    )
    if (!place.ok) return failed(place.failure.message)
    const { id } = place.value
    const still = async () => {
      const now = await keyOf(of, found.provider)
      if (!now.ok) return now.failure.retryable ? null : false
      return (
        now.value.bankId === bankId && JSON.stringify(now.value.owner) === JSON.stringify(owner)
      )
    }
    const personId = 'agent' in of ? of.agent.owner : of.personId
    const done = await options.whileAllowed(
      personId,
      still,
      AbortSignal.timeout(PATIENCE_MS),
      (signal) => make(voice, key, signal),
    )
    const answer: Result<A, VoiceFailure> =
      done.kind === 'done' ? done.value : fail({ _tag: 'Lost', cause: 'access ended' })
    // A row that cannot be settled stays held, then is read as an estimate.
    if (!answer.ok && answer.failure._tag === 'Refused') await ledger.store.release(id)
    else
      await ledger.store.settle(id, {
        amount,
        tokens: NO_TOKENS,
        seconds,
        characters,
        ...(answer.ok ? {} : { estimate: true as const }),
      })
    return answer.ok ? answer : failed(words(answer.failure))
  }

  return {
    /** What the voice can do there now, by who pays for it. */
    async of(of: VoiceOf) {
      const [dictation, reading] = await Promise.all([
        reached(of, 'dictation'),
        reached(of, 'reading'),
      ])
      return { dictates: dictation !== null, reads: reading !== null }
    },
    /** The words of a recording that lasts `seconds`. */
    dictate: (of: VoiceOf, recording: Uint8Array<ArrayBuffer>, seconds: number) =>
      call(
        of,
        'dictation',
        ({ perMinute }) => ({
          cost: (perMinute * Math.ceil(seconds)) / 60,
          seconds: Math.ceil(seconds),
          characters: 0,
        }),
        (voice, key, signal) => voice.write(key, recording, signal),
      ),
    /** The parts a text is said in, which `say` says one at a time; empty when nobody pays. */
    async longest(of: VoiceOf) {
      return (await reached(of, 'reading'))?.voice.longest ?? null
    },
    say: (of: VoiceOf, text: string, language: string) =>
      call(
        of,
        'reading',
        ({ perMillion }) => ({
          cost: (perMillion * [...text].length) / 1_000_000,
          seconds: 0,
          characters: [...text].length,
        }),
        (voice, key, signal) => voice.say(key, text, language, signal),
      ),
  }
}
export type Voice = ReturnType<typeof createVoice>
