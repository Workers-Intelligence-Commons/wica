// The search by meaning, counted as every call that is paid for (ADR 0088).

import type { Embeddings } from '../agents/port.ts'
import { fail, type Result } from '../result.ts'
import type { Ledger } from './meter.ts'
import { NANO, NO_TOKENS, type SpentFor, type StorageUnavailable } from './port.ts'

/** The provider under which the instance's search by meaning is counted. */
export const SEARCH_PROVIDER = 'search'

const bytes = new TextEncoder()

/** `base`, whose calls the instance pays at `price` dollars a million tokens, when someone said it. */
export function countedEmbeddings(
  { take, store }: Ledger,
  base: Embeddings,
  options: {
    readonly model: string
    readonly price: number | null
    readonly spentFor: () => Promise<Result<SpentFor, StorageUnavailable>>
  },
): Embeddings {
  const { price } = options
  return {
    source: base.source,
    async embed(texts) {
      if (texts.length === 0) return base.embed(texts)
      const spent = await options.spentFor()
      if (!spent.ok) return fail({ _tag: 'EmbeddingsUnavailable', cause: spent.failure })
      const cost = (tokens: number) => Math.ceil(((price ?? 0) * tokens * NANO) / 1_000_000)
      // A token is one byte at least.
      const most = texts.reduce((sum, text) => sum + bytes.encode(text).length + 8, 0)
      const place = await take(
        {
          payer: { kind: 'instance' },
          bankId: null,
          provider: SEARCH_PROVIDER,
          model: `${SEARCH_PROVIDER}/${options.model}`,
          pricedBy: 'An administrator of this Wica can give its price.',
        },
        spent.value,
        price === null ? 'unknown' : 'amount',
        { read: cost(most), token: 0, longest: 0 },
      )
      if (!place.ok) return fail({ _tag: 'EmbeddingsUnavailable', cause: place.failure.message })
      const { id } = place.value
      const done = await base.embed(texts)
      const tokens = done.ok ? done.value.tokens : null
      // A row that cannot be settled stays held, then is read as an estimate.
      await (tokens !== null
        ? store.settle(id, { amount: cost(tokens), tokens: { ...NO_TOKENS, input: tokens } })
        : store.settle(id, {
            amount: cost(most),
            tokens: { ...NO_TOKENS, input: Math.ceil(most / 4) },
            estimate: true,
          }))
      return done
    },
  }
}
