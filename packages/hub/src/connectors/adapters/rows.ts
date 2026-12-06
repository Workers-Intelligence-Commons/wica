// Conversions between rows and the port's records, which both dialects share: their columns have
// the same names and kinds of values. An owner and a visibility are kept as one key each, so one
// unique index holds a name per owner and one comparison finds what an audience may see.

import type { Owner, Placement, Visibility } from '../../orgs/port.ts'
import type {
  Audience,
  Connector,
  ConnectorAuth,
  ConnectorPatch,
  ConnectorStatus,
} from '../port.ts'

export const ownerKey = (owner: Owner): string =>
  owner.kind === 'person'
    ? `person:${owner.personId}`
    : owner.kind === 'organization'
      ? `organization:${owner.organizationId}`
      : 'instance'

export const visibilityKey = (visibility: Visibility): string =>
  visibility.level === 'organization'
    ? `organization:${visibility.organizationId}`
    : visibility.level

const after = (key: string, prefix: string) => key.slice(prefix.length)

function ownerOf(key: string): Owner {
  if (key.startsWith('person:')) return { kind: 'person', personId: after(key, 'person:') }
  if (key.startsWith('organization:'))
    return { kind: 'organization', organizationId: after(key, 'organization:') }
  return { kind: 'instance' }
}

function visibilityOf(key: string): Visibility {
  if (key.startsWith('organization:'))
    return { level: 'organization', organizationId: after(key, 'organization:') }
  return key === 'instance' ? { level: 'instance' } : { level: 'private' }
}

/** The owner keys and visibility keys an audience reaches. */
export function audienceKeys(audience: Audience): {
  readonly owners: string[]
  readonly visibilities: string[]
} {
  const organizations = audience.organizationIds.map((id) => `organization:${id}`)
  return {
    owners: [`person:${audience.personId}`, ...organizations],
    visibilities: ['instance', ...organizations],
  }
}

export type ConnectorRow = {
  id: string
  name: string
  url: string
  ownerKey: string
  visibilityKey: string
  auth: ConnectorAuth
  status: ConnectorStatus
  clientTokenUrl: string | null
  clientId: string | null
  createdBy: string
  createdAt: Date
  updatedAt: Date
}

export const toConnector = (row: ConnectorRow): Connector => ({
  id: row.id,
  name: row.name,
  url: row.url,
  placement: { owner: ownerOf(row.ownerKey), visibility: visibilityOf(row.visibilityKey) },
  auth: row.auth,
  status: row.status,
  client:
    row.clientTokenUrl !== null && row.clientId !== null
      ? { tokenUrl: row.clientTokenUrl, clientId: row.clientId }
      : null,
  createdBy: row.createdBy,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
})

const placementColumns = (placement: Placement) => ({
  ownerKey: ownerKey(placement.owner),
  visibilityKey: visibilityKey(placement.visibility),
})

export const connectorRow = (connector: Connector): ConnectorRow => ({
  id: connector.id,
  name: connector.name,
  url: connector.url,
  ...placementColumns(connector.placement),
  auth: connector.auth,
  status: connector.status,
  clientTokenUrl: connector.client?.tokenUrl ?? null,
  clientId: connector.client?.clientId ?? null,
  createdBy: connector.createdBy,
  createdAt: connector.createdAt,
  updatedAt: connector.updatedAt,
})

/** The columns a patch changes. */
export function patchColumns(patch: ConnectorPatch, at: Date): Partial<ConnectorRow> {
  return {
    ...(patch.name === undefined ? {} : { name: patch.name }),
    ...(patch.url === undefined ? {} : { url: patch.url }),
    ...(patch.placement === undefined ? {} : placementColumns(patch.placement)),
    ...(patch.auth === undefined ? {} : { auth: patch.auth }),
    ...(patch.status === undefined ? {} : { status: patch.status }),
    ...(patch.client === undefined
      ? {}
      : {
          clientTokenUrl: patch.client?.tokenUrl ?? null,
          clientId: patch.client?.clientId ?? null,
        }),
    updatedAt: at,
  }
}

/** The owner key a patch leaves the Connector with. */
export const ownerKeyAfter = (row: ConnectorRow, placement: Placement | undefined): string =>
  placement === undefined ? row.ownerKey : ownerKey(placement.owner)
