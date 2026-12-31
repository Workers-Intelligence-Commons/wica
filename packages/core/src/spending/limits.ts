// Which limits hold for a call (ADR 0088): a limit is set on a key, by whoever the key belongs to, and
// holds for what that key pays, never for what someone pays themselves.

import { monthOf, type QuotaPath, type Quotas } from '../quotas/port.ts'
import { ok, type Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import { type Guard, nano, type Scope, type SpentFor, type StorageUnavailable } from './port.ts'

const person = (id: string) => ({ kind: 'person', id }) as const

/**
 * The nodes that hold for a call, each with the rows it counts. Of a Wica of one person, `alone`,
 * the keys of the instance are theirs too.
 */
function nodesOf(
  payer: Owner,
  { personId, budgetId }: Pick<SpentFor, 'personId' | 'budgetId'>,
  alone: boolean,
): readonly { readonly path: QuotaPath; readonly scope: Scope }[] {
  const whole: QuotaPath =
    payer.kind === 'organization' ? [{ kind: 'organization', id: payer.organizationId }] : []
  if (alone && payer.kind === 'instance') {
    return personId === null || budgetId === null
      ? []
      : [{ path: [person(personId), { kind: 'agent', id: budgetId }], scope: { budgetId } }]
  }
  if (payer.kind !== 'person')
    return [
      { path: whole, scope: { payer } },
      ...(personId === null
        ? []
        : [{ path: [...whole, person(personId)], scope: { payer, personId } }]),
    ]
  return budgetId === null
    ? []
    : [
        {
          path: [person(payer.personId), { kind: 'agent', id: budgetId }],
          scope: alone ? { budgetId } : { payer, budgetId },
        },
      ]
}

/** The limits that hold for a call `payer` pays, as the ledger checks them when it writes the row. */
export const guardsOf =
  (quotas: Pick<Quotas, 'limits'>, alone = false) =>
  async (
    payer: Owner,
    of: Pick<SpentFor, 'personId' | 'budgetId'>,
    at: Date,
  ): Promise<Result<readonly Guard[], StorageUnavailable>> => {
    const nodes = nodesOf(payer, of, alone)
    if (nodes.length === 0) return ok([])
    const found = await quotas.limits(nodes.map(({ path }) => path))
    if (!found.ok)
      return { ok: false, failure: { _tag: 'StorageUnavailable', cause: found.failure } }
    const since = monthOf(at)
    return ok(
      nodes.flatMap(({ scope }, i) => {
        const limit = found.value[i]?.limit ?? null
        return limit === null ? [] : [{ scope, since, limit: nano(limit) }]
      }),
    )
  }
