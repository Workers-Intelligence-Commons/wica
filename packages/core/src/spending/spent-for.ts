// Who and what a call is for (ADR 0088): the person it counts for, who asked, and the Wicamarade.

import { type Conversation, isHouse, isNewcomer, selfOf } from '../agents/port.ts'
import type { QuotaPath } from '../quotas/port.ts'
import { ok, type Result } from '../result.ts'
import type { Owner } from '../secrets/port.ts'
import type { SpentFor, StorageUnavailable, Use } from './port.ts'

const useOf = (agent: Conversation): Use =>
  isHouse(agent)
    ? 'house'
    : isNewcomer(agent)
      ? 'newcomer'
      : agent.agent === null
        ? 'question'
        : 'wicamarade'

export const spentForOf =
  (budgetOf: (agent: Conversation) => Promise<Result<QuotaPath, StorageUnavailable>>) =>
  async (agent: Conversation, payer: Owner): Promise<Result<SpentFor, StorageUnavailable>> => {
    const budget = await budgetOf(agent)
    if (!budget.ok) return budget
    const asker = (agent.begunBy ?? agent.askedBy)?.at(-1) ?? null
    // What someone asks of a Wicamarade of the person who pays counts for whoever asked. What a key
    // that is not theirs pays counts for the person whose Wicamarade it is.
    const pays = payer.kind === 'person' && payer.personId === agent.owner
    return ok({
      personId: pays ? (asker ?? agent.owner) : agent.owner,
      askedBy: asker ?? agent.owner,
      roomId: selfOf(agent),
      budgetId: budget.value.find(({ kind }) => kind === 'agent')?.id ?? null,
      usedFor: useOf(agent),
    })
  }
