// The one place where the service that gives texts their vectors is made ready to be called (ADR 0088):
// what comes out of it writes a row for each call. A rule on the dependencies keeps every other file
// from the adapter.

import { openAiEmbeddings } from '../agents/adapters/openai-embeddings/embeddings.ts'
import type { Embeddings } from '../agents/port.ts'
import { withoutEcho } from '../secrets/port.ts'
import type { Settings } from '../settings/port.ts'
import { countedEmbeddings } from '../spending/embeddings.ts'
import type { Ledger } from '../spending/meter.ts'

export type SpentForNow = Parameters<typeof countedEmbeddings>[2]['spentFor']

/** The search by meaning of these settings, for whoever `spentFor` says asks. */
export function countedSearch(
  ledger: Ledger,
  setting: NonNullable<Settings['search']>,
  send?: typeof fetch,
): (spentFor: SpentForNow) => Embeddings {
  const base = openAiEmbeddings({ ...setting, fetch: withoutEcho(send ?? fetch) })
  return (spentFor) =>
    countedEmbeddings(ledger, base, {
      model: setting.model,
      price: setting.price ?? null,
      spentFor,
    })
}
