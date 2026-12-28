// What the Postgres and SQLite adapters of the quotas share: the columns that name a node.

import type { QuotaPath, QuotaSegment } from '../port.ts'

export type NodeColumns = {
  organizationId: string | null
  personId: string | null
  agentId: string | null
}

export const nodeColumns = (path: QuotaPath): NodeColumns => {
  const idOf = (kind: QuotaSegment['kind']) => path.find((it) => it.kind === kind)?.id ?? null
  return { organizationId: idOf('organization'), personId: idOf('person'), agentId: idOf('agent') }
}

export const pathOf = ({ organizationId, personId, agentId }: NodeColumns): QuotaPath => [
  ...(organizationId === null ? [] : [{ kind: 'organization', id: organizationId } as const]),
  ...(personId === null ? [] : [{ kind: 'person', id: personId } as const]),
  ...(agentId === null ? [] : [{ kind: 'agent', id: agentId } as const]),
]

/** A node as the key of a map. */
export const nodeKey = (path: QuotaPath): string => JSON.stringify(Object.values(nodeColumns(path)))

/** How many nodes one statement names, each by up to three parameters (D1 takes at most 100). */
export const NODES_AT_ONCE = 30
